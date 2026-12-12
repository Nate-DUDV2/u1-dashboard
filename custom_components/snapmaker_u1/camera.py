import logging
import time
import aiohttp
from homeassistant.components.camera import Camera
from homeassistant.helpers.aiohttp_client import async_get_clientsession, async_aiohttp_proxy_web
from .const import CONF_IP_ADDRESS
from .entity import u1_device_info
from .firmware import StockCamera

_LOGGER = logging.getLogger(__name__)

async def async_setup_entry(hass, entry, async_add_entities):
    ip = entry.data[CONF_IP_ADDRESS]
    async_add_entities([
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
        self._stock_camera = None if is_usb else StockCamera(async_get_clientsession(hass), ip)
        self._stream_checked = None
        self._stream_found = True
        ip_safe = ip.replace(".", "_")
        self._attr_name = name
        self._attr_unique_id = f"snapmaker_{ip_safe}_{cam_id}"

    @property
    def device_info(self):
        return u1_device_info(self.ip)

    async def async_will_remove_from_hass(self) -> None:
        if self._stock_camera:
            await self._stock_camera.async_stop()

    async def _async_has_stream(self) -> bool:
        """Extended Firmware streams video, stock firmware doesn't. Checked once a minute."""
        if self._stock_camera is None:
            return True
        now = time.monotonic()
        if self._stream_checked is None or now - self._stream_checked > 60:
            self._stream_checked = now
            try:
                async with async_get_clientsession(self.hass).get(self.stream_url, timeout=aiohttp.ClientTimeout(total=5)) as response:
                    self._stream_found = response.status == 200 and "multipart" in response.headers.get("Content-Type", "")
            except Exception:
                self._stream_found = False
        return self._stream_found

    async def async_camera_image(self, width: int | None = None, height: int | None = None) -> bytes | None:
        if not await self._async_has_stream():
            return await self._stock_camera.async_image()

        session = async_get_clientsession(self.hass)
        try:
            async with session.get(self.stream_url, timeout=aiohttp.ClientTimeout(total=10)) as response:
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
            _LOGGER.debug("No picture from %s: %s", self.stream_url, err)
        return None

    async def handle_async_mjpeg_stream(self, request):
        # Force HA to transcode the USB stream so iOS Safari on LTE can read it cleanly
        if self.is_usb:
            return await super().handle_async_mjpeg_stream(request)

        # Stock firmware: no stream to pass on, so Home Assistant makes one from pictures
        if not await self._async_has_stream():
            return await super().handle_async_mjpeg_stream(request)

        # Fast proxy pipe for the standard Case Camera
        session = async_get_clientsession(self.hass)
        try:
            return await async_aiohttp_proxy_web(self.hass, request, session.get(self.stream_url, timeout=aiohttp.ClientTimeout(total=None, sock_read=30)))
        except Exception as err:
            _LOGGER.debug("Stream from %s ended: %s", self.stream_url, err)
            return None
