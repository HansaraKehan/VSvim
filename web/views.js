// The views that can be shown in a side bar or panel. Each one fills ctx.el and sets ctx.draw (and ctx.poll in ms).
import { call, cmd, lua, api, token } from './rpc.js';
import { $, esc, ic, btn, el, toast, fail, dialog, writeClip } from './util.js';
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
  // Copying: the terminal cannot be selected with a long press, so there are three buttons.
  // Select = drag a finger over the text, Copy = copy the selection, Copy all = everything in the terminal.
  let selecting = false;
  const chip = (label, title, fn) => { const b = el('button', 'tchip', label); b.title = title; b.onclick = fn; return b; };
  const selBtn = chip('Select', 'Turn on text selection: drag a finger over the text', () => {
    selecting = !selecting;
    selBtn.classList.toggle('on', selecting);
    toast(selecting ? 'Drag over the text to select it, then press Copy' : 'Selection off, the terminal scrolls again');
  });
  const copyBtn = chip('Copy', 'Copy the selected text', async () => {
    const s = sessions[current];
    const t = s ? s.term.getSelection() : '';
    if (!t) { toast('Nothing selected. Press Select, drag over the text, then press Copy.'); return; }
    toast((await writeClip(t)) ? 'Copied' : 'Could not copy');
  });
  const allBtn = chip('Copy all', 'Copy everything in this terminal', async () => {
    const s = sessions[current];
    if (!s) return;
    const buf = s.term.buffer.active;
    const lines = [];
    for (let i = 0; i < buf.length; i++) { const l = buf.getLine(i); lines.push(l ? l.translateToString(true) : ''); }
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    toast((await writeClip(lines.join('\n'))) ? 'Copied ' + lines.length + ' lines' : 'Could not copy');
  });
  ctx.tools.append(selBtn, copyBtn, allBtn);
  // Finger selection: while Select is on, a drag selects the cells between where it started and where it is now.
  function attachSelect(s) {
    let from = null;
    const cell = (t) => {
      const scr = s.box.querySelector('.xterm-screen');
      if (!scr) return null;
      const r = scr.getBoundingClientRect();
      const col = Math.min(s.term.cols - 1, Math.max(0, Math.floor((t.clientX - r.left) / (r.width / s.term.cols))));
      const row = Math.min(s.term.rows - 1, Math.max(0, Math.floor((t.clientY - r.top) / (r.height / s.term.rows))));
      return { col, row: row + s.term.buffer.active.viewportY };
    };
    const upd = (e) => {
      if (!selecting || !from) return;
      const to = cell(e.touches[0]);
      if (!to) return;
      const cols = s.term.cols;
      const p0 = from.row * cols + from.col, p1 = to.row * cols + to.col;
      const lo = Math.min(p0, p1), hi = Math.max(p0, p1);
      s.term.select(lo % cols, Math.floor(lo / cols), hi - lo + 1);
      e.preventDefault();
    };
    s.box.addEventListener('touchstart', (e) => { if (!selecting) return; from = cell(e.touches[0]); s.term.clearSelection(); e.preventDefault(); }, { capture: true, passive: false });
    s.box.addEventListener('touchmove', upd, { capture: true, passive: false });
    s.box.addEventListener('touchend', () => { from = null; }, { capture: true });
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
registerView({ id: 'copilot', title: 'Copilot', icon: 'copilot', kind: 'side', create(ctx) {
  ctx.poll = 1500;
  ctx.el.innerHTML = '<div class="cp"><div class="cp-acct"></div><div class="cp-chat"><div class="sec"><span>Chat</span><button class="tbtn cp-clear">Clear</button></div>' +
    '<div class="cp-msgs"></div><div class="cp-auth"></div><div class="cp-in"><textarea class="search cp-q" rows="2" placeholder="Ask Copilot" autocapitalize="sentences"></textarea>' +
    '<button class="tbtn cp-send">Send</button></div></div></div>';
  const $q = (s) => ctx.el.querySelector(s);
  const acct = $q('.cp-acct'), msgs = $q('.cp-msgs'), auth = $q('.cp-auth'), q = $q('.cp-q'), send = $q('.cp-send');
  let tools = {}, info = null, sigAcct = '', sigMsgs = '', busy = false;

  const installBtn = (id, label) => {
    const t = tools[id] || {};
    const wrap = el('div', 'cp-row');
    if (t.state === 'running') wrap.append(el('div', 'act-d', 'Installing ' + esc(label) + '…'));
    else {
      const b = el('button', 'tbtn', t.state === 'failed' ? 'Retry install' : 'Install ' + label);
      b.onclick = async () => { try { await api('/api/tools/install', { id }); } catch (e) { fail(e); } sigAcct = ''; ctx.draw(); };
      wrap.append(b);
    }
    if (t.tail && t.tail.length && t.state !== 'ok') wrap.append(el('div', 'logt', esc(t.tail.join('\n'))));
    return wrap;
  };

  const drawAcct = () => {
    const i = info;
    const key = JSON.stringify([i, Object.values(tools).map((t) => [t.state, t.installed, (t.tail || []).length])]);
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
      b.onclick = async () => { try { const x = await AI('allow_download'); if (x && x.error) toast(x.error); } catch (e) { fail(e); } sigAcct = ''; ctx.draw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (!signedIn && !i.running && inst.state === 'failed') {
      acct.append(empty('<span class="bad">The download failed: ' + esc(inst.error || i.error || 'unknown error') + '</span>'));
      const r = el('div', 'cp-row');
      const b = el('button', 'tbtn', 'Try download again');
      b.onclick = async () => { await AI('retry_download'); sigAcct = ''; ctx.draw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (!signedIn && !i.running && inst.state && inst.state !== 'ready' && inst.state !== 'idle') {
      if (i.error) acct.append(empty('<span class="bad">' + esc(i.error) + '</span>'));
      acct.append(empty(ic('loading', 'modifier-spin') + ' Preparing the Copilot helper (' + esc(inst.state) + ')… This can take a few minutes on mobile data. Do not press Start over unless it has been stuck for more than five minutes.'));
      const r = el('div', 'cp-row');
      const b = el('button', 'tbtn', 'Start over');
      b.onclick = async () => { await AI('retry_download'); sigAcct = ''; ctx.draw(); };
      r.append(b);
      acct.append(r);
      return;
    }
    if (i.error) acct.append(empty('<span class="bad">' + esc(i.error) + '</span>'));
    if (s.phase === 'done' || i.user) {
      acct.append(el('div', 'row top', '<span class="ico">' + ic('check', 'ok') + '</span><span class="nm wrap"><div class="act-t">Signed in' + (i.user ? ' as ' + esc(i.user) : '') + '</div><div class="act-d">Suggestions appear as you type. Accept with Alt+L.</div></span>'));
      const r = el('div', 'cp-row');
      const t = el('button', 'tbtn', i.enabled === false ? 'Turn suggestions on' : 'Turn suggestions off');
      t.onclick = async () => { await AI('toggle', i.enabled === false); sigAcct = ''; ctx.draw(); };
      const o = el('button', 'tbtn', 'Sign out');
      o.onclick = async () => { await AI('signout'); sigAcct = ''; ctx.draw(); };
      r.append(t, o);
      acct.append(r);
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
      x.onclick = async () => { await AI('signin_cancel'); sigAcct = ''; ctx.draw(); };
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
        x.onclick = async () => { await AI('signin_cancel'); sigAcct = ''; ctx.draw(); };
        r.append(x);
      } else {
        acct.append(empty('Not signed in. GitHub signs Copilot in with a code, there is no username and password step. Press the button, copy the code, and approve it on github.com.'));
        const b = el('button', 'tbtn', 'Sign in with GitHub');
        b.onclick = async () => { toast('Contacting GitHub…'); try { await AI('signin'); } catch (e) { fail(e); } sigAcct = ''; ctx.draw(); };
        r.append(b);
      }
      const t = el('button', 'tbtn', 'Sign in using the terminal');
      t.onclick = async () => {
        try {
          const cmd = await AI('cli_command');
          if (execHooks.js.runInPanel) await execHooks.js.runInPanel(cmd); else toast('The terminal is not available');
        } catch (e) { fail(e); }
      };
      r.append(t);
      acct.append(r);
    }
  };

  const drawChat = () => {
    const i = info;
    const chatBox = $q('.cp-chat');
    chatBox.style.display = i && i.installed ? '' : 'none';
    if (!i || !i.installed) return;
    const c = i.chat || { messages: [], phase: 'idle' };
    const key = JSON.stringify([c, i.chat_installed]);
    if (key === sigMsgs) return;
    sigMsgs = key;
    msgs.innerHTML = '';
    if (!i.chat_installed) {
      msgs.append(empty('Chat is not installed yet.'));
      msgs.append(installBtn('ai-chat', 'Copilot Chat'));
    } else if (!(c.messages || []).length) msgs.append(empty('Ask about your code. The open file is not sent unless you paste it.'));
    for (const m of c.messages || []) {
      const d = el('div', 'cp-m ' + m.role, '');
      d.textContent = m.text;
      if (m.role === 'assistant') {
        const cp = el('button', 'tbtn cp-mc', 'Copy');
        cp.onclick = () => toast(copyText(m.text) ? 'Copied' : 'Could not copy');
        d.append(cp);
      }
      msgs.append(d);
    }
    if (c.phase === 'thinking') msgs.append(empty(ic('loading', 'modifier-spin') + ' Copilot is thinking…'));
    if (c.phase === 'error') msgs.append(empty('<span class="bad">' + esc(c.error || 'Chat failed') + '</span>'));
    auth.innerHTML = '';
    if (c.auth && c.auth.code) {
      auth.append(empty('Chat needs its own GitHub sign-in. Copy the code and approve it on GitHub.'));
      const code = el('div', 'cp-code', esc(c.auth.code));
      code.onclick = () => toast(copyText(c.auth.code) ? 'Code copied' : 'Select the code');
      const g = el('button', 'tbtn', 'Open GitHub');
      g.onclick = () => { copyText(c.auth.code); if (window.Native && window.Native.openUrl) window.Native.openUrl(c.auth.url); else window.open(c.auth.url, '_blank'); };
      auth.append(code, g);
    }
    msgs.scrollTop = msgs.scrollHeight;
  };

  const doSend = async () => {
    const t = q.value.trim();
    if (!t || busy) return;
    busy = true;
    const hist = ((info && info.chat && info.chat.messages) || []).slice(-6).map((m) => (m.role === 'user' ? 'User: ' : 'Assistant: ') + m.text).join('\n');
    q.value = '';
    try { await AI('chat_ask', t, hist); } catch (e) { fail(e); }
    busy = false; sigMsgs = ''; ctx.draw();
  };
  send.onclick = doSend;
  q.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSend(); } };
  $q('.cp-clear').onclick = async () => { await AI('chat_clear'); sigMsgs = ''; ctx.draw(); };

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
