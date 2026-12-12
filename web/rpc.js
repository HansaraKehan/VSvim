// Connection to the bridge: Neovim msgpack-RPC over a WebSocket, plus the bridge's HTTP API.
import { encode, Decoder } from './msgpack.js';
import { createDemo } from './demo.js'; // PREVIEW

export const token = new URLSearchParams(location.search).get('token') || '';
const handlers = { open: [], close: [], redraw: [], notify: [] };
export const on = (ev, fn) => handlers[ev].push(fn);
const emit = (ev, a) => handlers[ev].forEach((fn) => fn(a));

// PREVIEW-START
// Preview mode: runs the interface against a fake editor when there is no bridge (opened as a file or with ?demo).
export const DEMO = !!window.NVGUI_DEMO || location.protocol === 'file:' || new URLSearchParams(location.search).has('demo');
let demo = null;
// PREVIEW-END
let ws = null, nextId = 1, retry = 0, dec = new Decoder();
const pending = new Map();

export function isOpen() {
  // PREVIEW-START
  if (DEMO) return !!demo;
  // PREVIEW-END
  return !!ws && ws.readyState === 1;
}
function send(m) {
  // PREVIEW-START
  if (DEMO) { if (demo) demo.rpc(m); return; }
  // PREVIEW-END
  if (isOpen()) ws.send(encode(m));
}
export const notify = (method, params) => send([2, method, params]);
export function request(method, params, cb) {
  const id = nextId++;
  if (cb) pending.set(id, cb);
  send([0, id, method, params]);
  return id;
}
export const keys = (s) => notify('nvim_input', [s]);
export const call = (method, params) => new Promise((resolve, reject) => {
  if (!isOpen()) return reject(new Error('Not connected'));
  const id = request(method, params, (err, res) => {
    clearTimeout(timer);
    if (err) reject(new Error(Array.isArray(err) ? err[1] : String(err)));
    else resolve(res);
  });
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('The editor did not respond')); }, 8000);
});
export const cmd = (name, ...args) => call('nvim_cmd', [{ cmd: name, args: args.map(String) }, {}]);
export const lua = (code, args) => call('nvim_exec_lua', [code, args || []]);

function onMessage(m) {
  if (!Array.isArray(m)) return;
  if (m[0] === 2 && m[1] === 'redraw') emit('redraw', m[2]);
  else if (m[0] === 2) emit('notify', { method: m[1], params: m[2] });
  else if (m[0] === 1) { const cb = pending.get(m[1]); if (cb) { pending.delete(m[1]); cb(m[2], m[3]); } }
  else if (m[0] === 0) send([1, m[1], 'not supported', null]);
}

export function connect() {
  // PREVIEW-START
  if (DEMO) {
    if (demo) return;
    demo = createDemo({
      redraw: (events) => emit('redraw', events),
      reply: (id, err, res) => { const cb = pending.get(id); if (cb) { pending.delete(id); cb(err, res); } },
    });
    setTimeout(() => emit('open'), 30);
    return;
  }
  // PREVIEW-END
  if (ws && ws.readyState <= 1) return;
  clearTimeout(retry);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(proto + '//' + location.host + '/ws?token=' + encodeURIComponent(token));
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { dec = new Decoder(); pending.clear(); emit('open'); };
  ws.onmessage = (ev) => {
    dec.push(new Uint8Array(ev.data));
    let msgs;
    try { msgs = dec.drain(); } catch (e) { ws.close(); return; }
    for (const m of msgs) onMessage(m);
  };
  ws.onclose = () => { emit('close'); retry = setTimeout(connect, 1500); };
}

export async function api(path, body) {
  // PREVIEW-START
  if (DEMO) return demo ? demo.api(path, body) : Promise.reject(new Error('Not connected'));
  // PREVIEW-END
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-token': token, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
