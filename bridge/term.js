'use strict';
// Terminal sessions for the panel: a shell on a pseudo terminal, relayed over a WebSocket.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const tools = require('./tools');

function pickShell(want) {
  const prefix = process.env.PREFIX || '';
  const list = [want, process.env.SHELL, prefix && path.join(prefix, 'bin', 'bash'), '/bin/bash', '/bin/sh'];
  for (const s of list) { if (s && fs.existsSync(s)) return s; }
  return 'sh';
}

function attach(ws, opts) {
  const python = ['python3', 'python'].find((p) => tools.hasBin(p));
  if (!python) {
    ws.send(Buffer.from('\r\nThe terminal needs Python. Install it from the Extensions view (Python and pip).\r\n'), { binary: true });
    return ws.close();
  }
  const helper = path.join(__dirname, 'pty_helper.py');
  const cols = Math.max(10, Math.min(500, Number(opts.cols) || 80)), rows = Math.max(3, Math.min(200, Number(opts.rows) || 24));
  const p = spawn(python, [helper, String(cols), String(rows), pickShell(opts.shell)], {
    cwd: opts.cwd,
    env: Object.assign({}, process.env, { TERM: 'xterm-256color', COLORTERM: 'truecolor', PATH: tools.fullPath() }),
    stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
  });
  const send = (d) => { if (ws.readyState === 1) ws.send(d, { binary: true }); };
  p.stdout.on('data', send);
  p.stderr.on('data', send);
  p.on('error', (e) => { send(Buffer.from('\r\n' + e.message + '\r\n')); ws.close(); });
  p.on('close', () => ws.close());
  p.stdin.on('error', () => {});
  p.stdio[3].on('error', () => {});
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch (e) { return; }
    if (m.t === 'i' && typeof m.d === 'string') p.stdin.write(m.d);
    else if (m.t === 'r') p.stdio[3].write(Math.max(10, m.c | 0) + ' ' + Math.max(3, m.r | 0) + '\n');
  });
  ws.on('close', () => { try { p.kill('SIGHUP'); } catch (e) { /* gone */ } });
  ws.on('error', () => { try { p.kill('SIGHUP'); } catch (e) { /* gone */ } });
}

module.exports = { attach };
