// The views that can be shown in a side bar or panel. Each one fills ctx.el and sets ctx.draw (and ctx.poll in ms).
import { call, cmd, lua, api, token } from './rpc.js';
import { $, esc, ic, btn, el, toast, fail, dialog, writeClip, popupMenu } from './util.js';
import { S, bus } from './state.js';
import { baseName, groupGit, filterActions, SEVERITY } from './logic.js';
import { ACTIONS } from './actions.js';
import { runSpec, execHooks, GOTO_LUA } from './exec.js';

export const VIEWS = {};
export function registerView(def) { VIEWS[def.id] = def; }

const row = (html, fn, pad) => {
  const r = el('div', 'row', html);
  r.style.paddingLeft = (pad === undefined ? 12 : pad) + 'px';
  if (fn) r.onclick = fn;
  return r;
};
const head = (title, n) => el('div', 'sec', '<span>' + esc(title) + '</span>' + (n === undefined ? '' : '<span class="n">' + n + '</span>'));
const empty = (html) => el('div', 'empty', html);
const open = (abs) => cmd('edit', abs).catch(fail);
// Re-running draw() while another draw() is still waiting must not paint stale results.
const fresh = (ctx) => { const n = (ctx.seq = (ctx.seq || 0) + 1); return () => n === ctx.seq; };

// ---- Explorer ----
async function listDir(ctx, container, rel, depth) {
  const r = await api('/api/ls?path=' + encodeURIComponent(rel));
  S.rootAbs = r.root;
  S.rootName = baseName(r.root);
  for (const it of r.items) {
    const childRel = rel ? rel + '/' + it.name : it.name;
    const item = row((it.dir ? ic('chevron-right', 'chev') : '<i class="sp"></i>') + ic(it.dir ? 'folder' : 'file', 'fi') + '<span class="nm">' + esc(it.name) + '</span>', null, 8 + depth * 14);
    if (it.dir) {
      const child = el('div');
      let isOpen = false;
      item.onclick = async () => {
        isOpen = !isOpen;
        item.querySelector('.chev').className = 'codicon codicon-chevron-' + (isOpen ? 'down' : 'right') + ' chev';
        if (isOpen) { try { await listDir(ctx, child, childRel, depth + 1); } catch (e) { fail(e); } } else child.innerHTML = '';
      };
      container.append(item, child);
    } else {
      item.onclick = () => open(r.root + '/' + childRel);
      container.append(item);
    }
  }
}
registerView({ id: 'explorer', title: 'Explorer', icon: 'files', kind: 'side', create(ctx) {
  ctx.tools.append(
    btn('new-file', 'New File...', () => ctx.run('explorer.newFile')),
    btn('refresh', 'Refresh Explorer', () => ctx.draw()),
  );
  ctx.draw = async () => {
    const ok = fresh(ctx);
    const box = el('div');
    try { await listDir(ctx, box, '', 0); } catch (e) { if (ok()) ctx.el.innerHTML = ''; if (ok()) ctx.el.append(empty(esc(e.message))); return; }
    if (!ok()) return;
    ctx.el.innerHTML = '';
    ctx.el.append(head(S.rootName || 'Project'), box);
  };
} });

// ---- Search ----
registerView({ id: 'search', title: 'Search', icon: 'search', kind: 'side', create(ctx) {
  let caseSens = false, regex = false, timer = 0;
  ctx.el.innerHTML = '<div class="pad"><div class="sbox"><input class="search" id="q-in" placeholder="Search" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="opt" id="q-case" title="Match Case">Aa</button><button class="opt" id="q-re" title="Use Regular Expression">.*</button></div></div><div class="results"></div>';
  const input = ctx.el.querySelector('#q-in'), out = ctx.el.querySelector('.results');
  const toggle = (b, on) => b.classList.toggle('on', on);
  async function run() {
    const q = input.value;
    if (!q) { out.innerHTML = ''; return; }
    const ok = fresh(ctx);
    out.innerHTML = '';
    out.append(empty('Searching…'));
    let r;
    try {
      r = await api('/api/search?q=' + encodeURIComponent(q) + '&case=' + (caseSens ? 1 : 0) + '&regex=' + (regex ? 1 : 0) + '&smart=' + (ctx.get('search.smartCase') ? 1 : 0) + '&ignore=' + (ctx.get('search.useIgnoreFiles') ? 1 : 0));
    } catch (e) { if (ok()) { out.innerHTML = ''; out.append(empty(esc(e.message))); } return; }
    if (!ok()) return;
    out.innerHTML = '';
    if (!r.results.length) { out.append(empty('No results found.')); return; }
    const files = new Map();
    for (const m of r.results) { if (!files.has(m.file)) files.set(m.file, []); files.get(m.file).push(m); }
    out.append(head(r.results.length + ' results in ' + files.size + ' files' + (r.truncated ? ' (first ' + r.results.length + ')' : '')));
    for (const [file, list] of files) {
      out.append(row(ic('chevron-down') + ic('file', 'fi') + '<span class="nm">' + esc(baseName(file)) + '<span class="dim">' + esc(file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '') + '</span></span><span class="n">' + list.length + '</span>', null, 8));
      for (const m of list) out.append(row('<span class="nm"><span class="ln">' + m.line + '</span>' + esc(m.text.trim().slice(0, 200)) + '</span>', () => lua(GOTO_LUA, [r.root + '/' + file, m.line, 1]).catch(fail), 22));
    }
  }
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 350); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(); } };
  ctx.el.querySelector('#q-case').onclick = (e) => { caseSens = !caseSens; toggle(e.currentTarget, caseSens); run(); };
  ctx.el.querySelector('#q-re').onclick = (e) => { regex = !regex; toggle(e.currentTarget, regex); run(); };
  ctx.tools.append(btn('refresh', 'Refresh', run), btn('clear-all', 'Clear Search Results', () => { input.value = ''; out.innerHTML = ''; }));
  ctx.focus = () => input.focus();
  ctx.draw = () => {};
} });

