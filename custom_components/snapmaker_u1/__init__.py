import logging
import os
import posixpath
import tempfile
import time
import urllib.parse
from datetime import timedelta

import aiohttp
import voluptuous as vol
from aiohttp import web
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN, CONF_IP_ADDRESS, POLL_INTERVAL
from .firmware import TOOLS, async_is_extended, async_set_spool, async_start_print, spool_label, spool_type

_LOGGER = logging.getLogger(__name__)

PLATFORMS = ["sensor", "number", "switch", "button", "camera", "text"]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

TOOL = vol.All(vol.Coerce(int), vol.Range(min=0, max=TOOLS - 1))
START_SCHEMA = vol.Schema({
    vol.Required("ip_address"): cv.string,
    vol.Required("filename"): cv.string,
    vol.Optional("bed_leveling", default=True): cv.boolean,
    vol.Optional("timelapse", default=False): cv.boolean,
    vol.Optional("multicolor", default=False): cv.boolean,
    vol.Optional("t0_map", default=0): TOOL,
    vol.Optional("t1_map", default=1): TOOL,
    vol.Optional("t2_map", default=2): TOOL,
    vol.Optional("t3_map", default=3): TOOL,
}, extra=vol.REMOVE_EXTRA)
DELETE_SCHEMA = vol.Schema({vol.Required("ip_address"): cv.string, vol.Required("filename"): cv.string})
SPOOL_SCHEMA = vol.Schema({
    vol.Required("ip_address"): cv.string,
    vol.Required("tool"): TOOL,
    vol.Optional("material", default="PLA"): cv.string,
    vol.Optional("color", default="FFFFFF"): cv.string,
})


def _timeout(seconds):
    return aiohttp.ClientTimeout(total=seconds)


def _is_configured(hass, ip):
    """Only talk to printers that were added to Home Assistant, not to any address in a request."""
    return any(entry.data.get(CONF_IP_ADDRESS) == ip for entry in hass.config_entries.async_entries(DOMAIN))


class SnapmakerQueryView(HomeAssistantView):
    url = "/api/snapmaker_u1/query"
    name = "api:snapmaker_u1:query"
    requires_auth = True

    def __init__(self):
        self._extended = {}  # ip -> (time checked, True / False / None)

    async def _is_extended(self, session, ip):
        checked, value = self._extended.get(ip, (None, None))
        # Ask again sooner while it isn't known, and now and then in case the firmware was changed.
        if checked is None or time.monotonic() - checked > (30 if value is None else 600):
            value = await async_is_extended(session, ip)
            self._extended[ip] = (time.monotonic(), value)
        return value

    async def get(self, request):
        hass, ip = request.app["hass"], request.query.get("ip")
        if not _is_configured(hass, ip): return self.json({"error": "Unknown printer"}, status_code=400)
        session = async_get_clientsession(hass)
        try:
            url = f"http://{ip}:7125/printer/objects/query?heater_bed&extruder&extruder1&extruder2&extruder3&display_status&gcode_move&print_stats&fan"
            async with session.get(url, timeout=_timeout(5)) as resp:
                data = await resp.json()
            data["extended_firmware"] = await self._is_extended(session, ip)
            return self.json(data)
        except Exception as e:
            return self.json({"error": str(e)}, status_code=502)

class SnapmakerTerminalView(HomeAssistantView):
    url = "/api/snapmaker_u1/terminal"
    name = "api:snapmaker_u1:terminal"
    requires_auth = True

    async def get(self, request):
        hass, ip = request.app["hass"], request.query.get("ip")
        if not _is_configured(hass, ip): return self.json({"error": "Unknown printer"}, status_code=400)
        try:
            async with async_get_clientsession(hass).get(f"http://{ip}:7125/server/gcode_store", timeout=_timeout(5)) as resp:
                return self.json(await resp.json())
        except Exception as e:
            return self.json({"error": str(e)}, status_code=502)

