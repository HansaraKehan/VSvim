#!/usr/bin/env node
'use strict';
// nvgui bridge: serves ../web and pipes Neovim's msgpack-RPC stream to a WebSocket.
// Usage: node server.js [nvim args/files]   Env: NVGUI_HOST, NVGUI_PORT, NVGUI_NVIM
const http = require('http');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { WebSocketServer } = require('ws');
const { createApi } = require('./api');
const tools = require('./tools');

const HOST = process.env.NVGUI_HOST || '127.0.0.1';
const PORT = Number(process.env.NVGUI_PORT || 7681);
const NVIM = process.env.NVGUI_NVIM || 'nvim';
const WEB = path.join(__dirname, '..', 'web');
const NVIM_DIR = path.join(__dirname, '..', 'nvim');
const ICONS = path.join(__dirname, 'node_modules', '@vscode', 'codicons', 'dist');
// The app starts the bridge with its own token and project folder; started by hand it uses the folder you are in.
let ROOT = process.env.NVGUI_ROOT && fs.existsSync(process.env.NVGUI_ROOT) ? process.env.NVGUI_ROOT : process.cwd();
const term = require('./term');
const panels = require('./panels');
const NM = path.join(__dirname, 'node_modules');
const XTERM = {
  '/xterm/xterm.js': path.join(NM, '@xterm', 'xterm', 'lib', 'xterm.js'),
  '/xterm/xterm.css': path.join(NM, '@xterm', 'xterm', 'css', 'xterm.css'),
  '/xterm/addon-fit.js': path.join(NM, '@xterm', 'addon-fit', 'lib', 'addon-fit.js'),
};
// Libraries for the Preview panel. It runs in a sandboxed frame, so these need the cross-origin header.
const LIB = {
  '/lib/marked.js': path.join(NM, 'marked', 'marked.min.js'),
  '/lib/mermaid.js': path.join(NM, 'mermaid', 'dist', 'mermaid.min.js'),
  '/lib/katex.js': path.join(NM, 'katex', 'dist', 'katex.min.js'),
  '/lib/katex.css': path.join(NM, 'katex', 'dist', 'katex.min.css'),
};
const KATEX_FONTS = path.join(NM, 'katex', 'dist', 'fonts');
// Stops the bridge after a period without any editor or terminal connection (0 = never).
let idleMin = Number(process.env.NVGUI_IDLE_MINUTES || 0);
let conns = 0, lastSeen = Date.now();
const touch = () => { lastSeen = Date.now(); };
const api = createApi(ROOT, {
  restartNvim: () => { if (nvim) nvim.kill(); },
  setRoot: (p) => { ROOT = p; if (nvim) nvim.kill(); },
  getIdle: () => idleMin,
  setIdle: (m) => { idleMin = Math.max(0, Number(m) || 0); touch(); },
  shutdown: () => setTimeout(() => shutdown('requested'), 100),
});
const SOCK = path.join(process.env.TMPDIR || os.tmpdir(), 'nvgui-' + PORT + '.sock');

function loadToken() {
  const dir = path.join(os.homedir(), '.nvgui');
  const file = path.join(dir, 'token');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch (e) { /* first run */ }
  fs.mkdirSync(dir, { recursive: true });
  const t = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(file, t + '\n', { mode: 0o600 });
  return t;
}
const TOKEN = process.env.NVGUI_TOKEN || loadToken();

function tokenOk(given) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// One long-lived nvim; the app can disconnect and reconnect without losing state.
let nvim = null;
function ensureNvim() {
  if (nvim) return;
  try { fs.unlinkSync(SOCK); } catch (e) { /* none */ }
  const args = ['--headless', '--listen', SOCK, '--cmd', 'set mouse=a noshowmode noshowcmd laststatus=0 number cursorline signcolumn=yes'];
  if (process.env.NVGUI_THEME !== 'none') {
    args.push(
      '--cmd', 'lua vim.opt.rtp:prepend(' + JSON.stringify(NVIM_DIR) + ')',
      '--cmd', 'colorscheme vscode-dark-modern',
      '--cmd', "lua local ok, m = pcall(require, 'nvgui'); if ok then m.setup() end"
    );
  }
  nvim = spawn(NVIM, args.concat(process.argv.slice(2)), { stdio: 'ignore', cwd: ROOT, env: Object.assign({}, process.env, { PATH: tools.fullPath() }) });
  nvim.on('error', (e) => { console.error('cannot start ' + NVIM + ': ' + e.message); tools.note('cannot start ' + NVIM + ': ' + e.message); nvim = null; });
  nvim.on('exit', (code) => { console.log('nvim exited (' + code + ')'); tools.note('nvim exited (' + code + ')'); nvim = null; });
}