// ---- Source Control ----
function scmRow(ctx, f, staged) {
  const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
  const r = row(ic('file', 'fi') + '<span class="nm">' + esc(baseName(f.path)) + '<span class="dim">' + esc(dir) + '</span></span>' +
    (f.s === 'D' ? '' : '<button class="rb df" aria-label="Open Changes">' + ic('diff') + '</button>') +
    (staged ? '' : '<button class="rb d" aria-label="Discard Changes">' + ic('discard') + '</button>') +
    '<button class="rb s" aria-label="' + (staged ? 'Unstage Changes' : 'Stage Changes') + '">' + ic(staged ? 'remove' : 'add') + '</button>' +
    '<span class="sv st-' + f.s + '">' + f.s + '</span>');
  r.onclick = (e) => { if (!e.target.closest('.rb') && f.s !== 'D') open(S.scm.data.top + '/' + f.path); };
  r.querySelector('.s').onclick = () => gitDo(ctx, staged ? 'unstage' : 'stage', { paths: [f.path] });
  const df = r.querySelector('.df');
  if (df) df.onclick = () => lua("require('nvgui.git').diff(...)", [S.scm.data.top + '/' + f.path]).catch(fail);
  const d = r.querySelector('.d');
  if (d) d.onclick = async () => {
    const ok = await dialog({ title: 'Discard Changes', text: 'Discard changes to ' + f.path + '? This cannot be undone.', ok: 'Discard' });
    if (!ok) return;
    if (f.s === 'U') toast('Untracked files are not deleted here'); else gitDo(ctx, 'discard', { paths: [f.path] });
  };
  return r;
}
export async function refreshGit() {
  if (S.scm.off) return;
  try {
    const s = await api('/api/git/status');
    Object.assign(S.scm, { branch: s.branch, count: s.files.length, data: s });
  } catch (e) {
    if (/not a git repository|ENOENT/i.test(e.message)) Object.assign(S.scm, { branch: '', count: 0, off: true, data: null });
  }
  bus.emit('scm');
}
async function gitDo(ctx, op, body) {
  try { await api('/api/git/' + op, body || {}); } catch (e) { fail(e); }
  await refreshGit();
  ctx.draw();
}
registerView({ id: 'scm', title: 'Source Control', icon: 'source-control', kind: 'side', create(ctx) {
  const sync = async (op) => {
    if (ctx.get('git.confirmSync') && !(await dialog({ title: op === 'push' ? 'Push' : 'Pull', text: 'This will ' + op + ' commits ' + (op === 'push' ? 'to' : 'from') + ' the remote.', ok: 'OK' }))) return;
    toast(op === 'push' ? 'Pushing…' : 'Pulling…');
    await gitDo(ctx, op);
  };
  ctx.tools.append(btn('arrow-down', 'Pull', () => sync('pull')), btn('arrow-up', 'Push', () => sync('push')), btn('refresh', 'Refresh', () => ctx.draw()));
  ctx.draw = async () => {
    const ok = fresh(ctx);
    if (!ctx.get('git.enabled')) { ctx.el.innerHTML = ''; ctx.el.append(empty('Git is turned off in settings.')); return; }
    let s;
    try { s = await api('/api/git/status'); } catch (e) {
      if (ok()) { ctx.el.innerHTML = ''; ctx.el.append(empty(esc(e.message) + '<br>Run <b>git init</b> in the project folder to start.')); }
      return;
    }
    if (!ok()) return;
    Object.assign(S.scm, { branch: s.branch, count: s.files.length, data: s });
    bus.emit('scm');
    let files = s.files;
    if (ctx.get('git.untrackedChanges') === 'hidden') files = files.filter((f) => f.y !== '?');
    const g = groupGit(files);
    ctx.el.innerHTML = '<div class="pad"><textarea id="cmsg" placeholder="Message (commit on ' + esc(s.branch) + ')"></textarea><button class="btn" id="cbtn">' + ic('check') + ' Commit</button></div>';
    ctx.el.querySelector('#cbtn').onclick = async () => {
      try { await api('/api/git/commit', { message: ctx.el.querySelector('#cmsg').value }); toast('Committed'); } catch (e) { fail(e); }
      await refreshGit();
      ctx.draw();
    };
    const section = (title, list, staged, all) => {
      if (!list.length) return;
      const h = head(title, list.length);
      h.append(el('span', 'grow'), btn(staged ? 'remove' : 'add', staged ? 'Unstage All Changes' : 'Stage All Changes', () => gitDo(ctx, all, { all: true })));
      ctx.el.append(h);
      for (const f of list) ctx.el.append(scmRow(ctx, f, staged));
    };
    section('Staged Changes', g.staged, true, 'unstage');
    section('Changes', g.changes, false, 'stage');
    if (!g.staged.length && !g.changes.length) ctx.el.append(empty('No changes. Your working tree is clean.'));
  };
} });

// ---- Run and Debug ----
export const DBG_LUA = `local ok, m = pcall(require, 'nvgui.dbg') if not ok then return nil end return m.state()`;
export async function debugState() { try { return await lua(DBG_LUA); } catch (e) { return null; } }
registerView({ id: 'debug', title: 'Run and Debug', icon: 'debug-alt', kind: 'side', create(ctx) {
  const act = (icon, label, id) => btn(icon, label, () => ctx.run(id));
  ctx.tools.append(
    act('debug-start', 'Start or Continue (F5)', 'workbench.action.debug.start'), act('debug-step-over', 'Step Over (F10)', 'workbench.action.debug.stepOver'),
    act('debug-step-into', 'Step Into (F11)', 'workbench.action.debug.stepInto'), act('debug-step-out', 'Step Out (Shift+F11)', 'workbench.action.debug.stepOut'),
    act('debug-stop', 'Stop (Shift+F5)', 'workbench.action.debug.stop'), act('circle-filled', 'Toggle Breakpoint (F9)', 'editor.debug.action.toggleBreakpoint'),
  );
  ctx.poll = 1000;
  let last = null;
  ctx.draw = async () => {
    const ok = fresh(ctx);
    const s = await debugState();
    if (!ok()) return;
    const sig = JSON.stringify(s);
    if (sig === last) return;
    last = sig;
    ctx.el.innerHTML = '';
    if (!s || !s[5]) { ctx.el.append(empty('The debugger is not installed yet. Open the Extensions view and install <b>Debugger core</b> plus the debugger for your language, then restart the bridge.')); return; }
    const go = (file, line) => () => lua(GOTO_LUA, [file, line, 1]).catch(fail);
    const names = { idle: 'Not debugging', running: 'Running', paused: 'Paused' };
    ctx.el.append(head(names[s[0]] || s[0]));
    if (s[0] === 'idle' && !s[4].length) ctx.el.append(empty('Open a file, add a breakpoint with the red dot button above, then press Start.'));
    if (s[2].length) { ctx.el.append(head('Variables', s[2].length)); for (const v of s[2]) ctx.el.append(row('<span class="nm">' + esc(v[0]) + ' = ' + esc(v[1]) + '<span class="dim">' + esc(v[2]) + '</span></span>')); }
    if (s[1].length) { ctx.el.append(head('Call Stack', s[1].length)); for (const f of s[1]) ctx.el.append(row('<span class="nm">' + esc(f[0]) + '<span class="dim">' + esc(baseName(f[1])) + ':' + f[2] + '</span></span>', go(f[1], f[2]))); }
    if (s[4].length) { ctx.el.append(head('Breakpoints', s[4].length)); for (const b of s[4]) ctx.el.append(row(ic('circle-filled', 'sev-error') + '<span class="nm">' + esc(baseName(b[0])) + '<span class="dim">line ' + b[1] + '</span></span>', go(b[0], b[1]))); }
  };
} });

