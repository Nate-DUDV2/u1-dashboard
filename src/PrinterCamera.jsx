import React, { useEffect, useRef, useState } from 'react';

// Case camera that works on both firmwares:
//   Extended Firmware: MJPEG stream at /webcam/stream.mjpg
//   Stock Snapmaker:   no stream. Ask for pictures over Moonraker's websocket
//                      ("camera.start_monitor", repeated to keep the camera on)
//                      and read them from /server/files/camera/monitor.jpg
// If one source stops sending pictures the other one is tried again.

const KEEP_ALIVE_MS = 5000;
const POLL_MS = 500;
const FIRST_FRAME_MS = 10000;
const FROZEN_MS = 15000;

const isWholeJpeg = (b) => b.length > 200 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9;
const fingerprint = (b) => { let h = b.length; for (let i = 0; i < b.length; i += Math.max(1, b.length >> 8)) h = (h * 31 + b[i]) >>> 0; return h; };

// Calls onFrame(blobUrl) for each new picture and onFail() once when there are none. Returns a stop function.
function startMonitor(ip, onFrame, onFail) {
  let stopped = false, started = false, ws = null, keepAlive = null, retry = null, poll = null, nextId = 1;
  const begun = Date.now();
  let lastKey = null, lastNew = 0;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(keepAlive); clearTimeout(retry); clearTimeout(poll);
    if (ws) { ws.onclose = null; ws.onerror = null; ws.close(); }
  };
  const fail = () => { if (!stopped) { stop(); onFail(); } };

  const connect = () => {
    if (stopped) return;
    ws = new WebSocket(`ws://${ip}:7125/websocket`);
    const ask = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const id = nextId++;
      // Stock firmware 2.1 expects req_id inside params.
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'camera.start_monitor', params: { domain: 'lan', interval: 0, req_id: id }, id }));
    };
    ws.onopen = () => { ask(); clearInterval(keepAlive); keepAlive = setInterval(ask, KEEP_ALIVE_MS); };
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (!msg || msg.id == null) return;
      if (msg.error) { if (msg.error.code === -32601) fail(); return; }
      if (msg.result?.state !== 'failed') started = true;
    };
    ws.onclose = () => { clearInterval(keepAlive); if (!stopped) retry = setTimeout(connect, 2000); };
  };

  const tick = async () => {
    try {
      const res = await fetch(`http://${ip}:7125/server/files/camera/monitor.jpg?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!stopped && isWholeJpeg(bytes)) {
          const key = `${fingerprint(bytes)}|${res.headers.get('last-modified') || ''}`;
          // The first picture can be left over from an earlier session, unless the camera really started.
          if (key !== lastKey) {
            const fresh = started || lastKey !== null;
            lastKey = key;
            if (fresh) { lastNew = Date.now(); onFrame(URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))); }
          }
        }
      }
    } catch { /* try again on the next tick */ }
    if (stopped) return;
    if (lastNew ? Date.now() - lastNew > FROZEN_MS : Date.now() - begun > FIRST_FRAME_MS) return fail();
    poll = setTimeout(tick, POLL_MS);
  };

  connect();
  tick();
  return stop;
}

export default function PrinterCamera({ ip, type, style, onClick, alt }) {
  const [source, setSource] = useState('stream');
  const [attempt, setAttempt] = useState(0);
  const [frame, setFrame] = useState('');
  const [failed, setFailed] = useState(false);
  const gotStream = useRef(false);

  useEffect(() => { setSource('stream'); setFailed(false); }, [ip, type]);

  useEffect(() => {
    if (type !== 'case') return undefined;
    if (source === 'stream') {
      gotStream.current = false;
      const timer = setTimeout(() => { if (!gotStream.current) setSource('monitor'); }, 8000);
      return () => clearTimeout(timer);
    }
    let last = '';
    const stop = startMonitor(ip,
      (url) => { setFailed(false); setFrame(url); if (last) URL.revokeObjectURL(last); last = url; },
      () => { setFailed(true); setAttempt((n) => n + 1); setSource('stream'); });
    return () => { stop(); setFrame(''); if (last) URL.revokeObjectURL(last); };
  }, [ip, type, source]);

  const onStreamError = () => {
    if (type === 'case') setSource('monitor');
    else setTimeout(() => setAttempt((n) => n + 1), 2000);
  };

  if (source === 'monitor' && type === 'case') {
    return frame
      ? <img src={frame} style={style} onClick={onClick} alt={alt} />
      : <p style={{ color: '#888', textAlign: 'center', padding: '20px' }}>{failed ? 'No picture from the camera yet. Trying again...' : 'Starting camera...'}</p>;
  }
  const path = type === 'case' ? 'webcam' : 'webcam2';
  return (
    <img
      key={`${ip}-${path}-${attempt}`}
      src={`http://${ip}/${path}/stream.mjpg?n=${attempt}`}
      style={style}
      onClick={onClick}
      alt={alt}
      onLoad={() => { gotStream.current = true; setFailed(false); }}
      onError={onStreamError}
    />
  );
}
