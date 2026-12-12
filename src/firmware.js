// Tells Extended Firmware and stock Snapmaker firmware apart, and edits a spool on either one.

const post = (ip, path, body) => fetch(`http://${ip}:7125${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

// true = Extended Firmware, false = stock, null = can't tell yet (printer starting or offline).
export async function detectExtended(ip) {
  try {
    const info = await (await fetch(`http://${ip}:7125/printer/info`)).json();
    if (info?.result?.state !== 'ready') return null;
    // Extended adds this endpoint. Without a channel it only answers with an error, so nothing changes.
    const res = await post(ip, '/printer/filament_detect/set', {});
    if (res.status === 404) return false;
    return res.status === 400 ? true : null;
  } catch { return null; }
}

const gcodeText = (value, fallback) => String(value || '').replace(/[^\w .+-]/g, '').trim().slice(0, 30) || fallback;

// Returns '' when saved, else the reason it wasn't.
export async function saveSpool(ip, { index, vendor, type, colorHex, subType = 'NONE' }) {
  const hex = String(colorHex || '').replace('#', '').toUpperCase();
  const color = /^[0-9A-F]{6}$/.test(hex) ? hex : 'FFFFFF';
  let res = await post(ip, '/printer/filament_detect/set', {
    channel: index, info: { VENDOR: vendor, MAIN_TYPE: type, SUB_TYPE: subType, RGB_1: parseInt(color, 16), ALPHA: 255 },
  });
  if (res.status === 404) {
    // Stock firmware: Snapmaker's own command. FORCE also allows spools read from an RFID tag.
    const script = `SET_PRINT_FILAMENT_CONFIG CONFIG_EXTRUDER=${index} VENDOR="${gcodeText(vendor, 'Generic')}" FILAMENT_TYPE="${gcodeText(type, 'PLA')}" FILAMENT_SUBTYPE="${gcodeText(subType, 'NONE')}" FILAMENT_COLOR_RGBA=${color}FF FORCE=1`;
    res = await post(ip, '/printer/gcode/script', { script });
  }
  return res.ok ? '' : errorText(res);
}

// Snapmaker wraps its messages in JSON: {"coded": "...", "msg": "...", ...}
async function errorText(res) {
  const answer = await res.json().catch(() => null);
  const message = String(answer?.error?.message || `The printer answered ${res.status}.`);
  return message.match(/"msg"\s*:\s*"([^"]+)"/)?.[1] || message;
}

const optionsScript = (bedLeveling, timelapse, toolMap) => [
  `SET_PRINT_PREFERENCES BED_LEVEL=${bedLeveling ? 1 : 0} TIME_LAPSE_CAMERA=${timelapse ? 1 : 0} FLOW_CALIBRATE=0`,
  ...toolMap.map((tool, i) => `SET_PRINT_EXTRUDER_MAP CONFIG_EXTRUDER=${i} MAP_EXTRUDER=${tool}`),
].join('\n');

// Which of T0-T3 a print file uses, or an empty list if the printer can't say.
async function usedTools(ip, filename) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch(`http://${ip}:7125/server/files/metadata?filename=${encodeURIComponent(filename)}`).catch(() => null);
    if (res?.ok) {
      const used = (await res.json().catch(() => null))?.result?.filament_used_mm;
      return Array.isArray(used) ? used.slice(0, 4).flatMap((length, tool) => (length ? [tool] : [])) : [];
    }
    await new Promise(resolve => setTimeout(resolve, 1000)); // a file that was just uploaded is still being read
  }
  return [];
}

// Starts a stored file. toolMap[0] is the toolhead that prints T0, and so on. Throws with the reason if it doesn't start.
export async function startPrint(ip, filename, { bedLeveling, timelapse, toolMap }) {
  let script = optionsScript(bedLeveling, timelapse, toolMap);
  const used = new Set((await usedTools(ip, filename)).map(tool => toolMap[tool]));
  // The printer only feeds, preheats and primes the toolheads in this list
  if (used.size) script += `\nSET_PRINT_USED_EXTRUDERS EXTRUDERS=${[...used].sort().join(',')}`;
  let res = await post(ip, '/printer/gcode/script', { script });
  if (!res.ok) throw new Error(await errorText(res));
  res = await post(ip, '/printer/print/start', { filename });
  let problem = '';
  if (!res.ok) problem = await errorText(res);
  else {
    const result = (await res.json().catch(() => null))?.result;
    if (result?.state === 'error') problem = result.message || "The printer isn't ready.";
  }
  if (problem) {
    // Back to normal, otherwise T0 would keep meaning another toolhead until the next print
    await post(ip, '/printer/gcode/script', { script: optionsScript(false, false, [0, 1, 2, 3]) }).catch(() => {});
    throw new Error(problem);
  }
}