// ---- Extensions (installable tools) ----
registerView({ id: 'extensions', title: 'Extensions', icon: 'extensions', kind: 'side', create(ctx) {
  ctx.poll = 2500;
  let last = '';
  ctx.tools.append(btn('refresh', 'Refresh', () => { last = ''; ctx.draw(); }));
  ctx.draw = async () => {
    const ok = fresh(ctx);
    let list, info = null;
    try { const r = await api('/api/tools'); list = r.tools; info = r.env; } catch (e) { if (ok()) { ctx.el.innerHTML = ''; ctx.el.append(empty(esc(e.message))); } return; }
    if (!ok()) return;
    const sig = JSON.stringify(list);
    if (sig === last) return;
    last = sig;
    ctx.el.innerHTML = '';
    if (info && info.pm) ctx.el.append(empty('Connected to <b>' + esc(info.label) + '</b>. Installs use <b>' + esc(info.pm) + '</b>.'));
    let group = '';
    for (const t of list) {
      if (t.group !== group) { group = t.group; ctx.el.append(head(group)); }
      const state = t.installed ? ic('check', 'ok') : t.state === 'running' ? ic('loading', 'modifier-spin') : t.state === 'failed' ? ic('error', 'bad') : ic('circle-outline');
      const r = el('div', 'row top', '<span class="ico">' + state + '</span><span class="nm wrap"><div class="act-t">' + esc(t.title) + '</div><div class="act-d">' +
        esc(t.installed ? 'Installed' : t.state === 'running' ? 'Installing…' : t.state === 'failed' ? 'Failed. Last output below.' : t.description) + '</div>' +
        (t.tail.length ? '<div class="logt">' + esc(t.tail.join('\n')) + '</div>' : '') + '</span>');
      r.style.paddingLeft = '12px';
      if (!t.installed && t.state !== 'running' && !t.manual) {
        const b = el('button', 'tbtn', t.state === 'failed' ? 'Retry' : 'Install');
        b.onclick = async () => { try { await api('/api/tools/install', { id: t.id }); } catch (e) { fail(e); } last = ''; ctx.draw(); };
        r.append(b);
      }
      ctx.el.append(r);
    }
    ctx.el.append(empty('Restart the bridge after installing so Neovim picks up new tools.'));
  };
} });

// ---- Commands list ----
registerView({ id: 'commands', title: 'Commands', icon: 'list-flat', kind: 'side', create(ctx) {
  ctx.el.innerHTML = '<div class="pad"><input class="search" id="cmd-q" placeholder="Search commands" autocomplete="off" autocapitalize="off" spellcheck="false"></div><div id="cmd-l"></div>';
  const draw = () => {
    const list = ctx.el.querySelector('#cmd-l');
    list.innerHTML = '';
    for (const a of filterActions(ACTIONS, ctx.el.querySelector('#cmd-q').value)) {
      list.append(row('<span class="ico">' + ic(a.icon || 'symbol-misc') + '</span><span class="nm wrap"><div class="act-t">' + esc(a.title) + '</div><div class="act-d">' + esc(a.description) + '</div></span>', () => runSpec(a)));
    }
  };
  ctx.el.querySelector('#cmd-q').oninput = draw;
  ctx.draw = draw;
} });

// ---- Problems ----
const PROBLEMS_LUA = `
local out = {}
for _, d in ipairs(vim.diagnostic.get(nil)) do
  out[#out + 1] = { vim.api.nvim_buf_get_name(d.bufnr), d.lnum + 1, d.col + 1, d.severity, (d.message or ''):gsub('\\n', ' ') }
end
table.sort(out, function(a, b) if a[4] ~= b[4] then return a[4] < b[4] end return a[2] < b[2] end)
return out
`;
registerView({ id: 'problems', title: 'Problems', icon: 'warning', kind: 'panel', create(ctx) {
  ctx.poll = 2000;
  ctx.draw = async () => {
    const ok = fresh(ctx);
    let list;
    try { list = await lua(PROBLEMS_LUA); } catch (e) { list = null; }
    if (!ok()) return;
    ctx.el.innerHTML = '';
    if (!list || !list.length) { ctx.el.append(empty('No problems have been detected in the workspace.<br>Problems appear here once a language server is running.')); return; }
    for (const d of list) {
      const [icon] = SEVERITY[d[3]] || SEVERITY[3];
      ctx.el.append(row(ic(icon, 'sev-' + icon) + '<span class="nm">' + esc(d[4]) + '<span class="dim">' + esc(baseName(d[0])) + ' [' + d[1] + ', ' + d[2] + ']</span></span>', () => lua(GOTO_LUA, [d[0], d[1], d[2]]).catch(fail)));
    }
  };
} });

// ---- Output ----
registerView({ id: 'output', title: 'Output', icon: 'output', kind: 'panel', create(ctx) {
  ctx.poll = 2000;
  let pick = null;
  ctx.draw = async () => {
    const ok = fresh(ctx);
    let r;
    try { r = await api('/api/output'); } catch (e) { if (ok()) { ctx.el.innerHTML = ''; ctx.el.append(empty(esc(e.message))); } return; }
    if (!ok()) return;
    const chans = r.channels;
    ctx.el.innerHTML = '';
    if (!chans.length) { ctx.el.append(empty('Nothing has been written to the output yet. Installing tools from the Extensions view shows its progress here.')); return; }
    if (!chans.find((c) => c.id === pick)) pick = chans[0].id;
    const sel = el('select', 'sel', chans.map((c) => '<option value="' + esc(c.id) + '"' + (c.id === pick ? ' selected' : '') + '>' + esc(c.title) + '</option>').join(''));
    sel.onchange = () => { pick = sel.value; ctx.draw(); };
    const pre = el('div', 'cons');
    pre.textContent = chans.find((c) => c.id === pick).lines.join('\n');
    const pad = el('div', 'pad');
    pad.append(sel);
    ctx.el.append(pad, pre);
  };
} });

// ---- Debug Console ----
registerView({ id: 'debug-console', title: 'Debug Console', icon: 'debug-console', kind: 'panel', create(ctx) {
  ctx.poll = 1000;
  ctx.draw = async () => {
    const ok = fresh(ctx);
    const s = await debugState();
    if (!ok()) return;
    ctx.el.innerHTML = '';
    if (!s || !s[5]) { ctx.el.append(empty('The debugger is not installed yet. Install it from the Extensions view.')); return; }
    if (!s[3].length) { ctx.el.append(empty('The debug console shows program output while you debug.')); return; }
    const pre = el('div', 'cons');
    pre.textContent = s[3].slice(-200).join('\n');
    ctx.el.append(pre);
  };
} });