function connectNvim(cb, tries) {
  if (tries === undefined) tries = 60;
  const s = net.connect(SOCK);
  s.once('connect', () => cb(null, s));
  s.once('error', (e) => {
    s.destroy();
    if (tries <= 0) return cb(e);
    setTimeout(() => connectNvim(cb, tries - 1), 100);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
};

function serve(base, rel, res) {
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base + path.sep)) { res.writeHead(403); return res.end('forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  touch();
  let u, p;
  try { u = new URL(req.url, 'http://x'); p = decodeURIComponent(u.pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p.startsWith('/api/')) {
    if (!tokenOk(req.headers['x-token'])) { res.writeHead(401); return res.end('unauthorized'); }
    return api(req, res, u);
  }
  if (p.startsWith('/codicon/')) return serve(ICONS, p.slice('/codicon/'.length), res);
  if (LIB[p] || p.startsWith('/lib/fonts/')) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    return LIB[p] ? serve(path.dirname(LIB[p]), path.basename(LIB[p]), res) : serve(KATEX_FONTS, p.slice('/lib/fonts/'.length), res);
  }
  if (p.startsWith('/preview/')) {
    const file = panels.previewFile(ROOT, p);
    if (!file) { res.writeHead(404); return res.end('not found'); }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Security-Policy', 'sandbox allow-scripts');
    return serve(path.dirname(file), path.basename(file), res);
  }
  if (XTERM[p]) return serve(path.dirname(XTERM[p]), path.basename(XTERM[p]), res);
  serve(WEB, p === '/' ? 'index.html' : p.slice(1), res);
});

const wss = new WebSocketServer({ noServer: true });
const termWss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch (e) { return socket.destroy(); }
  if (u.pathname === '/term' && tokenOk(u.searchParams.get('token'))) {
    return termWss.handleUpgrade(req, socket, head, (ws) => { conns++; ws.on('close', () => { conns--; touch(); }); term.attach(ws, {
      cols: u.searchParams.get('cols'), rows: u.searchParams.get('rows'), shell: u.searchParams.get('shell') || '', cwd: ROOT,
    }); });
  }
  if (u.pathname !== '/ws' || !tokenOk(u.searchParams.get('token'))) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, onClient);
});

function onClient(ws) {
  conns++;
  ws.on('close', () => { conns--; touch(); });
  ensureNvim();
  let sock = null, closed = false;
  const queue = []; // messages that arrive while nvim is still starting
  ws.on('message', (d) => { if (sock) sock.write(d); else queue.push(d); });
  ws.on('close', () => { closed = true; if (sock) sock.destroy(); });
  ws.on('error', () => { closed = true; if (sock) sock.destroy(); });
  connectNvim((err, s) => {
    if (err) { console.error('cannot reach nvim: ' + err.message); return ws.close(1011, 'nvim unavailable'); }
    if (closed) return s.destroy();
    sock = s;
    s.on('data', (d) => { if (ws.readyState === 1) ws.send(d, { binary: true }); });
    s.on('close', () => ws.close());
    s.on('error', () => ws.close());
    for (const d of queue.splice(0)) s.write(d);
  });
}

function shutdown(reason) {
  tools.note('stopping: ' + reason);
  console.log('stopping: ' + reason);
  const done = () => { if (nvim) nvim.kill(); process.exit(0); };
  if (!nvim) return done();
  // Unsaved work is written first, so stopping never loses text.
  execFile(NVIM, ['--server', SOCK, '--remote-expr', "execute('silent! wall')"], { timeout: 4000 }, () => done());
}
setInterval(() => { if (idleMin > 0 && conns <= 0 && Date.now() - lastSeen > idleMin * 60000) shutdown('idle for ' + idleMin + ' minutes'); }, Number(process.env.NVGUI_IDLE_CHECK_MS || 15000)).unref();

process.on('exit', () => { if (nvim) nvim.kill(); });
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));

server.listen(PORT, HOST, () => {
  console.log('nvgui bridge ready. Paste this URL into the app (or any browser):');
  if (HOST === '0.0.0.0') {
    // Listening on every address (for example inside the Android Linux environment): show each one.
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal) console.log('  http://' + a.address + ':' + PORT + '/?token=' + TOKEN);
    }
  } else console.log('  http://' + HOST + ':' + PORT + '/?token=' + TOKEN);
  if (HOST !== '127.0.0.1') console.log('Listening beyond localhost: keep the token secret.');
});
