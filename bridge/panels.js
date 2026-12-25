'use strict';
// Endpoints for the Preview, Data, API and Git Graph panels. Commands run with execFile (no shell).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFile } = require('child_process');

// Separate from the login token: it only allows reading project files for previews.
const PREVIEW_KEY = crypto.randomBytes(16).toString('hex');

function exec(cmd, args, opts, input) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, Object.assign({ timeout: 30000, maxBuffer: 32 * 1024 * 1024 }, opts), (err, out, serr) => {
      if (err) return reject(new Error(String(serr || out || err.message).trim().split('\n').slice(-3).join('\n')));
      resolve(out);
    });
    if (input !== undefined) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}
const gitEnv = (extra) => Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C.UTF-8' }, extra);
const git = (cwd, args, extra) => exec('git', args, { cwd, env: gitEnv(extra) });
const isHash = (h) => typeof h === 'string' && /^[0-9a-f]{7,40}$/.test(h);
const needHash = (h) => { if (!isHash(h)) throw new Error('bad commit'); return h; };

// ---- API client: the request is sent by the bridge, so browser CORS rules do not get in the way ----
function send(b) {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(b.url); } catch (e) { return reject(new Error('Enter a full URL, for example https://example.com/api')); }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return reject(new Error('Only http and https'));
    const start = Date.now();
    const body = typeof b.body === 'string' && b.body ? Buffer.from(b.body) : null;
    const headers = Object.assign({ 'user-agent': 'nvgui' }, b.headers || {});
    if (body) headers['content-length'] = body.length;
    let timer = null;
    const req = (url.protocol === 'https:' ? https : http).request(url, { method: b.method || 'GET', headers }, (res) => {
      const chunks = [];
      let size = 0, cut = false;
      const done = () => {
        clearTimeout(timer);
        resolve({ status: res.statusCode, statusText: res.statusMessage, headers: res.headers, ms: Date.now() - start, size, truncated: cut, body: Buffer.concat(chunks).toString('utf8') });
      };
      res.on('data', (d) => {
        if (cut) return;
        size += d.length;
        chunks.push(d);
        if (size > 2 * 1024 * 1024) { cut = true; done(); req.destroy(); }
      });
      res.on('end', () => { if (!cut) done(); });
    });
    timer = setTimeout(() => req.destroy(new Error('No answer after 30 seconds')), 30000);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end(body || undefined);
  });
}

// ---- SQLite (through Python, which the terminal already needs) ----
const PY = `
import json, sqlite3, sys, pathlib
a = json.load(sys.stdin)
q = lambda n: '"' + n.replace('"', '""') + '"'
def plain(v):
    if isinstance(v, bytes): return '<blob %d bytes>' % len(v)
    if isinstance(v, int) and abs(v) > 2**53: return str(v)
    return v
uri = pathlib.Path(a['file']).as_uri() + ('?mode=rw' if a.get('write') else '?mode=ro')
db = sqlite3.connect(uri, uri=True, timeout=5)
out = {}
try:
    if a['op'] == 'tables':
        out['tables'] = [r[0] for r in db.execute("select name from sqlite_master where type in ('table','view') and name not like 'sqlite_%' order by name")]
    elif a['op'] == 'update':
        cur = db.execute('update %s set %s = ? where rowid = ?' % (q(a['table']), q(a['column'])), (a['value'], int(a['rowid'])))
        db.commit()
        out['changed'] = cur.rowcount
    else:
        ids = False
        if a.get('table'):
            kind = db.execute("select type from sqlite_master where name = ?", (a['table'],)).fetchone()
            try:
                cur = db.execute('select rowid, * from %s limit 1001' % q(a['table']))
                ids = bool(kind and kind[0] == 'table')
                if not ids: cur = db.execute('select * from %s limit 1001' % q(a['table']))
            except sqlite3.OperationalError:
                cur = db.execute('select * from %s limit 1001' % q(a['table']))
        else:
            cur = db.execute(a['sql'])
        rows = cur.fetchmany(1001)
        cols = [d[0] for d in (cur.description or [])]
        if ids:
            out['ids'] = [str(r[0]) for r in rows[:1000]]
            rows = [r[1:] for r in rows]
            cols = cols[1:]
        out.update(columns=cols, rows=[[plain(v) for v in r] for r in rows[:1000]], more=len(rows) > 1000)
    print(json.dumps(out))
except Exception as e:
    print(json.dumps({'error': str(e)}))
`;
async function sqlite(root, b) {
  const file = path.resolve(root, String(b.file || ''));
  if (!fs.existsSync(file)) throw new Error('No such database file');
  const req = { file, op: b.op, table: b.table, sql: b.sql, column: b.column, value: b.value, rowid: b.rowid, write: b.op === 'update' || (b.op === 'query' && !!b.write) };
  const r = JSON.parse(await exec('python3', ['-c', PY], {}, JSON.stringify(req)));
  if (r.error) throw new Error(r.error);
  return r;
}