// ---- Terminal (xterm.js in the browser, a real shell through the bridge) ----
registerView({ id: 'terminal', title: 'Terminal', icon: 'terminal', kind: 'panel', create(ctx) {
  // PREVIEW-START
  if (window.NVGUI_DEMO || location.protocol === 'file:') {
    ctx.draw = () => { ctx.el.innerHTML = ''; const pre = el('div', 'cons'); pre.textContent = '$ python3 main.py\n2 done, 1 open\n$ '; ctx.el.append(pre); };
    return;
  }
  // PREVIEW-END
  const sessions = [];
  let current = -1, counter = 0;
  const strip = el('span', 'tstrip');
  ctx.tools.append(strip, btn('add', 'New Terminal', () => addSession()), btn('trash', 'Kill Terminal', () => kill(current)));
  // Copy and paste like VS Code: select in the terminal itself (drag a mouse, or press and hold then drag a finger),
  // then use the menu or Ctrl+C. xterm draws its own text, so the finger position is turned into character cells here.
  const copyOut = async (t) => toast(!t ? 'Nothing to copy' : (await writeClip(t)) ? 'Copied' : 'Could not copy');
  const paste = async (s) => {
    let t = null;
    try { t = window.Native && window.Native.getClipboard ? String(window.Native.getClipboard() || '') : await navigator.clipboard.readText(); } catch (e) { t = null; }
    if (t === null) t = await dialog({ title: 'Paste', text: 'Paste your text here.', input: true, ok: 'Paste' });
    if (t) s.term.paste(t);
    s.term.focus();
  };
  function termMenu(s, x, y) {
    const picked = s.term.getSelection(); // kept now: a resize (keyboard hiding) clears the highlight
    popupMenu([
      { label: 'Copy', disabled: !picked, run: () => { copyOut(picked); s.term.clearSelection(); } },
      { label: 'Paste', run: () => paste(s) },
      { label: 'Select All', run: () => { s.term.selectAll(); setTimeout(() => termMenu(s, x, y), 0); } },
      { label: 'Clear', run: () => s.term.clear() },
    ], x, y);
  }
  function attachSelect(s) {
    const term = s.term;
    let timer = 0, start = null, anchor = null, touching = false;
    const cell = (x, y) => {
      const r = s.box.querySelector('.xterm-screen').getBoundingClientRect();
      const col = Math.max(0, Math.min(term.cols - 1, Math.floor((x - r.left) / (r.width / term.cols))));
      const row = Math.max(0, Math.min(term.rows - 1, Math.floor((y - r.top) / (r.height / term.rows))));
      return { col, row: term.buffer.active.viewportY + row };
    };
    const mark = (a, b) => {
      const i = a.row * term.cols + a.col, j = b.row * term.cols + b.col, from = Math.min(i, j);
      term.select(from % term.cols, Math.floor(from / term.cols), Math.abs(j - i) + 1);
    };
    const word = (c) => {
      const line = term.buffer.active.getLine(c.row), text = line ? line.translateToString(false) : '';
      let a = c.col, b = c.col;
      if (/\S/.test(text[c.col] || ' ')) { while (a > 0 && /\S/.test(text[a - 1])) a--; while (b < term.cols - 1 && /\S/.test(text[b + 1] || ' ')) b++; }
      return [{ row: c.row, col: a }, { row: c.row, col: b }];
    };
    const hold = () => {
      anchor = word(cell(start.x, start.y));
      mark(anchor[0], anchor[1]);
      try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* not supported */ }
    };
    // Capture phase, so that xterm does not also scroll or clear the selection while the finger is selecting.
    s.box.addEventListener('touchstart', (e) => {
      clearTimeout(timer);
      anchor = null;
      touching = true;
      if (e.touches.length !== 1) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      timer = setTimeout(hold, 450);
    }, { capture: true, passive: true });
    s.box.addEventListener('touchmove', (e) => {
      const x = e.touches[0].clientX, y = e.touches[0].clientY;
      if (!anchor) { if (start && Math.hypot(x - start.x, y - start.y) > 10) clearTimeout(timer); return; }
      e.preventDefault();
      e.stopPropagation();
      const r = s.box.getBoundingClientRect();
      if (y < r.top + 18) term.scrollLines(-1);
      if (y > r.bottom - 18) term.scrollLines(1);
      const c = cell(x, y), before = c.row < anchor[0].row || (c.row === anchor[0].row && c.col < anchor[0].col);
      mark(before ? anchor[1] : anchor[0], c);
    }, { capture: true, passive: false });
    const end = (e) => {
      clearTimeout(timer);
      touching = false;
      if (!anchor) return;
      anchor = null;
      if (e.cancelable) e.preventDefault(); // no mouse click afterwards: it would clear the selection
      e.stopPropagation();
      const t = e.changedTouches[0];
      termMenu(s, t.clientX, t.clientY + 12);
    };
    s.box.addEventListener('touchend', end, { capture: true, passive: false });
    s.box.addEventListener('touchcancel', () => { clearTimeout(timer); anchor = null; touching = false; }, { capture: true });
    // Right click. A finger held down also raises this event, and is handled above.
    s.box.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!touching) termMenu(s, e.clientX, e.clientY); }, true);
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
      // Ctrl+C copies when something is selected, otherwise it interrupts. Ctrl+V lets the normal paste happen.
      if (e.code === 'KeyC' && term.hasSelection()) { e.preventDefault(); copyOut(term.getSelection()); term.clearSelection(); return false; }
      if (e.code === 'KeyC' && e.shiftKey) { e.preventDefault(); return false; }
      return e.code !== 'KeyV';
    });
  }
  const termTheme = () => {
    const cs = getComputedStyle(document.documentElement);
    return { background: cs.getPropertyValue('--editor').trim() || '#1F1F1F', foreground: cs.getPropertyValue('--fg').trim() || '#CCCCCC', cursor: cs.getPropertyValue('--fg').trim() || '#CCCCCC', selectionBackground: 'rgba(90,140,255,0.45)' };
  };
  function opts() {
    return {
      fontSize: ctx.get('terminal.integrated.fontSize'),
      fontWeight: ctx.get('terminal.integrated.fontWeight'),
      fontWeightBold: 'bold',
      fontFamily: ctx.get('terminal.integrated.fontFamily') || ctx.get('editor.fontFamily'),
      cursorStyle: ctx.get('terminal.integrated.cursorStyle'),
      cursorBlink: !!ctx.get('terminal.integrated.cursorBlinking'),
      scrollback: ctx.get('terminal.integrated.scrollback'),
      theme: termTheme(),
    };
  }
  function renderStrip() {
    strip.innerHTML = '';
    sessions.forEach((s, i) => {
      const b = el('button', 'tchip' + (i === current ? ' on' : ''), ic('terminal') + ' ' + s.n);
      b.onclick = () => show(i);
      strip.append(b);
    });
  }
  function show(i) {
    current = i;
    sessions.forEach((s, j) => { s.box.style.display = j === i ? '' : 'none'; });
    renderStrip();
    fit();
    if (sessions[i]) sessions[i].term.focus();
  }
  function fit() {
    const s = sessions[current];
    if (!s) return;
    try { s.fit.fit(); } catch (e) { /* not visible yet */ }
    if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify({ t: 'r', c: s.term.cols, r: s.term.rows }));
  }
  function addSession() {
    if (typeof Terminal === 'undefined') { ctx.el.innerHTML = ''; ctx.el.append(empty('The terminal needs the bridge with its terminal packages. Run <b>npm install --omit=dev</b> in the bridge folder and restart it.')); return; }
    const box = el('div', 'tbox');
    ctx.el.append(box);
    const term = new Terminal(opts());
    const fitAddon = new FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    term.open(box);
    const s = { n: ++counter, box, term, fit: fitAddon, ws: null };
    attachSelect(s);
    sessions.push(s);
    show(sessions.length - 1);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    s.ws = new WebSocket(proto + '//' + location.host + '/term?token=' + encodeURIComponent(token) + '&cols=' + term.cols + '&rows=' + term.rows + '&shell=' + encodeURIComponent(ctx.get('terminal.integrated.defaultProfile.linux') || ''));
    s.ws.binaryType = 'arraybuffer';
    s.ws.onmessage = (e) => term.write(new Uint8Array(e.data));
    s.ws.onclose = () => term.write('\r\n[process ended]\r\n');
    term.onData((d) => { if (s.ws.readyState === 1) s.ws.send(JSON.stringify({ t: 'i', d })); });
  }
  function kill(i) {
    const s = sessions[i];
    if (!s) return;
    try { s.ws.close(); } catch (e) { /* closed */ }
    s.term.dispose();
    s.box.remove();
    sessions.splice(i, 1);
    if (sessions.length) show(Math.max(0, i - 1)); else { current = -1; renderStrip(); }
  }
  ctx.draw = () => { if (!sessions.length) addSession(); else fit(); };
  ctx.onResize = fit;
  ctx.onSettings = () => sessions.forEach((s) => { const o = opts(); for (const k of Object.keys(o)) s.term.options[k] = o[k]; fit(); });
  ctx.newSession = addSession;
  // Type a command into the current terminal (opens one if needed) and press Enter.
  // o.raw: run it as typed (no clear, no exit-code line), o.cwd: go to that folder first. An empty command only opens a terminal.
  ctx.runInTerminal = async (text, o) => {
    o = o || {};
    await new Promise((r) => setTimeout(r, 60)); // let the panel draw first, it opens the first session itself
    if (!sessions.length) addSession();
    const s = sessions[current];
    if (!s) return;
    for (let n = 0; n < 50 && s.ws.readyState !== 1; n++) await new Promise((r) => setTimeout(r, 100));
    if (s.ws.readyState !== 1) return;
    s.term.focus();
    if (!text) return;
    await new Promise((r) => setTimeout(r, 300));
    const q = (x) => "'" + String(x).replace(/'/g, "'\\''") + "'";
    const go = o.cwd ? 'cd ' + q(o.cwd) + ' && ' : '';
    const line = o.raw ? go + text : 'clear; ' + text + '; rc=$?; echo; echo "[finished, exit code $rc]"';
    s.ws.send(JSON.stringify({ t: 'i', d: line + '\r' }));
  };
  ctx.sessions = () => sessions.length;
  ctx.focus = () => { if (sessions[current]) sessions[current].term.focus(); };
} });

