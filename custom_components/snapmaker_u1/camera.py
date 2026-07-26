import asyncio
import logging
from homeassistant.components.camera import Camera
from homeassistant.helpers.aiohttp_client import async_get_clientsession, async_aiohttp_proxy_web
from homeassistant.helpers.device_registry import DeviceInfo
from .const import DOMAIN, CONF_IP_ADDRESS

_LOGGER = logging.getLogger(__name__)

async def async_setup_entry(hass, entry, async_add_entities):
    ip = entry.data[CONF_IP_ADDRESS]
    async_add_entities([
        # We flag the USB camera so the script knows to treat it differently
        SnapmakerCamera(hass, ip, "Case Camera", f"http://{ip}/webcam/stream.mjpg", "case_cam", is_usb=False),
        SnapmakerCamera(hass, ip, "USB Camera", f"http://{ip}/webcam2/stream.mjpg", "usb_cam", is_usb=True)
    ])

class SnapmakerCamera(Camera):
    _attr_has_entity_name = True

    def __init__(self, hass, ip, name, stream_url, cam_id, is_usb):
        super().__init__()
        self.hass = hass
        self.ip = ip
        self.stream_url = stream_url
        self.is_usb = is_usb
        ip_safe = ip.replace(".", "_")
        self._attr_name = name
        self._attr_unique_id = f"snapmaker_{ip_safe}_{cam_id}"

    @property
    def device_info(self) -> DeviceInfo:
        return DeviceInfo(identifiers={(DOMAIN, self.ip)})

    async def async_camera_image(self, width: int | None = None, height: int | None = None) -> bytes | None:
        session = async_get_clientsession(self.hass)
        try:
            async with session.get(self.stream_url, timeout=10) as response:
                if response.status != 200:
                    return None
                buffer = b""
                async for chunk in response.content.iter_chunked(4096):
                    buffer += chunk
                    start = buffer.find(b"\xff\xd8")
                    if start != -1:
                        end = buffer.find(b"\xff\xd9", start)
                        if end != -1:
                            return buffer[start:end + 2]
                    if len(buffer) > 1024000:
                        break
        except Exception as err:
            pass
        return None

    async def handle_async_mjpeg_stream(self, request):
        # THE FIX: If it's the USB camera, we DO NOT use the straight pipe.
        # super().handle_async_mjpeg_stream forces HA to natively transcode the snapshot images into a clean video!
        if self.is_usb:
            return await super().handle_async_mjpeg_stream(request)

        # For the Case Camera, use the straight pipe because we know the phone likes it.
        session = async_get_clientsession(self.hass)
        try:
            return await async_aiohttp_proxy_web(self.hass, request, session.get(self.stream_url))
        except Exception as err:
            return None