from homeassistant.components.button import ButtonEntity
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from .const import DOMAIN, CONF_IP_ADDRESS
from .entity import u1_device_info
from .firmware import async_gcode

# {tool} = the toolhead in use (0-3), {extruder} = its Klipper name
PICK_TOOL = "PICK_{extruder}\nACTIVATE_EXTRUDER EXTRUDER={extruder}\n"

async def async_setup_entry(hass, entry, async_add_entities):
    coordinator = hass.data[DOMAIN][entry.entry_id]
    ip = entry.data[CONF_IP_ADDRESS]

    buttons = [
        # Main Printing Controls
        SnapmakerButton(coordinator, hass, ip, "Pause Print", "pause", "PAUSE", "mdi:pause", while_printing=True),
        SnapmakerButton(coordinator, hass, ip, "Resume Print", "resume", "RESUME", "mdi:play", while_printing=True),
        SnapmakerButton(coordinator, hass, ip, "Stop Print", "stop", "CANCEL_PRINT", "mdi:stop", while_printing=True),

        # Axis Homing Controls
        SnapmakerButton(coordinator, hass, ip, "Home All Axes", "home_all", "G28", "mdi:home-assistant"),
        SnapmakerButton(coordinator, hass, ip, "Home Z Axis", "home_z", "G28 Z", "mdi:arrow-up-down"),

        # Multi-Toolhead Selection (A0 = this exact toolhead, whatever the print's tool mapping is)
        SnapmakerButton(coordinator, hass, ip, "Select Tool 1", "select_t0", "T0 A0", "mdi:numeric-1-box"),
        SnapmakerButton(coordinator, hass, ip, "Select Tool 2", "select_t1", "T1 A0", "mdi:numeric-2-box"),
        SnapmakerButton(coordinator, hass, ip, "Select Tool 3", "select_t2", "T2 A0", "mdi:numeric-3-box"),
        SnapmakerButton(coordinator, hass, ip, "Select Tool 4", "select_t3", "T3 A0", "mdi:numeric-4-box"),

        # Filament Management, for the toolhead in use
        SnapmakerButton(coordinator, hass, ip, "Load Filament", "load_filament", PICK_TOOL + "AUTO_FEEDING EXTRUDER={tool} LOAD=1", "mdi:printer-3d-nozzle-heat"),
        SnapmakerButton(coordinator, hass, ip, "Unload Filament", "unload_filament", PICK_TOOL + "AUTO_FEEDING EXTRUDER={tool} UNLOAD=1 STAGE=prepare\nAUTO_FEEDING EXTRUDER={tool} UNLOAD=1 STAGE=doing", "mdi:printer-3d-nozzle-alert"),
    ]

    async_add_entities(buttons)

class SnapmakerButton(CoordinatorEntity, ButtonEntity):
    _attr_has_entity_name = True

    def __init__(self, coordinator, hass, ip, name, obj_key, gcode, icon, while_printing=False):
        super().__init__(coordinator)
        self.hass = hass
        self.ip = ip
        self.gcode = gcode
        self.while_printing = while_printing
        self._attr_icon = icon

        ip_safe = ip.replace(".", "_")
        self._attr_name = name
        self._attr_unique_id = f"snapmaker_{ip_safe}_btn_{obj_key}"

    @property
    def device_info(self):
        return u1_device_info(self.ip, self.coordinator)

    async def async_press(self) -> None:
        data = self.coordinator.data or {}
        if not self.while_printing and (data.get("print_stats") or {}).get("state") == "printing":
            raise HomeAssistantError("This would ruin the print that is running. Pause or stop it first.")

        gcode = self.gcode
        if "{extruder}" in gcode:
            extruder = (data.get("toolhead") or {}).get("extruder") or ""
            if not extruder.startswith("extruder"):
                raise HomeAssistantError("No toolhead is selected. Press one of the Select Tool buttons first.")
            gcode = gcode.format(extruder=extruder, tool=int(extruder.removeprefix("extruder") or 0))

        await async_gcode(async_get_clientsession(self.hass), self.ip, gcode)
        await self.coordinator.async_request_refresh()
