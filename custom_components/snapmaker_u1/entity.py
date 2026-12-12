"""Shared pieces for the Snapmaker U1 entities."""
from homeassistant.helpers.device_registry import DeviceInfo

from .const import DOMAIN


def u1_device_info(ip, coordinator=None) -> DeviceInfo:
    """The same device details from every entity, whichever one is added first."""
    details = {}
    if coordinator is not None:
        details = {"sw_version": coordinator.snapmaker_sw_version, "serial_number": coordinator.snapmaker_serial}
    return DeviceInfo(
        identifiers={(DOMAIN, ip)},
        name=f"Snapmaker U1 ({ip})",
        manufacturer="Nate's Print Shop",
        model="U1 Multi-Tool",
        **details,
    )
