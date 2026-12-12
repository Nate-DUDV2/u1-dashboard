"""Differences between Extended Firmware and stock Snapmaker firmware."""
import asyncio
import json
import logging
import re
import time

import aiohttp
from homeassistant.exceptions import HomeAssistantError

_LOGGER = logging.getLogger(__name__)

KEEP_ALIVE = 5  # ask for the camera again this often (seconds)
IDLE_STOP = 20  # let the camera go when nobody has asked for a picture for this long
FRAME_WAIT = 10  # longest wait for the first picture


GCODE_TIMEOUT = 900  # the printer only answers once the command is done, and heating or homing takes minutes
TOOLS = 4


def _timeout(seconds):
    return aiohttp.ClientTimeout(total=seconds)


async def _error_text(resp):
    """The printer's own words for what went wrong."""
    text = await resp.text()
    try:
        text = json.loads(text)["error"]["message"]
    except (ValueError, KeyError, TypeError):
        pass
    # Snapmaker wraps its messages in JSON: {"coded": "...", "msg": "...", ...}
    found = re.search(r'"msg"\s*:\s*"([^"]+)"', str(text))
    return (found.group(1) if found else str(text))[:300] or f"HTTP {resp.status}"


async def async_gcode(session, ip, script):
    """Run G-code (one or more lines) and wait for it. Raises HomeAssistantError with the reason if it fails."""
    try:
        async with session.post(f"http://{ip}:7125/printer/gcode/script", json={"script": script}, timeout=_timeout(GCODE_TIMEOUT)) as resp:
            if resp.status != 200:
                raise HomeAssistantError(f"The printer refused the command: {await _error_text(resp)}")
    except (aiohttp.ClientError, asyncio.TimeoutError) as err:
        raise HomeAssistantError(f"Could not reach the printer at {ip}: {err or 'no answer in time'}") from err


async def _used_tools(session, ip, filename):
    """Which of T0-T3 a print file uses, or an empty list if the printer can't say."""
    for _ in range(5):
        try:
            async with session.get(f"http://{ip}:7125/server/files/metadata", params={"filename": filename}, timeout=_timeout(10)) as resp:
                if resp.status == 200:
                    used = ((await resp.json()).get("result") or {}).get("filament_used_mm")
                    return [i for i, length in enumerate(used[:TOOLS]) if length] if isinstance(used, list) else []
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
            pass
        await asyncio.sleep(1)  # a file that was just uploaded is still being read
    return []


async def async_start_print(session, ip, filename, bed_leveling, timelapse, tool_map):
    """Start a stored file with its print options. tool_map[0] is the toolhead that prints T0, and so on."""
    used = await _used_tools(session, ip, filename)
    script = [
        f"SET_PRINT_PREFERENCES BED_LEVEL={int(bed_leveling)} TIME_LAPSE_CAMERA={int(timelapse)} FLOW_CALIBRATE=0",
        *(f"SET_PRINT_EXTRUDER_MAP CONFIG_EXTRUDER={i} MAP_EXTRUDER={tool}" for i, tool in enumerate(tool_map)),
    ]
    if used:
        # The printer only feeds, preheats and primes the toolheads in this list
        script.append("SET_PRINT_USED_EXTRUDERS EXTRUDERS=" + ",".join(str(t) for t in sorted({tool_map[i] for i in used})))
    await async_gcode(session, ip, "\n".join(script))
    problem = ""
    try:
        async with session.post(f"http://{ip}:7125/printer/print/start", json={"filename": filename}, timeout=_timeout(120)) as resp:
            if resp.status != 200:
                problem = await _error_text(resp)
            else:
                result = (await resp.json()).get("result")
                if isinstance(result, dict) and result.get("state") == "error":
                    problem = result.get("message") or "the printer isn't ready"
    except (aiohttp.ClientError, asyncio.TimeoutError) as err:
        # It may still have started, so leave the options alone.
        raise HomeAssistantError(f"No answer from the printer at {ip} after starting the print: {err}") from err
    if problem:
        # Back to normal, otherwise T0 would keep meaning another toolhead until the next print
        try:
            await async_gcode(session, ip, "\n".join([
                "SET_PRINT_PREFERENCES BED_LEVEL=0 TIME_LAPSE_CAMERA=0 FLOW_CALIBRATE=0",
                *(f"SET_PRINT_EXTRUDER_MAP CONFIG_EXTRUDER={i} MAP_EXTRUDER={i}" for i in range(TOOLS)),
            ]))
        except HomeAssistantError:
            pass
        raise HomeAssistantError(f"The print did not start: {problem}")


async def async_is_extended(session, ip):
    """True = Extended Firmware, False = stock, None = can't tell yet."""
    try:
        async with session.get(f"http://{ip}:7125/printer/info", timeout=_timeout(5)) as resp:
            if (await resp.json()).get("result", {}).get("state") != "ready":
                return None
        # Extended adds this endpoint. Without a channel it only answers with an error, so nothing changes.
        async with session.post(f"http://{ip}:7125/printer/filament_detect/set", json={}, timeout=_timeout(5)) as resp:
            return {404: False, 400: True}.get(resp.status)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
        return None


