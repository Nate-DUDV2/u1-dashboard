import json
from homeassistant.components.text import TextEntity
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from .const import CONF_IP_ADDRESS
from .entity import u1_device_info
from .firmware import async_gcode

async def async_setup_entry(hass, entry, async_add_entities):
    ip = entry.data[CONF_IP_ADDRESS]
    async_add_entities([SnapmakerTerminal(hass, ip)])

class SnapmakerTerminal(TextEntity):
    """Sends G-code to the printer: plain text, or {"commands": [...]} for several lines."""
    _attr_has_entity_name = True

    def __init__(self, hass, ip):
        self.hass = hass
        self.ip = ip
        self.ip_safe = ip.replace(".", "_")
        self._attr_name = "Terminal"
        self._attr_unique_id = f"snapmaker_{self.ip_safe}_terminal"
        self._attr_icon = "mdi:shadow-box"
        self._attr_native_value = ""

    @property
    def device_info(self):
        return u1_device_info(self.ip)

    async def async_set_value(self, value: str) -> None:
        self._attr_native_value = value[:30] + "..." if len(value) > 30 else value
        self.async_write_ha_state()

        commands = [value]
        if value.startswith("{"):
            try:
                commands = [str(cmd) for cmd in json.loads(value)["commands"]]
            except (ValueError, KeyError, TypeError) as err:
                raise HomeAssistantError(f"Not a valid command list: {err}") from err
        if not any(cmd.strip() for cmd in commands):
            return

        session = async_get_clientsession(self.hass)
        try:
            await async_gcode(session, self.ip, "\n".join(commands))
        except HomeAssistantError:
            # The printer stops at the line that failed. Don't leave it in relative mode.
            if commands[-1].startswith("RESTORE_GCODE_STATE"):
                try:
                    await async_gcode(session, self.ip, commands[-1])
                except HomeAssistantError:
                    pass
            raise
