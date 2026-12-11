'use strict';
// File listing and git endpoints for the GUI. All commands run with execFile (no shell).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const CONFIGS = { settings: 'settings.json', keybindings: 'keybindings.json' };

// Like run(), but a non-zero exit code (grep finds nothing) is not an error.
function capture(cmd, args, cwd, timeout) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout: timeout || 15000, maxBuffer: 32 * 1024 * 1024, env: Object.assign({}, process.env, { LC_ALL: 'C.UTF-8' }) }, (err, stdout, stderr) => {
      if (err && err.code !== 1) return reject(new Error(String(stderr || err.message).trim().split('\n')[0]));
      resolve(stdout || '');
    });
  });
}
const tools = require('./tools');

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.on('data', (d) => { b += d; if (b.length > 1e6) { reject(new Error('request too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}

function run(cmd, args, cwd, timeout) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, {
      cwd, timeout: timeout || 20000, maxBuffer: 16 * 1024 * 1024,
      env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }),
    }, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      const msg = String(stderr || '').trim() || String(stdout || '').trim() || err.message;
      const lines = msg.split('\n').filter((l) => l.trim() && !/^On branch /.test(l));
      reject(new Error(lines[0] || msg));
    });
  });
}

// `git status --porcelain=v1 -z -b` -> { branch, ahead, behind, files: [{ path, x, y }] }
function parseStatus(out) {
  const parts = out.split('\0');
  let branch = '', ahead = 0, behind = 0;
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s) continue;
    if (s.startsWith('## ')) {
      let line = s.slice(3);
      const m = /\s\[(.*)\]$/.exec(line);
      if (m) {
        line = line.slice(0, m.index);
        const a = /ahead (\d+)/.exec(m[1]), b = /behind (\d+)/.exec(m[1]);
        ahead = a ? Number(a[1]) : 0; behind = b ? Number(b[1]) : 0;
      }
      branch = line.split('...')[0].replace(/^No commits yet on /, '').replace(/^Initial commit on /, '');
      continue;
    }
    const x = s[0], y = s[1];
    files.push({ path: s.slice(3), x, y });
    if (x === 'R' || x === 'C') i++; // next entry is the original name
  }
  return { branch, ahead, behind, files };
}