def spool_label(material, sub_type):
    """What to call a spool. The printer stores "PLA Silk" as type PLA, subtype Silk."""
    return "PLA Silk" if (material, sub_type) == ("PLA", "Silk") else material


def spool_type(label):
    """The printer's own type and subtype for a material name. It uses default temperatures for names it doesn't know."""
    return {"PLA SILK": ("PLA", "Silk"), "NYLON": ("PA", "NONE")}.get(label.strip().upper(), (label.strip(), "NONE"))


def _gcode_text(value, fallback):
    return re.sub(r"[^\w .+-]", "", str(value or ""), flags=re.ASCII).strip()[:30] or fallback


async def async_set_spool(session, ip, tool, vendor, material, color, sub_type="NONE"):
    """Set a spool on either firmware. Returns "" when saved, else the reason it wasn't."""
    color = color.replace("#", "").upper()
    if not re.fullmatch(r"[0-9A-F]{6}", color):
        return f"not a color: {color}"
    info = {"VENDOR": vendor, "MAIN_TYPE": material, "SUB_TYPE": sub_type, "RGB_1": int(color, 16), "ALPHA": 255}
    async with session.post(f"http://{ip}:7125/printer/filament_detect/set", json={"channel": tool, "info": info}, timeout=_timeout(15)) as resp:
        if resp.status != 404:
            return "" if resp.status == 200 else await _error_text(resp)
    # Stock firmware: Snapmaker's own command. FORCE also allows spools read from an RFID tag.
    script = (
        f'SET_PRINT_FILAMENT_CONFIG CONFIG_EXTRUDER={tool} VENDOR="{_gcode_text(vendor, "Generic")}" '
        f'FILAMENT_TYPE="{_gcode_text(material, "PLA")}" FILAMENT_SUBTYPE="{_gcode_text(sub_type, "NONE")}" FILAMENT_COLOR_RGBA={color}FF FORCE=1'
    )
    async with session.post(f"http://{ip}:7125/printer/gcode/script", json={"script": script}, timeout=_timeout(15)) as resp:
        return "" if resp.status == 200 else await _error_text(resp)


class StockCamera:
    """The case camera on stock firmware.

    There is no video stream. The printer writes monitor.jpg while it keeps being asked to
    over Moonraker's websocket ("camera.start_monitor").
    """

    def __init__(self, session, ip):
        self._session = session
        self._ip = ip
        self._task = None
        self._started = asyncio.Event()
        self._last_used = 0.0

    async def async_image(self):
        """The current picture, or None."""
        self._last_used = time.monotonic()
        if self._task is None or self._task.done():
            self._started.clear()
            self._task = asyncio.create_task(self._keep_on())
        try:
            # Until the camera has started, monitor.jpg can be an old picture.
            await asyncio.wait_for(self._started.wait(), FRAME_WAIT)
        except asyncio.TimeoutError:
            return None
        for _ in range(4):  # it can be caught half written
            try:
                async with self._session.get(f"http://{self._ip}:7125/server/files/camera/monitor.jpg", params={"t": str(time.time_ns())}, timeout=_timeout(5)) as resp:
                    data = await resp.read()
                    if resp.status == 200 and data[:2] == b"\xff\xd8" and data[-2:] == b"\xff\xd9":
                        return data
            except (aiohttp.ClientError, asyncio.TimeoutError):
                pass
            await asyncio.sleep(0.25)
        return None

    async def async_stop(self):
        if self._task:
            self._task.cancel()
            self._task = None

    async def _keep_on(self):
        while time.monotonic() - self._last_used < IDLE_STOP:
            try:
                async with self._session.ws_connect(f"http://{self._ip}:7125/websocket", timeout=10) as ws:
                    await self._ask(ws)
            except (aiohttp.ClientError, asyncio.TimeoutError, OSError) as err:
                _LOGGER.debug("Camera connection to %s: %s", self._ip, err)
            self._started.clear()
            await asyncio.sleep(1)

    async def _ask(self, ws):
        req_id, next_ask = 0, 0.0
        while time.monotonic() - self._last_used < IDLE_STOP:
            now = time.monotonic()
            if now >= next_ask:
                req_id += 1
                next_ask = now + KEEP_ALIVE
                # Stock firmware 2.1 expects req_id inside params.
                await ws.send_json({"jsonrpc": "2.0", "method": "camera.start_monitor", "params": {"domain": "lan", "interval": 0, "req_id": req_id}, "id": req_id})
            try:
                msg = await ws.receive(timeout=max(0.1, next_ask - time.monotonic()))
            except asyncio.TimeoutError:
                continue
            if msg.type != aiohttp.WSMsgType.TEXT:
                return
            answer = json.loads(msg.data)
            if answer.get("id") is None:
                continue
            result = answer.get("result")
            if "error" not in answer and not (isinstance(result, dict) and result.get("state") == "failed"):
                self._started.set()
