import asyncio
import ipaddress
import aiohttp
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from .const import DOMAIN, CONF_IP_ADDRESS

class SnapmakerConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            # "http://192.168.1.50/" is fine too. The cards need the IP, so a host name won't do.
            ip = user_input[CONF_IP_ADDRESS].strip().removeprefix("http://").strip("/")
            try:
                ip = str(ipaddress.IPv4Address(ip))
            except ValueError:
                errors[CONF_IP_ADDRESS] = "invalid_ip"
            else:
                self._async_abort_entries_match({CONF_IP_ADDRESS: ip})
                error = await self._async_check(ip)
                if not error:
                    return self.async_create_entry(title=f"Snapmaker U1 ({ip})", data={CONF_IP_ADDRESS: ip})
                errors["base"] = error

        typed = (user_input or {}).get(CONF_IP_ADDRESS, vol.UNDEFINED)
        schema = vol.Schema({vol.Required(CONF_IP_ADDRESS, default=typed): str})
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)

    async def _async_check(self, ip):
        url = f"http://{ip}:7125/printer/objects/list"
        try:
            async with async_get_clientsession(self.hass).get(url, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                objects = ((await resp.json()).get("result") or {}).get("objects")
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError):
            return "cannot_connect"
        if objects is None:
            return "not_ready"
        return None if "print_task_config" in objects else "not_u1"