class SnapmakerThumbnailView(HomeAssistantView):
    """The picture of a print file. The printer doesn't let every Home Assistant address read it directly."""
    url = "/api/snapmaker_u1/thumbnail"
    name = "api:snapmaker_u1:thumbnail"
    requires_auth = True

    async def get(self, request):
        hass, ip, filename = request.app["hass"], request.query.get("ip"), request.query.get("filename")
        if not _is_configured(hass, ip) or not filename: return self.json({"error": "Unknown printer or file"}, status_code=400)
        session = async_get_clientsession(hass)
        try:
            async with session.get(f"http://{ip}:7125/server/files/metadata", params={"filename": filename}, timeout=_timeout(10)) as resp:
                thumbs = ((await resp.json()).get("result") or {}).get("thumbnails") or []
            if not thumbs: return web.Response(status=404)
            best = max(thumbs, key=lambda t: t.get("width") or 0)
            # The path is relative to the folder the print file is in
            path = posixpath.join(posixpath.dirname(filename), best["relative_path"])
            async with session.get(f"http://{ip}:7125/server/files/gcodes/{urllib.parse.quote(path)}", timeout=_timeout(10)) as resp:
                if resp.status != 200: return web.Response(status=404)
                return web.Response(body=await resp.read(), content_type="image/png")
        except Exception as e:
            return self.json({"error": str(e)}, status_code=502)

class SnapmakerUploadView(HomeAssistantView):
    url = "/api/snapmaker_u1/upload"
    name = "api:snapmaker_u1:upload"
    requires_auth = True

    async def post(self, request):
        hass = request.app["hass"]
        ip, filename = None, None
        # G-code files can be hundreds of MB, so pass it on through a temporary file instead of memory
        temp = await hass.async_add_executor_job(tempfile.TemporaryFile)
        try:
            reader = await request.multipart()
            while (part := await reader.next()) is not None:
                if part.name == "ip":
                    ip = (await part.text()).strip()
                elif part.name == "file":
                    filename = part.filename or "upload.gcode"
                    while chunk := await part.read_chunk(1024 * 1024):
                        await hass.async_add_executor_job(temp.write, chunk)

            if not _is_configured(hass, ip) or not filename:
                return self.json({"error": "Unknown printer or no file"}, status_code=400)

            await hass.async_add_executor_job(temp.seek, 0)
            form = aiohttp.FormData(quote_fields=False)  # or "My File.gcode" arrives as "My%20File.gcode"
            form.add_field("print", "false")
            form.add_field("file", temp, filename=filename, content_type="application/octet-stream")
            timeout = aiohttp.ClientTimeout(total=None, sock_connect=10, sock_read=300)
            async with async_get_clientsession(hass).post(f"http://{ip}:7125/server/files/upload", data=form, timeout=timeout) as resp:
                return self.json(await resp.json())
        except Exception as e:
            _LOGGER.warning("Upload to %s failed: %s", ip, e)
            return self.json({"error": str(e)}, status_code=502)
        finally:
            await hass.async_add_executor_job(temp.close)