// ---- Git graph and interactive rebase ----
async function graph(root) {
  let out = '';
  try {
    out = await git(root, ['log', '--branches', '--remotes', '--tags', 'HEAD', '--date-order', '-n', '300', '--decorate=short', '--pretty=%H%x1f%P%x1f%an%x1f%ar%x1f%D%x1f%s%x1e']);
  } catch (e) { if (!/unknown revision|bad revision|ambiguous argument|does not have any commits/.test(e.message)) throw e; }
  const commits = out.split('\x1e').map((s) => s.replace(/^\n/, '')).filter(Boolean).map((s) => {
    const [hash, parents, author, when, refs, subject] = s.split('\x1f');
    return { hash, parents: parents ? parents.split(' ') : [], author, when, refs: refs ? refs.split(', ') : [], subject };
  });
  const head = commits.length ? (await git(root, ['rev-parse', 'HEAD'])).trim() : '';
  return { commits, head };
}

// The commits from `from` up to HEAD, oldest first: the lines of a rebase todo list.
async function rebaseRange(root, from) {
  needHash(from);
  try { await git(root, ['merge-base', '--is-ancestor', from, 'HEAD']); } catch (e) { throw new Error('That commit is not part of the current branch'); }
  const parents = (await git(root, ['rev-list', '--parents', '-n', '1', from])).trim().split(' ').slice(1);
  const base = parents.length ? parents[0] : null;
  const range = base ? base + '..HEAD' : 'HEAD';
  if (parents.length > 1 || (await git(root, ['rev-list', '--merges', range])).trim()) throw new Error('This range has merge commits. Rebase it in the terminal.');
  const out = await git(root, ['log', '--reverse', '--topo-order', '--pretty=%H%x1f%s', range]);
  const head = (await git(root, ['rev-parse', 'HEAD'])).trim();
  return { base, head, commits: out.split('\n').filter(Boolean).map((l) => { const [hash, subject] = l.split('\x1f'); return { hash, subject }; }) };
}

async function rebase(root, b) {
  const range = await rebaseRange(root, b.from);
  if (range.head !== b.head) throw new Error('The branch changed. Open the rebase list again.');
  const todo = Array.isArray(b.todo) ? b.todo : [];
  const want = new Set(range.commits.map((c) => c.hash));
  const got = new Set(todo.map((t) => t.hash));
  if (todo.length !== want.size || got.size !== want.size || [...got].some((h) => !want.has(h))) throw new Error('The list does not match the commits');
  if (todo.some((t) => !['pick', 'squash', 'fixup', 'drop'].includes(t.action))) throw new Error('bad action');
  const first = todo.find((t) => t.action !== 'drop');
  if (first && first.action !== 'pick') throw new Error('The first kept commit must be "pick"');
  if ((await git(root, ['status', '--porcelain', '--untracked-files=no'])).trim()) throw new Error('Commit or stash your changes first');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nvgui-rebase-'));
  const file = path.join(dir, 'todo');
  fs.writeFileSync(file, todo.map((t) => t.action + ' ' + t.hash).join('\n') + '\n');
  try {
    await git(root, ['-c', 'rebase.autoSquash=false', '-c', 'rebase.updateRefs=false', 'rebase', '-i', range.base || '--root'],
      { GIT_SEQUENCE_EDITOR: "cp '" + file.replace(/'/g, "'\\''") + "'", GIT_EDITOR: 'true' });
  } catch (e) {
    try { await git(root, ['rebase', '--abort']); } catch (x) { /* never started */ }
    throw new Error('Rebase stopped and was undone, nothing changed. ' + e.message);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return { ok: true, before: range.head };
}

async function handle(method, p, u, root, body) {
  if (!p.startsWith('/api/x/')) return undefined;
  const op = p.slice('/api/x/'.length);
  if (method === 'GET') {
    if (op === 'about') return { version: require('./package.json').version };
    if (op === 'previewkey') return { key: PREVIEW_KEY, root };
    if (op === 'graph') return graph(root);
    if (op === 'show') return { text: (await git(root, ['show', '--stat', '--patch', '--no-color', needHash(u.searchParams.get('hash'))])).slice(0, 60000) };
    if (op === 'rebase') return rebaseRange(root, u.searchParams.get('from'));
    return undefined;
  }
  const b = await body();
  if (op === 'http') return send(b);
  if (op === 'sqlite') return sqlite(root, b);
  if (op === 'rebase') return rebase(root, b);
  if (op === 'checkout') { await git(root, ['checkout', needHash(b.hash), '--']); return { ok: true }; }
  if (op === 'branch') {
    const name = String(b.name || '').trim();
    if (!name || name.startsWith('-')) throw new Error('Enter a branch name');
    await git(root, ['checkout', '-b', name, needHash(b.hash)]);
    return { ok: true };
  }
  return undefined;
}

// Static project files for previews: /preview/<key>/path. Hidden files and folders are never served.
function previewFile(root, p) {
  const prefix = '/preview/' + PREVIEW_KEY + '/';
  if (!p.startsWith(prefix)) return null;
  const rel = p.slice(prefix.length);
  if (rel.split('/').some((s) => s.startsWith('.'))) return null;
  try {
    const real = fs.realpathSync(path.resolve(root, rel)), base = fs.realpathSync(root);
    return real.startsWith(base + path.sep) && fs.statSync(real).isFile() ? real : null;
  } catch (e) { return null; }
}

module.exports = { handle, previewFile };
