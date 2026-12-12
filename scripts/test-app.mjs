// Starts a finished app against a pretend printer and checks that it opens, connects and shows live data.
//   node scripts/test-app.mjs <path to the app's program> [screenshot.png]
// Never touches a real printer or your own saved settings.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const [program, shot = 'app.png'] = process.argv.slice(2);
const DEBUG_PORT = 9377;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const picture = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/2wBDARUXFx4aHjshITt8U0ZTfHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHx8fHz/wAARCAAYACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDJooor0ztCiiigAooooAKKKKAP/9k=', 'base64');

// --- the pretend printer (stock firmware: no /webcam, refuses websockets that come with a page address) ---
const heater = (temperature) => ({ temperature, target: 0 });
const status = {
  webhooks: { state: 'ready' },
  print_stats: { state: 'printing', filename: 'test-cube.gcode', print_duration: 60, filament_used: 1000, info: { current_layer: 7, total_layer: 62 } },
  toolhead: { extruder: 'extruder', homed_axes: 'xyz', position: [0, 0, 0, 0] },
  extruder: heater(123.4), extruder1: heater(22), extruder2: heater(23), extruder3: heater(24), heater_bed: heater(54.3),
  fan: { speed: 0 }, gcode_move: { speed_factor: 1 }, display_status: { progress: 0.25 }, virtual_sdcard: { progress: 0.25 },
  print_task_config: { filament_vendor: Array(4).fill('Generic'), filament_type: ['PLA', 'PETG', 'TPU', 'ABS'], filament_sub_type: Array(4).fill('NONE'), filament_color_rgba: Array(4).fill('7B1FA2FF'), filament_exist: Array(4).fill(true) },
};
const seen = { query: false, socket: false, refusedSocket: false };
let frames = 0;
const printer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  const send = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'OPTIONS') return send(200, {});
  if (req.url.startsWith('/printer/objects/query')) { seen.query = true; return send(200, { result: { status } }); }
  if (req.url.startsWith('/printer/info')) return send(200, { result: { state: 'ready', software_version: 'test' } });
  if (req.url.startsWith('/server/files/list')) return send(200, { result: [] });
  if (req.url.startsWith('/server/files/camera/monitor.jpg')) { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Last-Modified': new Date(Date.now() + 1000 * frames++).toUTCString() }); return res.end(picture); }
  return send(404, { error: { code: 404, message: 'Not Found' } });
});
printer.on('upgrade', (req, socket) => {
  socket.on('error', () => {});
  if (req.headers.origin) { seen.refusedSocket = true; return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }
  seen.socket = true;
  const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  const answer = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { state: 'success' } }));
  socket.once('data', () => socket.write(Buffer.concat([Buffer.from([0x81, answer.length]), answer])));
});
await new Promise((done, fail) => { printer.on('error', fail); printer.listen(7125, '127.0.0.1', done); });

// --- the app, with its own empty settings folder ---
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-test-'));
const app = spawn(program, [`--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${home}`], { env: { ...process.env, XDG_CONFIG_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
let output = '', closed = null;
app.stdout.on('data', (d) => { output += d; }); app.stderr.on('data', (d) => { output += d; });
app.on('error', (e) => { closed = e.message; }); app.on('exit', (code, signal) => { closed ??= `closed itself (${code ?? signal})`; });

let problem = '';
try {
  let page;
  for (let i = 0; i < 90 && !page; i++) {
    if (closed) throw new Error(`The app ${closed}`);
    page = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`).then((r) => r.json()).then((list) => list.find((p) => p.type === 'page' && p.url.includes('index.html'))).catch(() => null);
    if (!page) await wait(1000);
  }
  if (!page) throw new Error('The app window never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.onopen = done; ws.onerror = () => fail(new Error('No debug connection')); });
  let id = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const ask = (method, params = {}) => new Promise((done) => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => {
    const { result } = await ask('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result?.result?.value;
  };
  const until = async (what, expression, seconds) => {
    // An error only means the page is still loading
    for (let i = 0; i < seconds * 2; i++) { if (closed) throw new Error(`The app ${closed}`); if (await js(expression).catch(() => false)) { console.log(`PASS ${what}`); return; } await wait(500); }
    throw new Error(`Failed: ${what}`);
  };
  await until('the app opens', `document.getElementById('root').children.length > 0`, 30);
  await until('its own settings are separate from yours', `localStorage.getItem('lastIp') === null`, 1);
  await js(`localStorage.setItem('lastIp', '127.0.0.1'); localStorage.setItem('printers', '["127.0.0.1"]'); location.reload()`); await wait(1000);
  await until('it has a Connect button', `[...document.querySelectorAll('button')].some((b) => /^\\W*connect\\W*$/i.test(b.textContent))`, 20);
  await js(`[...document.querySelectorAll('button')].find((b) => /^\\W*connect\\W*$/i.test(b.textContent)).click()`);
  await until('it shows the printer\'s live temperature', `/123(\\.4)?\\s*°/.test(document.body.innerText)`, 20);
  await until('it shows the loaded spools', `['PETG', 'TPU', 'ABS'].every((m) => document.body.innerText.includes(m))`, 10);
  await js(`[...document.querySelectorAll('*')].filter((e) => e.textContent.includes('Click to start Camera')).pop().click()`);
  await until('it shows the stock camera', `[...document.images].some((i) => i.src.startsWith('blob:') && i.naturalWidth > 0)`, 40);
  if (!seen.socket || seen.refusedSocket) throw new Error('The camera connection was refused');
  const { result } = await ask('Page.captureScreenshot', { format: 'png' });
  if (result?.data) fs.writeFileSync(shot, Buffer.from(result.data, 'base64'));
  console.log('The app works.');
} catch (e) { problem = e.message; }
app.kill(); await wait(1500); if (closed === null) app.kill('SIGKILL');
printer.closeAllConnections(); printer.close();
if (problem) { console.error(`FAIL ${problem}\n--- app output ---\n${output.slice(-3000)}`); process.exitCode = 1; }
setTimeout(() => process.exit(), 500);