async def async_setup(hass: HomeAssistant, config) -> bool:
    """Things there is one of, however many printers are added."""
    card_path = os.path.join(os.path.dirname(__file__), "snapmaker-card.js")
    await hass.http.async_register_static_paths([StaticPathConfig("/snapmaker_u1/snapmaker-card.js", card_path, False)])
    for view in (SnapmakerUploadView, SnapmakerTerminalView, SnapmakerQueryView, SnapmakerThumbnailView):
        hass.http.register_view(view())

    session = async_get_clientsession(hass)

    def coordinator_for(call):
        ip = call.data["ip_address"]
        for entry in hass.config_entries.async_entries(DOMAIN):
            if entry.data.get(CONF_IP_ADDRESS) == ip and entry.entry_id in hass.data.get(DOMAIN, {}):
                return ip, hass.data[DOMAIN][entry.entry_id]
        raise ServiceValidationError(f"There is no connected Snapmaker U1 at {ip} in Home Assistant")

    async def handle_start_job(call):
        ip, coordinator = coordinator_for(call)
        data = call.data
        tool_map = [data["t0_map"], data["t1_map"], data["t2_map"], data["t3_map"]] if data["multicolor"] else [data["t0_map"], 1, 2, 3]
        await async_start_print(session, ip, data["filename"], data["bed_leveling"], data["timelapse"], tool_map)
        await coordinator.async_request_refresh()

    async def handle_delete_file(call):
        ip, coordinator = coordinator_for(call)
        url = f"http://{ip}:7125/server/files/gcodes/{urllib.parse.quote(call.data['filename'])}"
        try:
            async with session.delete(url, timeout=_timeout(30)) as resp:
                if resp.status != 200: raise HomeAssistantError(f"The printer did not delete the file (HTTP {resp.status})")
        except (aiohttp.ClientError, TimeoutError) as err:
            raise HomeAssistantError(f"Could not reach the printer at {ip}: {err}") from err
        await coordinator.async_request_refresh()

    async def handle_edit_spool(call):
        ip, coordinator = coordinator_for(call)
        tool, material = call.data["tool"], call.data["material"]
        config = (coordinator.data or {}).get("print_task_config") or {}
        old_type = (config.get("filament_type") or [None] * TOOLS)[tool]
        old_sub_type = (config.get("filament_sub_type") or ["NONE"] * TOOLS)[tool]
        vendor = "Generic"
        if spool_label(old_type, old_sub_type) == material:
            # Only the color changed, so keep the brand and the subtype (such as 90A)
            vendor = (config.get("filament_vendor") or [vendor] * TOOLS)[tool]
            material, sub_type = old_type, old_sub_type
        else:
            material, sub_type = spool_type(material)
        try:
            problem = await async_set_spool(session, ip, tool, vendor, material, call.data["color"], sub_type)
        except (aiohttp.ClientError, TimeoutError) as err:
            raise HomeAssistantError(f"Could not reach the printer at {ip}: {err}") from err
        if problem: raise HomeAssistantError(f"The spool was not saved: {problem}")
        await coordinator.async_request_refresh()

    hass.services.async_register(DOMAIN, "start_print_job", handle_start_job, schema=START_SCHEMA)
    hass.services.async_register(DOMAIN, "delete_file", handle_delete_file, schema=DELETE_SCHEMA)
    hass.services.async_register(DOMAIN, "edit_spool", handle_edit_spool, schema=SPOOL_SCHEMA)
    return True

async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ip_address = entry.data[CONF_IP_ADDRESS]
    session = async_get_clientsession(hass)

    sw_version = "Unknown"
    try:
        async with session.get(f"http://{ip_address}:7125/printer/info", timeout=_timeout(5)) as info_res:
            sw_version = (await info_res.json()).get("result", {}).get("software_version", "Moonraker")
    except Exception as err:
        _LOGGER.debug("No version from %s: %s", ip_address, err)

    async def async_update_data():
        try:
            url = f"http://{ip_address}:7125/printer/objects/query?webhooks&print_stats&toolhead&extruder&extruder1&extruder2&extruder3&heater_bed&fan&gcode_move&display_status&virtual_sdcard&print_task_config"
            async with session.get(url, timeout=_timeout(10)) as response:
                status = ((await response.json()).get("result") or {}).get("status")
        except Exception as err:
            raise UpdateFailed(f"API Error: {err}") from err
        if not status:
            raise UpdateFailed("The printer is on, but not ready yet")
        try:
            async with session.get(f"http://{ip_address}:7125/server/files/list?root=gcodes", timeout=_timeout(5)) as files_res:
                status["gcode_files"] = (await files_res.json())["result"]
        except Exception:
            # Keep the last list instead of showing an empty printer
            status["gcode_files"] = (coordinator.data or {}).get("gcode_files", [])
        return status

    coordinator = DataUpdateCoordinator(hass, _LOGGER, config_entry=entry, name=f"snapmaker_u1 {ip_address}", update_method=async_update_data, update_interval=timedelta(seconds=POLL_INTERVAL))
    coordinator.snapmaker_sw_version = sw_version
    coordinator.snapmaker_serial = ip_address.replace(".", "")

    await coordinator.async_config_entry_first_refresh()
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator

    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True

async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    unload_ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unload_ok: hass.data[DOMAIN].pop(entry.entry_id)
    return unload_ok