function createApi(root, hooks) {
  hooks = hooks || {};
  const configDir = path.join(require('os').homedir(), '.nvgui');
  let top = null;
  const ensureTop = async () => {
    if (!top) top = (await run('git', ['rev-parse', '--show-toplevel'], root, 10000)).trim();
    return top;
  };
  const git = async (args, timeout) => run('git', args, await ensureTop(), timeout);
  const inside = (base, rel) => {
    const p = path.resolve(base, rel);
    return p === base || p.startsWith(base + path.sep);
  };
  const paths = (list) => {
    if (!Array.isArray(list) || !list.length) throw new Error('no paths given');
    for (const p of list) if (typeof p !== 'string' || !p || !inside(top, p)) throw new Error('bad path');
    return list;
  };

  return async function handle(req, res, u) {
    const p = u.pathname;
    try {
      if (req.method === 'GET' && p === '/api/ls') {
        const rel = u.searchParams.get('path') || '';
        if (!inside(root, rel)) throw new Error('outside the project folder');
        const abs = path.resolve(root, rel);
        const ents = await fs.promises.readdir(abs, { withFileTypes: true });
        const items = ents.filter((e) => e.name !== '.git').map((e) => {
          let dir = e.isDirectory();
          if (e.isSymbolicLink()) { try { dir = fs.statSync(path.join(abs, e.name)).isDirectory(); } catch (err) { dir = false; } }
          return { name: e.name, dir };
        });
        items.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
        return json(res, 200, { root, path: rel, items });
      }
      // Folder picker: lists the sub folders of any folder the backend can read (this is the whole phone storage once
      // Termux has been allowed to access it). The token already gives a terminal, so this adds no new exposure.
      if (req.method === 'GET' && p === '/api/dirs') {
        const os = require('os');
        const abs = path.resolve(u.searchParams.get('path') || root);
        const SD = '/storage/emulated/0';
        let storage = 'missing';
        try { fs.readdirSync(SD); storage = 'ok'; } catch (e) { storage = e.code === 'ENOENT' ? 'missing' : 'denied'; }
        const shortcuts = [{ label: 'Home', path: os.homedir() }];
        if (storage === 'ok') {
          for (const [label, sub] of [['Phone storage', ''], ['Downloads', 'Download'], ['Documents', 'Documents'], ['DCIM', 'DCIM']]) {
            const full = sub ? path.join(SD, sub) : SD;
            if (fs.existsSync(full)) shortcuts.push({ label, path: full });
          }
        }
        let dirs = [], error = '';
        try {
          const ents = await fs.promises.readdir(abs, { withFileTypes: true });
          for (const e of ents) {
            if (e.name.startsWith('.')) continue;
            let dir = e.isDirectory();
            if (e.isSymbolicLink()) { try { dir = fs.statSync(path.join(abs, e.name)).isDirectory(); } catch (err) { dir = false; } }
            if (dir) dirs.push(e.name);
          }
          dirs.sort((a, b) => a.localeCompare(b));
        } catch (e) {
          error = e.code === 'EACCES' || e.code === 'EPERM' ? 'denied' : e.code === 'ENOENT' ? 'missing' : e.message;
        }
        return json(res, 200, { path: abs, parent: abs === '/' ? null : path.dirname(abs), dirs, error, storage, shortcuts, root });
      }
      // Switches the project folder. The editor restarts in the new folder.
      if (req.method === 'POST' && p === '/api/root') {
        const b = await readBody(req);
        const abs = path.resolve(String(b.path || ''));
        if (!fs.statSync(abs).isDirectory()) throw new Error('That is not a folder');
        fs.accessSync(abs, fs.constants.R_OK);
        root = abs; top = null;
        if (hooks.setRoot) hooks.setRoot(abs);
        return json(res, 200, { ok: true, root: abs });
      }
      if (req.method === 'GET' && p === '/api/config') {
        const name = u.searchParams.get('name');
        if (!CONFIGS[name]) throw new Error('unknown config');
        let text = '';
        try { text = fs.readFileSync(path.join(configDir, CONFIGS[name]), 'utf8'); } catch (e) { /* not created yet */ }
        return json(res, 200, { text });
      }
      if (req.method === 'POST' && p === '/api/config') {
        const b = await readBody(req);
        if (!CONFIGS[b.name] || typeof b.text !== 'string') throw new Error('bad config');
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(path.join(configDir, CONFIGS[b.name]), b.text);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && p === '/api/files') {
        let list;
        try {
          list = (await capture('git', ['ls-files', '-co', '--exclude-standard', '-z'], root, 15000)).split('\0').filter(Boolean);
        } catch (e) { list = null; }
        if (!list) {
          list = [];
          const walk = (dir, rel) => {
            if (list.length >= 5000) return;
            for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
              if (ent.name === '.git' || ent.name === 'node_modules') continue;
              const r = rel ? rel + '/' + ent.name : ent.name;
              if (ent.isDirectory()) walk(path.join(dir, ent.name), r); else list.push(r);
            }
          };
          try { walk(root, ''); } catch (e) { /* unreadable folder */ }
        }
        return json(res, 200, { root, files: list.slice(0, 20000) });
      }
      if (req.method === 'GET' && p === '/api/search') {
        const q = u.searchParams.get('q') || '';
        if (!q) return json(res, 200, { root, results: [], truncated: false });
        const flag = (n) => u.searchParams.get(n) === '1';
        const ignoreCase = !flag('case') && !(flag('smart') && /[A-Z]/.test(q));
        let out, git = false;
        if (flag('ignore')) {
          try {
            out = await capture('git', ['grep', '-n', '-I', '--no-color', '--untracked', ...(ignoreCase ? ['-i'] : []), ...(flag('regex') ? ['-E'] : ['-F']), '-e', q], root);
            git = true;
          } catch (e) { if (/regular expression|unmatched|invalid|bad/i.test(e.message)) throw e; out = null; }
        }
        if (out === undefined || out === null) {
          out = await capture('grep', ['-rnI', '--exclude-dir=.git', '--exclude-dir=node_modules', ...(ignoreCase ? ['-i'] : []), ...(flag('regex') ? ['-E'] : ['-F']), '-e', q, '.'], root);
        }
        const results = [];
        let truncated = false;
        for (const line of out.split('\n')) {
          const m = /^(.*?):(\d+):(.*)$/.exec(line);
          if (!m) continue;
          if (results.length >= 500) { truncated = true; break; }
          results.push({ file: m[1].replace(/^\.\//, ''), line: Number(m[2]), text: m[3] });
        }
        return json(res, 200, { root, results, truncated, git });
      }
      if (req.method === 'GET' && p === '/api/output') return json(res, 200, { channels: tools.outputs() });
      if (req.method === 'POST' && p === '/api/restart') {
        if (hooks.restartNvim) hooks.restartNvim();
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && p === '/api/env') return json(res, 200, Object.assign(await tools.envInfo(root), { idle: hooks.getIdle ? hooks.getIdle() : 0 }));
      if (req.method === 'POST' && p === '/api/idle') {
        const b = await readBody(req);
        if (hooks.setIdle) hooks.setIdle(b.minutes);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && p === '/api/shutdown') {
        json(res, 200, { ok: true });
        if (hooks.shutdown) hooks.shutdown();
        return undefined;
      }
      if (req.method === 'GET' && p === '/api/tools') return json(res, 200, { env: tools.env(), tools: await tools.list() });
      if (req.method === 'POST' && p === '/api/net/fix') {
        const script = path.join(__dirname, '..', 'tools', 'fix-dns.sh');
        const out = await new Promise((resolve) => {
          require('child_process').execFile('bash', [script], { timeout: 90000, env: Object.assign({}, process.env, { PATH: tools.fullPath() }) },
            (err, stdout, stderr) => resolve({ ok: !err, output: String(stdout || stderr || (err && err.message) || '').trim() }));
        });
        return json(res, 200, out);
      }
      if (req.method === 'POST' && p === '/api/run/plan') {
        const b = await readBody(req);
        const r = tools.runPlan(String(b.file || ''));
        if (r.needs) r.needs = r.needs.map((id) => ({ id, title: (tools.titleOf(id) || id) }));
        return json(res, 200, r);
      }
      if (req.method === 'POST' && p === '/api/tools/install') {
        const b = await readBody(req);
        tools.install(String(b.id || ''));
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && p === '/api/git/status') {
        const out = await git(['status', '--porcelain=v1', '-z', '-b', '--untracked-files=all']);
        return json(res, 200, Object.assign({ top }, parseStatus(out)));
      }
      if (req.method === 'POST' && p.startsWith('/api/git/')) {
        const b = await readBody(req);
        await ensureTop();
        const op = p.slice('/api/git/'.length);
        if (op === 'stage') await git(b.all ? ['add', '-A'] : ['add', '--'].concat(paths(b.paths)));
        else if (op === 'unstage') {
          const list = b.all ? ['.'] : paths(b.paths);
          try { await git(['restore', '--staged', '--'].concat(list)); }
          catch (e) { await git(['rm', '--cached', '-q', '-r', '--'].concat(list)); } // no commits yet
        } else if (op === 'discard') await git(['checkout', '--'].concat(paths(b.paths)));
        else if (op === 'commit') {
          const msg = String(b.message || '').trim();
          if (!msg) throw new Error('Enter a commit message');
          await git(['commit', '-m', msg]);
        } else if (op === 'push') await git(['push'], 60000);
        else if (op === 'pull') await git(['pull', '--ff-only'], 60000);
        else return json(res, 404, { error: 'unknown git action' });
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'not found' });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  };
}

module.exports = { createApi, parseStatus };