// ---- Copilot ----
// One view per extension: install, sign in, and use. The same pattern can host other extensions later.
const copyText = (t) => {
  try { if (window.Native && window.Native.copy) { window.Native.copy(t); return true; } } catch (e) { /* use the browser */ }
  try { navigator.clipboard.writeText(t); return true; } catch (e) { return false; }
};
const AI = (fn, ...a) => lua("return require('nvgui.ai')." + fn + '(...)', a);
// ---- Small, safe Markdown renderer for chat answers (code blocks, lists, headings, bold, italic, inline code, links).
const mdInline = (raw) => {
  const parts = String(raw).split(/(`[^`\n]+`)/);
  return parts.map((seg) => {
    if (seg.length > 1 && seg[0] === '`' && seg[seg.length - 1] === '`') return '<code>' + esc(seg.slice(1, -1)) + '</code>';
    let t = esc(seg);
    t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
    t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="#" data-u="$2">$1</a>');
    return t;
  }).join('').replace(/\n/g, '<br>');
};

const openUrl = (u) => { if (window.Native && window.Native.openUrl) window.Native.openUrl(u); else window.open(u, '_blank'); };

function renderMd(text, handlers) {
  const root = el('div', 'cp-body');
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  let para = [], list = null, i = 0;
  const flushPara = () => { if (para.length) { root.append(el('p', '', mdInline(para.join('\n')))); para = []; } };
  const flushList = () => { if (list) { root.append(list); list = null; } };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*$/);
    if (fence) {
      flushPara(); flushList();
      const code = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++;
      const src = code.join('\n');
      const box = el('div', 'cp-cb');
      const head = el('div', 'cp-cb-h');
      head.append(el('span', '', esc(fence[1] || 'code')));
      const cp = el('button', '', 'Copy');
      cp.onclick = () => handlers.copy(src);
      const ins = el('button', '', 'Insert');
      ins.title = 'Insert at the cursor in the open file';
      ins.onclick = () => handlers.insert(src);
      head.append(cp, ins);
      const pre = el('pre');
      const c = el('code'); c.textContent = src; pre.append(c);
      box.append(head, pre);
      root.append(box);
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const bq = line.match(/^>\s?(.*)$/);
    if (h) { flushPara(); flushList(); root.append(el('h' + h[1].length, '', mdInline(h[2]))); }
    else if (ul || ol) {
      flushPara();
      const tag = ul ? 'ul' : 'ol';
      if (!list || list.tagName.toLowerCase() !== tag) { flushList(); list = el(tag); }
      list.append(el('li', '', mdInline((ul || ol)[1])));
    }
    else if (bq) { flushPara(); flushList(); root.append(el('blockquote', '', mdInline(bq[1]))); }
    else if (!line.trim()) { flushPara(); flushList(); }
    else { flushList(); para.push(line); }
    i++;
  }
  flushPara(); flushList();
  root.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[data-u]'); if (a) { e.preventDefault(); openUrl(a.dataset.u); } });
  return root;
}

function installButton(tools, id, label, redraw) {
  const t = tools[id] || {};
  const wrap = el('div', 'cp-row');
  if (t.state === 'running') wrap.append(el('div', 'act-d', 'Installing ' + esc(label) + '…'));
  else {
    const b = el('button', 'tbtn', t.state === 'failed' ? 'Retry install' : 'Install ' + label);
    b.onclick = async () => { try { await api('/api/tools/install', { id }); } catch (e) { fail(e); } redraw(); };
    wrap.append(b);
  }
  if (t.tail && t.tail.length && t.state !== 'ok') wrap.append(el('div', 'logt', esc(t.tail.join('\n'))));
  return wrap;
}

// The GitHub account and inline suggestion controls. They live on the Settings page, under Copilot.
export function mountCopilotAccount(acct, leave) {
  let tools = {}, i = null, sigAcct = '', timer = 0;
  const installBtn = (id, label) => installButton(tools, id, label, redraw);
  const redraw = () => { sigAcct = ''; load(); };
  const draw = () => {
    const key = JSON.stringify([i, Object.values(tools).map((t) => [t.state, t.installed, (t.tail || []).length]), i && i.signin && i.signin.phase === 'starting' ? Date.now() >> 11 : 0]);
    if (key === sigAcct) return;
    sigAcct = key;
    acct.innerHTML = '';
    acct.append(head('Account'));
    if (!i) { acct.append(empty('Loading…')); return; }
    if (!i.installed) {
      acct.append(empty('Copilot is not installed yet. It adds inline suggestions while you type and needs a GitHub Copilot plan.'));
      acct.append(installBtn('ai-copilot', 'Copilot'));
      return;
    }
    const s = i.signin || { phase: 'idle' };
    const inst = i.installer || {};
    const signedIn = s.phase === 'done' || i.user;
    if (!signedIn && i.nvim_ok === false) {
      acct.append(empty('<span class="bad">Copilot needs Neovim 0.11 or newer. In Termux run: pkg upgrade neovim, then restart the editor backend.</span>'));
      return;
    }
    if (!signedIn && tools['ai-deps'] && !tools['ai-deps'].installed) {
      const names = 'Node.js 22 or newer with npm';
      acct.append(empty('Copilot needs <b>' + esc(names) + '</b>. The app can install it for you (Termux downloads it, a few minutes).'));
      acct.append(installBtn('ai-deps', 'needed tools'));
      return;
    }
    if (!signedIn && !i.consent) {
      acct.append(empty('Copilot must download its helper program (about 30 MB, from <b>npmjs.org</b>) before it can run. Allow the download?'));
      const r = el('div', 'cp-row');
      const b = el('button', 'tbtn', 'Allow and download');
      b.onclick = async () => { try { const x = await AI('allow_download'); if (x && x.error) toast(x.error); } catch (e) { fail(e); } redraw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (!signedIn && !i.running && inst.state === 'failed') {
      acct.append(empty('<span class="bad">The download failed: ' + esc(inst.error || i.error || 'unknown error') + '</span>'));
      const r = el('div', 'cp-row');
      const b = el('button', 'tbtn', 'Try download again');
      b.onclick = async () => { await AI('retry_download'); redraw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (!signedIn && !i.running && inst.state && inst.state !== 'ready' && inst.state !== 'idle') {
      if (i.error) acct.append(empty('<span class="bad">' + esc(i.error) + '</span>'));
      acct.append(empty(ic('loading', 'modifier-spin') + ' Preparing the Copilot helper (' + esc(inst.state) + ')… This can take a few minutes on mobile data. Do not press Start over unless it has been stuck for more than five minutes.'));
      const r = el('div', 'cp-row');
      const b = el('button', 'tbtn', 'Start over');
      b.onclick = async () => { await AI('retry_download'); redraw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (i.error) acct.append(empty('<span class="bad">' + esc(i.error) + '</span>'));
    if (s.phase === 'done' || i.user) {
      const who = el('div', 'cp-who', '<span class="dot"></span><span>Signed in' + (i.user ? ' as <b>' + esc(i.user) + '</b>' : '') + '</span>');
      const o = el('button', 'lnk', 'Sign out');
      o.onclick = async () => { await AI('signout'); redraw(); };
      who.append(o);
      const on = i.enabled !== false;
      const sw = el('div', 'cp-sw' + (on ? ' on' : ''), '<span>Inline suggestions</span><span class="sw"></span>');
      sw.title = on ? 'Turn inline suggestions off' : 'Turn inline suggestions on';
      sw.onclick = async () => { try { await AI('toggle', !on); } catch (e) { fail(e); } toast(on ? 'Inline suggestions off' : 'Inline suggestions on'); redraw(); };
      acct.append(who, sw);
    } else if (s.phase === 'waiting') {
      acct.append(empty('1. Copy the code. 2. Open GitHub and paste it. 3. Approve. This page updates by itself.'));
      const code = el('div', 'cp-code', esc(s.code));
      code.onclick = () => toast(copyText(s.code) ? 'Code copied' : 'Select the code to copy it');
      acct.append(code);
      const r = el('div', 'cp-row');
      const c = el('button', 'tbtn', 'Copy code');
      c.onclick = () => toast(copyText(s.code) ? 'Code copied' : 'Select the code to copy it');
      const g = el('button', 'tbtn', 'Open GitHub');
      g.onclick = () => { copyText(s.code); if (window.Native && window.Native.openUrl) window.Native.openUrl(s.url); else window.open(s.url, '_blank'); };
      const x = el('button', 'tbtn', 'Cancel');
      x.onclick = async () => { await AI('signin_cancel'); redraw(); };
      r.append(c, g, x);
      acct.append(r);
      acct.append(empty(esc(s.url)));
    } else {
      if (s.phase === 'error') acct.append(empty('<span class="bad" style="white-space:pre-wrap;word-break:break-word">' + esc(s.error || 'Sign-in failed') + '</span>'));
      const r = el('div', 'cp-row');
      if (s.phase === 'error') {
        const cp = el('button', 'tbtn', 'Copy error');
        cp.onclick = async () => toast((await writeClip(s.error || 'Sign-in failed')) ? 'Copied' : 'Could not copy');
        r.append(cp);
      }
      if (s.phase === 'starting') {
        const secs = Math.max(0, Math.round(Date.now() / 1000 - (s.at || Date.now() / 1000)));
        acct.append(empty(ic('loading', 'modifier-spin') + ' Contacting GitHub… ' + secs + ' s' + (secs > 15 ? '. This is taking long. The terminal sign-in below shows the same code and any error.' : '')));
        const x = el('button', 'tbtn', 'Cancel');
        x.onclick = async () => { await AI('signin_cancel'); redraw(); };
        r.append(x);
      } else {
        acct.append(empty('Not signed in. GitHub signs Copilot in with a code, there is no username and password step. Press the button, copy the code, and approve it on github.com.'));
        const b = el('button', 'tbtn', 'Sign in with GitHub');
        b.onclick = async () => { toast('Contacting GitHub…'); try { await AI('signin'); } catch (e) { fail(e); } redraw(); };
        r.append(b);
      }
      const t = el('button', 'tbtn', 'Sign in using the terminal');
      t.onclick = async () => {
        try {
          const cmd = await AI('cli_command');
          leave();
          if (execHooks.js.runInPanel) await execHooks.js.runInPanel(cmd); else toast('The terminal is not available');
        } catch (e) { fail(e); }
      };
      r.append(t);
      acct.append(r);
    }
  };

  async function load() {
    try {
      const r = await api('/api/tools');
      tools = {}; for (const t of r.tools) tools[t.id] = t;
      i = await AI('info');
    } catch (e) { acct.innerHTML = ''; acct.append(empty(esc(e.message))); return; }
    draw();
  }
  draw();
  load().then(() => { if (i && i.installed && !i.user) AI('refresh'); });
  timer = setInterval(() => { if (!acct.isConnected) clearInterval(timer); else load(); }, 1500);
}

registerView({ id: 'copilot', title: 'Copilot', icon: 'copilot', kind: 'side', create(ctx) {
  ctx.poll = 1500;
  const SEND_ICON = '<svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  ctx.el.innerHTML = '<div class="cp"><div class="cp-acct"></div><div class="cp-chat"><div class="sec"><span>Chat</span><span class="cp-ctitle"></span><button class="cp-hist" title="Saved chats" aria-label="Chat history"><i class="codicon codicon-history"></i></button><button class="cp-clear" title="Start a new chat" aria-label="New chat"><i class="codicon codicon-add"></i></button></div>' +
    '<div class="cp-msgs"></div><div class="cp-auth"></div><div class="cp-inbox"><textarea class="cp-q" rows="1" placeholder="Ask Copilot" autocapitalize="sentences"></textarea>' +
    '<div class="cp-inbar"><button class="cp-ctx" title="Send the open file along with your question">+ Current file</button><button class="cp-ctx cp-model" title="Choose the model that answers">Model \u25be</button><button class="cp-send" title="Send">' + SEND_ICON + '</button></div></div></div></div>';
  const $q = (s) => ctx.el.querySelector(s);
  const acct = $q('.cp-acct'), msgs = $q('.cp-msgs'), auth = $q('.cp-auth'), q = $q('.cp-q'), send = $q('.cp-send'), ctxBtn = $q('.cp-ctx:not(.cp-model)'), modelBtn = $q('.cp-model');
  let useFile = false;
  let tools = {}, info = null, sigAcct = '', sigMsgs = '', busy = false;

  const installBtn = (id, label) => installButton(tools, id, label, () => ctx.draw());

  // The panel only points to Settings until Copilot is ready.
  const drawAcct = () => {
    const i = info;
    const ready = i && i.installed && (i.user || (i.signin && i.signin.phase === 'done'));
    const key = String(!!ready) + !!i;
    if (key === sigAcct) return;
    sigAcct = key;
    acct.innerHTML = '';
    if (ready || !i) return;
    acct.append(empty(i.installed ? 'Sign in to use Copilot.' : 'Copilot is not installed yet.'));
    const r = el('div', 'cp-row'), b = el('button', 'tbtn', 'Open Copilot settings');
    b.onclick = () => { if (execHooks.js.copilotSettings) execHooks.js.copilotSettings(); };
    r.append(b);
    acct.append(r);
  };

  const copy = async (t) => toast((await writeClip(t)) ? 'Copied' : 'Could not copy');
  const insert = async (t) => { try { await call('nvim_put', [String(t).split('\n'), 'l', true, true]); toast('Inserted'); } catch (e) { fail(e); } };
  const MD = { copy, insert };
  const CHIPS = ['Explain this code', 'Find the bug in this code', 'Write a unit test', 'Make this code shorter'];
  const autoGrow = () => { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, Math.round(window.innerHeight * 0.3)) + 'px'; };

  let streamBody = null, fast = null;
  const startFast = () => {
    if (fast) return;
    fast = setInterval(async () => {
      if (!ctx.el.isConnected) { clearInterval(fast); fast = null; return; }
      try { info = await AI('info'); drawChat(); } catch (e) { /* try again on the next tick */ }
    }, 350);
  };
  const stopFast = () => { if (fast) { clearInterval(fast); fast = null; } };
  const near = () => msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 90;
  const label = (c) => {
    const secs = Math.max(0, Math.round(Date.now() / 1000 - (c.asked_at || Date.now() / 1000)));
    const t = c.stream ? 'Writing' : secs < 4 ? 'Thinking' : secs < 15 ? 'Working on it' : 'Still working, long answers take a little longer';
    return { secs, t };
  };
  const copilotHead = () => el('div', 'cp-head', '<span class="cp-av">' + ic('copilot') + '</span><span>GitHub Copilot</span>');

  const drawChat = () => {
    const i = info;
    const chatBox = $q('.cp-chat');
    chatBox.style.display = i && i.installed ? '' : 'none';
    if (!i || !i.installed) return;
    const c = i.chat || { messages: [], phase: 'idle' };
    modelBtn.textContent = (i.chat_model || 'Model') + ' \u25be';
    $q('.cp-ctitle').textContent = c.title || '';
    const thinking = c.phase === 'thinking';
    if (thinking) startFast(); else stopFast();
    if (thinking) {
      const l = label(c);
      const lt = msgs.querySelector('.cp-tlabel'); if (lt) lt.textContent = l.t;
      const le = msgs.querySelector('.cp-elapsed'); if (le) le.textContent = l.secs + ' s';
    }
    const key = JSON.stringify([{ ...c, stream: c.stream ? 1 : 0 }, i.chat_installed]);
    if (key === sigMsgs) {
      // Same layout: only the text that is being written changed.
      if (thinking && c.stream && streamBody) {
        const stick = near();
        const nb = renderMd(c.stream, MD);
        nb.append(el('span', 'cp-cur'));
        streamBody.replaceWith(nb); streamBody = nb;
        if (stick) msgs.scrollTop = msgs.scrollHeight;
      }
      return;
    }
    sigMsgs = key;
    streamBody = null;
    msgs.innerHTML = '';
    const list = c.messages || [];
    if (!i.chat_installed) {
      msgs.append(empty('Chat is not installed yet.'));
      msgs.append(installBtn('ai-chat', 'Copilot Chat'));
    } else if (!list.length && !thinking) {
      const e = el('div', 'cp-empty', '<div class="big">' + ic('copilot') + '</div><h3>Ask Copilot</h3><div>Ask about code, errors or ideas. Turn on <b>+ Current file</b> to include the open file.</div>');
      const chips = el('div', 'cp-chips');
      for (const t of CHIPS) { const b = el('button', 'cp-chip', esc(t)); b.onclick = () => { q.value = t; q.focus(); autoGrow(); }; chips.append(b); }
      e.append(chips);
      msgs.append(e);
    }
    for (const m of list) {
      const turn = el('div', 'cp-turn ' + m.role);
      if (m.role === 'user') {
        if (m.file) turn.append(el('div', 'cp-file', esc(m.file)));
        const b = el('div', 'cp-body'); b.textContent = m.text; turn.append(b);
      } else {
        turn.append(copilotHead());
        turn.append(renderMd(m.text, MD));
        const acts = el('div', 'cp-acts');
        const cb = el('button', '', 'Copy'); cb.onclick = () => copy(m.text);
        acts.append(cb); turn.append(acts);
      }
      msgs.append(turn);
    }
    if (thinking) {
      const l = label(c);
      const turn = el('div', 'cp-turn assistant');
      turn.append(copilotHead());
      if (c.stream) {
        streamBody = renderMd(c.stream, MD);
        streamBody.append(el('span', 'cp-cur'));
        turn.append(streamBody);
      } else {
        turn.append(el('div', 'cp-skel', '<i></i><i></i><i></i>'));
      }
      const row = el('div', 'cp-think', '<span class="cp-dots"><i></i><i></i><i></i></span><span class="cp-tlabel">' + esc(l.t) + '</span><span class="cp-elapsed">' + l.secs + ' s</span>');
      const stop = el('button', 'cp-stopb', 'Stop');
      stop.onclick = async () => { try { await AI('chat_stop'); } catch (e) { fail(e); } sigMsgs = ''; info = await AI('info'); drawChat(); };
      row.append(stop);
      turn.append(row);
      msgs.append(turn);
    }
    if (c.phase === 'error') {
      const e = el('div', 'cp-err'); e.textContent = c.error || 'Chat failed';
      const cb = el('button', 'tbtn', 'Copy error'); cb.style.marginTop = '6px'; cb.style.display = 'block'; cb.onclick = () => copy(c.error || 'Chat failed');
      e.append(cb); msgs.append(e);
    }
    auth.innerHTML = '';
    if (c.auth && c.auth.code) {
      auth.append(empty('Chat needs its own GitHub sign-in. Copy the code and approve it on GitHub.'));
      const code = el('div', 'cp-code', esc(c.auth.code));
      code.onclick = () => toast(copyText(c.auth.code) ? 'Code copied' : 'Select the code');
      const g = el('button', 'tbtn', 'Open GitHub');
      g.onclick = () => { copyText(c.auth.code); openUrl(c.auth.url); };
      auth.append(code, g);
    }
    msgs.scrollTop = msgs.scrollHeight;
  };

  q.oninput = autoGrow;
  modelBtn.onclick = () => {
    const list = (info && info.chat_models) || [];
    if (!list.length) { toast('Loading the model list… try again in a moment'); AI('chat_set_model', info && info.chat_model || ''); return; }
    const cur = info.chat_model;
    const items = list.map((m) => ({ label: m.name || m.id, hint: m.mult && m.mult !== 1 ? m.mult + 'x' : '', checked: m.id === cur, run: async () => { await AI('chat_set_model', m.id); sigMsgs = ''; ctx.draw(); } }));
    const r = modelBtn.getBoundingClientRect();
    popupMenu(items, r.left, Math.max(4, r.top - Math.min(items.length * 34 + 8, window.innerHeight * 0.6)));
  };
  ctxBtn.onclick = () => { useFile = !useFile; ctxBtn.classList.toggle('on', useFile); ctxBtn.textContent = useFile ? '\u2713 Current file' : '+ Current file'; };

  const doSend = async () => {
    const t = q.value.trim();
    if (!t || busy) return;
    busy = true;
    const hist = ((info && info.chat && info.chat.messages) || []).slice(-6).map((m) => (m.role === 'user' ? 'User: ' : 'Assistant: ') + m.text).join('\n');
    let context = '', name = '';
    if (useFile) {
      try {
        const r = await lua("local b = vim.api.nvim_get_current_buf(); return { vim.api.nvim_buf_get_name(b), table.concat(vim.api.nvim_buf_get_lines(b, 0, -1, false), '\\n') }");
        if (r && r[1]) { name = baseName(r[0] || '') || 'untitled'; context = 'The user has this file open (' + name + '):\n```\n' + String(r[1]).slice(0, 20000) + '\n```'; }
      } catch (e) { /* send without the file */ }
    }
    q.value = ''; autoGrow();
    try { await AI('chat_ask', t, hist, context, name); } catch (e) { fail(e); }
    busy = false; sigMsgs = ''; ctx.draw();
  };
  send.onclick = doSend;
  q.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSend(); } };
  $q('.cp-clear').onclick = async () => { await AI('chat_new'); sigMsgs = ''; ctx.draw(); };
  const ago = (t) => {
    const d = Math.max(0, Date.now() / 1000 - t);
    if (d < 90) return 'now';
    if (d < 5400) return Math.round(d / 60) + ' min';
    if (d < 129600) return Math.round(d / 3600) + ' h';
    return Math.round(d / 86400) + ' d';
  };
  $q('.cp-hist').onclick = async (ev) => {
    const r = ev.currentTarget.getBoundingClientRect(); // read before any await: the browser clears currentTarget
    let list = [];
    try { list = (await AI('chats_list')) || []; } catch (e) { fail(e); return; }
    const cur = info && info.chat && info.chat.id;
    const hasCur = !!(info && info.chat && (info.chat.messages || []).length);
    const refresh = () => { sigMsgs = ''; ctx.draw(); };
    const items = list.map((h) => ({ label: h.title, hint: ago(h.updated), checked: h.id === cur, run: async () => { await AI('chat_open', h.id); refresh(); } }));
    if (!items.length) items.push({ label: 'No saved chats yet', disabled: true });
    items.push('-');
    items.push({ label: 'Rename this chat\u2026', disabled: !hasCur, run: async () => {
      const t = await dialog({ title: 'Rename chat', input: true, ok: 'Rename', value: (info.chat.title || '') });
      if (t) { await AI('chat_rename', cur, t); refresh(); }
    } });
    items.push({ label: 'Delete this chat', disabled: !hasCur, run: async () => {
      const ok = await dialog({ title: 'Delete this chat?', text: 'The messages in this chat will be removed.', ok: 'Delete' });
      if (ok) { await AI('chat_delete', cur); refresh(); }
    } });
    items.push({ label: 'Delete all chats\u2026', disabled: !list.length, run: async () => {
      const ok = await dialog({ title: 'Delete all chats?', text: 'Every saved chat will be removed. This cannot be undone.', ok: 'Delete all' });
      if (ok) { await AI('chat_delete_all'); refresh(); }
    } });
    popupMenu(items, r.left - 160, r.bottom + 2);
  };

  ctx.draw = async () => {
    const ok = fresh(ctx);
    try {
      const r = await api('/api/tools');
      tools = {}; for (const t of r.tools) tools[t.id] = t;
      info = await AI('info');
      if (info && info.installed && !info.user && !(info.signin && info.signin.phase !== 'idle') && !ctx.checked) { ctx.checked = true; AI('refresh'); }
    } catch (e) { if (ok()) { acct.innerHTML = ''; acct.append(empty(esc(e.message))); } return; }
    if (!ok()) return;
    drawAcct(); drawChat();
  };
} });
