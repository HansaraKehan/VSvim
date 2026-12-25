// The interface around the editor: settings, shortcuts, menus, command palette, tabs, status bar and the workbench.
import { on, isOpen, call, cmd, lua, api } from './rpc.js';
import { configureGrid, setKeyInterceptor, focusEditor, hooks, gridMetrics } from './app.js';
import { createSettings, parseJsonc, DEFS } from './settings.js';
import { createKeymap, chordFromEvent, normalizeKey, label as keyLabel } from './keys.js';
import { COMMANDS } from './commands-data.js';
import { MENUS } from './menus.js';
import { ACTIONS } from './actions.js';
import { createHandlers, runInPanel } from './handlers.js';
import { createWorkbench } from './workbench.js';
import { VIEWS, refreshGit, mountCopilotAccount } from './views.js';
import { PANELS } from './panels.js';
import { preview, syncPreviews } from './editorpreview.js';
import { renderSplitters } from './splitters.js';
import { syncWelcome } from './welcome.js';
import { THEMES, applyTheme, syntaxColors, previewColors, SYNTAX_LABELS } from './themes.js';
import { nvimOptions, gridOptions, menuBarMode, sideDocks, nvimTheme } from './apply.js';
import { tabsFrom, baseName, fuzzy, prettyKey, languageName, crumbs } from './logic.js';
import { $, esc, ic, btn, el, toast, fail, dialog, popupMenu, closePopup } from './util.js';
import { S, bus } from './state.js';
import { runSpec, execHooks, GOTO_LUA } from './exec.js';
import { createOverview } from './overview.js';
import { attachTabDrag, tabDragJustEnded, splitTab } from './tabdrag.js';

const VERSION = '0.5.15';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
};
window.addEventListener('error', (e) => toast('Error: ' + (e.message || e)));
window.addEventListener('unhandledrejection', (e) => toast('Error: ' + ((e.reason && e.reason.message) || e.reason)));

// ---- settings and keybindings (stored by the bridge as settings.json and keybindings.json) ----
const settings = createSettings();
const get = settings.get;
const lastText = {};
const keymap = createKeymap();
let userKeys = [];

async function loadConfig(name) {
  try { return (await api('/api/config?name=' + name)).text; } catch (e) { return null; }
}
async function saveConfig(name, text) {
  lastText[name] = text;
  try { await api('/api/config', { name, text }); } catch (e) { fail(e); }
}
settings.attach((text) => saveConfig('settings', text));
const rebuildKeys = () => keymap.rebuild(userKeys, get('nvgui.editorMode') === 'vim');
function readKeys(text) {
  try { const v = parseJsonc(text || '[]'); userKeys = Array.isArray(v) ? v : []; } catch (e) { userKeys = []; fail(new Error('keybindings.json: ' + e.message)); }
  rebuildKeys();
}

// ---- commands ----
const registry = new Map();
let handlers = null;
function runCommand(id, arg) {
  const c = registry.get(id);
  if (!c) { toast('Unknown command: ' + id); return Promise.resolve(); }
  return Promise.resolve().then(() => c.run(arg)).catch(fail);
}

// ---- workbench ----
function loadLayout() { try { return JSON.parse(store.get('nvgui.layout') || 'null'); } catch (e) { return null; } }
const wb = createWorkbench({
  get,
  run: (id) => runCommand(id),
  setSetting: (k, v) => settings.set(k, v),
  gear: (e) => gearMenu(e),
  badge: (v) => (v === 'scm' ? S.scm.count : 0),
  initial: loadLayout(),
  onLayout: (L) => store.set('nvgui.layout', JSON.stringify(L)),
});

handlers = createHandlers({
  wb, settings, version: VERSION,
  openPalette: (p) => openPalette(p),
  openSettings: () => openSettings(),
  openJson: (k) => openJson(k),
  openKeybindings: () => openKeybindings(),
  restartEditor: async () => { try { await api('/api/restart', {}); toast('Restarting the editor...'); } catch (e) { fail(e); } },
});
handlers.preview = (mode) => preview(mode);
handlers.splitTab = (zone) => splitTab(zone, toast).then(pollStatus).catch(fail);
handlers.copilotSettings = () => openCopilotSettings();
handlers.chatHistory = () => openChatHistory();
execHooks.js = handlers;
for (const c of COMMANDS) {
  const run = c.js ? () => { const h = handlers[c.js]; if (!h) return toast('Not available yet'); return h(c.arg); } : () => runSpec(c);
  registry.set(c.id, { id: c.id, cat: c.cat, title: c.title, run });
}
for (const a of ACTIONS) registry.set('nvgui.' + a.id, { id: 'nvgui.' + a.id, cat: 'Nvim GUI', title: a.title, run: () => runSpec(a) });

// ---- keyboard shortcuts ----
function fire(chord, ev) {
  const r = keymap.press(chord);
  if (!r) return false;
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  if (r.waiting) { toast('(' + keyLabel(chord) + ') was pressed. Waiting for second key of chord...'); return true; }
  runCommand(r.command);
  return true;
}
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const chord = chordFromEvent(e);
  if (!chord) return;
  const t = e.target;
  const inTerm = t && t.classList && t.classList.contains('xterm-helper-textarea');
  const inField = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') && t.id !== 'ta' && !inTerm;
  const r = keymap.press(chord);
  if (!r) return;
  const cmdId = r.command || '';
  // Typing fields and the terminal keep their own shortcuts; only workbench commands pass through.
  if ((inField || inTerm) && !r.waiting) {
    const keep = ['workbench.action.closeActiveEditor', 'workbench.action.files.newUntitledFile', 'workbench.action.files.openFile'];
    if (!cmdId.startsWith('workbench.') || keep.includes(cmdId)) return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (r.waiting) { toast('(' + keyLabel(chord) + ') was pressed. Waiting for second key of chord...'); return; }
  runCommand(cmdId);
}, true);
setKeyInterceptor((chord) => fire(chord, null));
document.addEventListener('pointerdown', (e) => { if (!e.target.closest || !e.target.closest('.popup')) closePopup(); }, true);

// ---- tabs, breadcrumbs, title ----
function renderTabs() {
  const mode = get('workbench.editor.showTabs');
  $('tabs-row').hidden = mode === 'none';
  const box = $('tabs');
  box.innerHTML = '';
  for (const b of S.tabs.bufs) {
    const active = b.id === S.tabs.cur;
    if (mode === 'single' && !active) continue;
    const t = el('div', 'tab' + (active ? ' active' : ''),
      '<span>' + esc(baseName(b.name)) + '</span>' + (active && S.st.mod ? '<i class="dot"></i>' : '<span class="x">' + ic('close') + '</span>'));
    t.onclick = (e) => {
      if (tabDragJustEnded()) return;
      if (e.target.closest('.x')) { if (active) runCommand('workbench.action.closeActiveEditor'); else cmd('bdelete', b.id).catch(fail); }
      else if (!active) cmd('buffer', b.id).catch(fail);
    };
    attachTabDrag(t, b.id, { stage: $('stage'), metrics: gridMetrics, onDone: () => pollStatus(), toast, onMenu: (x, y) => tabMenu(x, y, b.id) });
    box.append(t);
    if (active) setTimeout(() => t.scrollIntoView({ inline: 'nearest', block: 'nearest' }), 0);
  }
  renderCrumbs();
  renderTitle();
}
function tabMenu(x, y, buf, win) {
  const go = async (fn) => { try { if (win) await lua("return require('nvgui.wintabs').activate(...)", [win, buf]); else await cmd('buffer', buf); await fn(); } catch (e) { fail(e); } pollStatus(); };
  popupMenu([
    { label: 'Open Preview', run: () => go(() => preview('here', buf)) },
    { label: 'Open Preview to the Side', run: () => go(() => preview('side', buf)) },
    { label: 'Open Preview in Browser', run: () => preview('browser', buf) },
    '-',
    { label: 'Split Right', run: () => go(() => runCommand('workbench.action.splitEditor')) },
    { label: 'Split Down', run: () => go(() => runCommand('workbench.action.splitEditorDown')) },
    { label: 'Close', run: () => go(() => runCommand('workbench.action.closeActiveEditor')) },
  ], x, y);
}
function renderCrumbs() {
  const c = $('crumbs');
  const parts = crumbs(S.st.name, S.rootAbs);
  c.hidden = !get('breadcrumbs.enabled') || !parts.length || S.st.name.startsWith('preview://');
  c.innerHTML = parts.map((p) => esc(p)).join(' ' + ic('chevron-right') + ' ');
}
function renderTitle() {
  const cc = $('cc');
  $('title').hidden = !get('window.commandCenter');
  const f = S.st.name ? baseName(S.st.name) : '';
  cc.innerHTML = ic('search') + '<span>' + esc((f ? f + ' — ' : '') + (S.rootName || 'Nvim GUI')) + '</span>';
  cc.onclick = () => openPalette('');
}
$('tab-actions').append(
  btn('open-preview', 'Open Preview to the Side', () => preview('side')),
  btn('play', 'Run File', () => runCommand('workbench.action.debug.run')),
  btn('split-horizontal', 'Split Editor Right', () => runCommand('workbench.action.splitEditor')),
  btn('ellipsis', 'More Actions...', () => openPalette('>')),
);

// ---- status bar ----
function renderStatus() {
  const st = S.st, vim = get('nvgui.editorMode') === 'vim';
  const env = $('s-env');
  env.hidden = !S.env;
  env.innerHTML = S.env ? ic('remote') + esc(S.env.label) : '';
  const m = $('s-mode');
  m.hidden = !vim && !/visual|select/i.test(S.mode);
  m.textContent = S.mode;
  const b = $('s-branch');
  b.hidden = !S.scm.branch || !get('git.enabled');
  b.innerHTML = ic('source-control') + esc(S.scm.branch) + (S.scm.count ? '*' : '');
  $('s-prob').innerHTML = ic('error') + st.err + ' ' + ic('warning') + st.warn;
  $('s-pos').textContent = 'Ln ' + st.line + ', Col ' + st.col;
  $('s-sp').textContent = (get('editor.insertSpaces') ? 'Spaces: ' : 'Tab Size: ') + get('editor.tabSize');
  $('s-eol').textContent = get('files.eol') === '\r\n' ? 'CRLF' : 'LF';
  $('s-ft').textContent = languageName(st.ft || '');
  const l = $('s-lsp');
  l.hidden = !st.lsp;
  l.textContent = st.lsp ? 'LSP' : '';
  $('status').classList.toggle('debugging', !!st.dbg);
}
$('s-branch').onclick = () => runCommand('workbench.view.scm');
$('s-prob').onclick = () => runCommand('workbench.actions.view.problems');
$('s-pos').onclick = () => openPalette(':');
bus.on('scm', () => { renderStatus(); wb.render(); });

const overview = createOverview($('stage'), () => pollStatus());
// While scrolling the bar follows quickly instead of waiting for the next regular check.
let scrollPoll = 0;
hooks.scrolled = () => { if (!scrollPoll) scrollPoll = setTimeout(() => { scrollPoll = 0; pollStatus(); }, 90); };
// Press and hold in the editor: Paste, Copy, Cut and Select All next to the finger.
hooks.longPress = (x, y) => popupMenu([
  { label: 'Paste', run: () => runCommand('editor.action.clipboardPasteAction') },
  { label: 'Copy', run: () => runCommand('editor.action.clipboardCopyAction') },
  { label: 'Cut', run: () => runCommand('editor.action.clipboardCutAction') },
  { label: 'Select All', run: () => runCommand('editor.action.selectAll') },
  '-',
  { label: 'Show Keyboard', run: () => focusEditor() },
  { label: 'Command Palette...', run: () => openPalette('>') },
], x, y);

const STATUS_LUA = `
local d = { 0, 0 }
if vim.diagnostic.count then local c = vim.diagnostic.count(0); d = { c[1] or 0, c[2] or 0 } end
local p = vim.api.nvim_win_get_cursor(0)
local gc = vim.lsp.get_clients or vim.lsp.get_active_clients
local n = #gc({ bufnr = 0 })
local dbg = 0
if package.loaded['dap'] and require('dap').session() then dbg = 1 end
local marks = {}
if vim.diagnostic.get then
  for _, x in ipairs(vim.diagnostic.get(0)) do
    if #marks >= 600 then break end
    marks[#marks + 1] = x.lnum + 1
    marks[#marks + 1] = x.severity
  end
end
return { p[1], p[2] + 1, d[1], d[2], vim.bo.filetype, vim.bo.modified and 1 or 0, dbg, n, vim.api.nvim_buf_get_name(0), vim.fn.line('w0'), vim.fn.line('w$'), vim.fn.line('$'), marks }
`;
let polling = false;
// ---- one tab bar per split (VS Code style) ----
let wtSig = '';
function renderWinTabs(wins) {
  const layer = $('wtabs');
  const split = wins.length >= 2;
  const sig = JSON.stringify(wins);
  document.body.classList.toggle('wsplit', split);
  if (sig === wtSig) return;
  wtSig = sig;
  const actions = $('tab-actions');
  $('tabs-row').append(actions); // take it out before the split bars are rebuilt
  layer.innerHTML = '';
  if (!split) { renderTabs(); return; }
  // The top bar furthest to the right holds the editor's action buttons.
  const top = wins.reduce((a, b) => (b[1] < a[1] || (b[1] === a[1] && b[2] > a[2]) ? b : a))[0];
  const m = gridMetrics();
  for (const [win, row, col, width, , cur, tabs, focused] of wins) {
    const bar = el('div', 'wtbar' + (focused ? ' focus' : ''));
    Object.assign(bar.style, { left: col * m.cw + 'px', top: row * m.ch + 'px', width: width * m.cw + 'px', height: m.ch + 'px' });
    const strip = el('div', 'wtscroll');
    bar.append(strip);
    for (const [id, name, mod] of tabs) {
      const active = id === cur;
      const t = el('div', 'tab wt' + (active ? ' active' : ''), '<span>' + esc(baseName(name) || '[No Name]') + '</span>' + (mod ? '<i class="dot"></i>' : '<span class="x">' + ic('close') + '</span>'));
      t.onclick = async (e) => {
        if (tabDragJustEnded()) return;
        try {
          await lua("return require('nvgui.wintabs').activate(...)", [win, id]);
          if (e.target.closest('.x') || e.target.closest('.dot')) runCommand('workbench.action.closeActiveEditor');
        } catch (err) { fail(err); }
        pollStatus();
      };
      attachTabDrag(t, id, { stage: $('stage'), metrics: gridMetrics, onDone: () => pollStatus(), toast, win, onMenu: (x, y) => tabMenu(x, y, id, win) });
      strip.append(t);
    }
    if (win === top) bar.append(actions);
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'mousedown', 'wheel']) bar.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    layer.append(bar);
  }
}

async function pollStatus() {
  if (!isOpen() || document.hidden || polling) return;
  polling = true;
  try {
    const r = await lua(STATUS_LUA);
    const before = S.st.mod + '|' + S.st.name;
    S.st = { line: r[0], col: r[1], err: r[2], warn: r[3], ft: r[4], mod: r[5], dbg: r[6], lsp: r[7], name: r[8] || '' };
    renderStatus();
    overview.enable(get('nvgui.overviewRuler'));
    overview.update({ top: r[9], bot: r[10], total: r[11], line: r[0], marks: r[12] || [] });
    const wins = await lua("return require('nvgui.wintabs').info()").catch(() => []);
    renderWinTabs(Array.isArray(wins) ? wins : []);
    syncPreviews(gridMetrics);
    syncWelcome();
    renderSplitters(Array.isArray(wins) ? wins : [], { metrics: gridMetrics, onMove: () => pollStatus() });
    if (before !== S.st.mod + '|' + S.st.name && !document.body.classList.contains('wsplit')) renderTabs();
  } catch (e) { /* editor busy or a prompt is open */ }
  polling = false;
}

// ---- command palette and quick open ----
let files = { at: 0, list: [] };
let symbols = null;
const pal = { open: false, items: [], sel: 0, token: 0 };
const SYMBOLS_LUA = `
local params = { textDocument = vim.lsp.util.make_text_document_params() }
local res = vim.lsp.buf_request_sync(0, 'textDocument/documentSymbol', params, 1500)
local out = {}
local function walk(list)
  for _, s in ipairs(list or {}) do
    local r = s.selectionRange or (s.location and s.location.range) or s.range
    if r then out[#out + 1] = { s.name, r.start.line + 1, r.start.character + 1 } end
    if s.children then walk(s.children) end
  end
end
for _, r in pairs(res or {}) do walk(r.result) end
return out
`;
const rank = (q, items, text) => items.map((it) => [it, fuzzy(q, text(it))]).filter((x) => x[1] >= 0).sort((a, b) => b[1] - a[1]).map((x) => x[0]);

async function paletteItems(v) {
  if (v.startsWith('>')) {
    const q = v.slice(1).trim();
    const list = [...registry.values()].filter((c) => !(c.id.startsWith('workbench.view.') && false));
    return rank(q, list, (c) => c.cat + ': ' + c.title).slice(0, 80).map((c) => {
      const k = keymap.keyFor(c.id);
      return { label: c.cat + ': ' + c.title, hint: k ? keyLabel(k) : '', run: () => runCommand(c.id) };
    });
  }
  if (v.startsWith(':')) {
    const n = parseInt(v.slice(1), 10);
    if (!n) return [{ label: 'Type a line number to go to', hint: '', run: null }];
    return [{ label: 'Go to line ' + n, hint: '', run: () => lua("vim.api.nvim_win_set_cursor(0, { math.max(1, tonumber((...))), 0 })", [n]).catch(fail) }];
  }
  if (v.startsWith('@')) {
    if (!symbols) { try { symbols = await lua(SYMBOLS_LUA); } catch (e) { symbols = []; } }
    if (!symbols.length) return [{ label: 'No symbols found. A language server is needed for this.', hint: '', run: null }];
    return rank(v.slice(1).trim(), symbols, (s) => s[0]).slice(0, 80).map((s) => ({ label: s[0], hint: 'line ' + s[1], run: () => lua("vim.api.nvim_win_set_cursor(0, { ..., 0 })", [s[1]]).catch(fail) }));
  }
  if (v.startsWith('view ')) {
    return Object.values(VIEWS).map((x) => ({ label: x.title, hint: '', run: () => runCommand('workbench.view.' + (x.id === 'problems' ? 'explorer' : x.id)) && 0 || wb.showView(x.id) }));
  }
  if (v.startsWith('theme ')) {
    return rank(v.slice(6).trim(), Object.keys(THEMES), (n) => n).map((n) => ({ label: n, hint: n === get('workbench.colorTheme') ? 'current' : '', run: () => settings.set('workbench.colorTheme', n) }));
  }
  const q = v.trim();
  if (Date.now() - files.at > 15000) {
    try { const r = await api('/api/files'); files = { at: Date.now(), list: r.files, root: r.root }; } catch (e) { files = { at: Date.now(), list: [], root: '' }; }
  }
  const open = S.tabs.bufs.map((b) => b.name).filter(Boolean).map((n) => (files.root && n.startsWith(files.root + '/') ? n.slice(files.root.length + 1) : n));
  const list = q ? files.list : [...new Set([...open, ...files.list])];
  const root = files.root || S.rootAbs;
  return rank(q, list, (f) => f).slice(0, 80).map((f) => ({
    label: baseName(f), detail: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', hint: open.includes(f) ? 'recently opened' : '',
    run: () => cmd('edit', f.startsWith('/') ? f : root + '/' + f).catch(fail),
  }));
}
function drawPalette() {
  const list = $('pal-list');
  list.innerHTML = '';
  pal.items.forEach((it, i) => {
    const r = el('div', 'qi' + (i === pal.sel ? ' sel' : ''), '<span class="ql">' + esc(it.label) + (it.detail ? '<span class="qd">' + esc(it.detail) + '</span>' : '') + '</span>' + (it.hint ? '<span class="qh">' + esc(it.hint) + '</span>' : ''));
    r.onclick = () => choose(i);
    list.append(r);
  });
}
async function updatePalette() {
  const token = ++pal.token;
  const items = await paletteItems($('pal-in').value);
  if (token !== pal.token) return;
  pal.items = items;
  pal.sel = 0;
  drawPalette();
}
function closePalette() {
  pal.open = false;
  $('palette').classList.remove('show');
}
function choose(i) {
  const it = pal.items[i];
  if (!it || !it.run) return;
  closePalette();
  Promise.resolve(it.run()).catch(fail);
  setTimeout(() => { if (!document.querySelector('#modal.show, #page.show')) focusEditor(); }, 50);
}
function openPalette(prefix) {
  pal.open = true;
  symbols = null;
  $('palette').classList.add('show');
  const input = $('pal-in');
  input.placeholder = 'Type a file name, or > for commands, : for a line, @ for symbols';
  input.value = prefix || '';
  input.focus();
  updatePalette();
}
$('pal-in').oninput = updatePalette;
$('pal-in').onkeydown = (e) => {
  if (e.key === 'Escape') { closePalette(); focusEditor(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); pal.sel = Math.min(pal.items.length - 1, pal.sel + 1); drawPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); pal.sel = Math.max(0, pal.sel - 1); drawPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); choose(pal.sel); }
};
$('palette').onclick = (e) => { if (e.target === $('palette')) closePalette(); };

// ---- menus ----
function menuItems(items) {
  return items.map((it) => {
    if (it === '-') return '-';
    if (it.submenu) return { label: it.label, sub: menuItems(it.submenu) };
    const ok = it.command && registry.has(it.command);
    const k = ok ? keymap.keyFor(it.command) : null;
    const checked = it.command === 'workbench.action.toggleAutoSave' && get('files.autoSave') !== 'off';
    return { label: it.label, disabled: !ok, hint: k ? keyLabel(k) : '', checked, run: () => runCommand(it.command) };
  });
}
function renderMenuBar() {
  const mode = menuBarMode(get('window.menuBarVisibility'), window.innerWidth < 700);
  const bar = $('menubar');
  bar.innerHTML = '';
  $('hamb').hidden = mode !== 'compact';
  bar.hidden = mode === 'compact' || mode === 'hidden';
  $('titlebar').hidden = mode === 'hidden' && !get('window.commandCenter') && !get('workbench.layoutControl.enabled');
  for (const m of MENUS) {
    const b = el('button', 'mbtn', esc(m.label));
    b.onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); popupMenu(menuItems(m.items), r.left, r.bottom); };
    bar.append(b);
  }
  $('hamb').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); popupMenu(MENUS.map((m) => ({ label: m.label, sub: menuItems(m.items) })), r.left, r.bottom); };
}
function gearMenu(e) {
  const r = e.currentTarget.getBoundingClientRect();
  popupMenu([
    { label: 'Command Palette...', hint: 'Ctrl+Shift+P', run: () => openPalette('>') },
    '-',
    { label: 'Settings', hint: 'Ctrl+,', run: () => openSettings() },
    { label: 'Keyboard Shortcuts', hint: 'Ctrl+K Ctrl+S', run: () => openKeybindings() },
    { label: 'Color Theme', sub: Object.keys(THEMES).map((n) => ({ label: n, checked: n === get('workbench.colorTheme'), run: () => settings.set('workbench.colorTheme', n) })) },
    '-',
    { label: 'About', run: () => runCommand('workbench.action.showAboutDialog') },
  ], r.right + 4, Math.max(8, r.top - 200));
}
function renderLayoutControls() {
  const box = $('tb-actions');
  box.innerHTML = '';
  box.hidden = !get('workbench.layoutControl.enabled');
  const { primary } = sideDocks(get);
  box.append(
    btn(primary === 'left' ? 'layout-sidebar-left' : 'layout-sidebar-right', 'Toggle Primary Side Bar', () => runCommand('workbench.action.toggleSidebarVisibility')),
    btn('layout-panel', 'Toggle Panel', () => runCommand('workbench.action.togglePanel')),
    btn(primary === 'left' ? 'layout-sidebar-right' : 'layout-sidebar-left', 'Toggle Secondary Side Bar', () => runCommand('workbench.action.toggleAuxiliaryBar')),
    btn('layout', 'Customize Layout...', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const view = MENUS.find((m) => m.id === 'view').items.find((i) => i.label === 'Appearance');
      popupMenu(menuItems(view.submenu), r.left - 200, r.bottom);
    }),
  );
}

// ---- full pages: settings, keyboard shortcuts, JSON ----
const page = $('page');
const closePage = () => { page.classList.remove('show'); page.innerHTML = ''; focusEditor(); };
function pageHead(title, withSearch, onSearch, extra) {
  const h = el('div', 'phead');
  h.append(btn('arrow-left', 'Close', closePage), el('b', '', esc(title)));
  let input = null;
  if (withSearch) {
    input = el('input', 'search');
    input.placeholder = 'Search';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.oninput = () => onSearch(input.value);
    h.append(input);
  }
  if (extra) h.append(...extra);
  return { head: h, input };
}

// A row of chips showing the current code colors, so a palette can be judged before using it.
function swatches() {
  const dark = (THEMES[get('workbench.colorTheme')] || THEMES['Default Dark Modern']).scheme === 'dark';
  const colors = previewColors(get('nvgui.syntaxPalette'), get('nvgui.syntaxSaturation'), dark);
  const row = el('div', 'swatches');
  row.style.background = dark ? '#1F1F1F' : '#FFFFFF';
  for (const [k, label] of Object.entries(SYNTAX_LABELS)) {
    const chip = el('span', 'sw', esc(label));
    chip.style.color = colors[k];
    row.append(chip);
  }
  return row;
}

function openSettings() {
  page.innerHTML = '';
  page.classList.add('show');
  const common = ['editor.fontSize', 'editor.fontFamily', 'editor.tabSize', 'editor.wordWrap', 'editor.lineNumbers', 'files.autoSave', 'workbench.colorTheme', 'workbench.sideBar.location', 'workbench.activityBar.location', 'window.menuBarVisibility', 'nvgui.syntaxPalette', 'nvgui.syntaxSaturation', 'nvgui.textThickness', 'nvgui.editorMode', 'nvgui.android.hideStatusBar'];
  const cats = ['Commonly Used', ...new Set(DEFS.map((d) => d.cat))];
  let cat = 'Commonly Used', q = '';
  const nav = el('div', 'pnav'), content = el('div', 'pcontent');
  const control = (d) => {
    const v = get(d.key);
    let c;
    if (d.type === 'boolean') { c = el('input'); c.type = 'checkbox'; c.checked = !!v; c.onchange = () => { settings.set(d.key, c.checked); draw(); }; }
    else if (d.type === 'enum') { c = el('select', '', d.enum.map((o) => '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(o === '\n' ? 'LF (\\n)' : o === '\r\n' ? 'CRLF (\\r\\n)' : o) + '</option>').join('')); c.onchange = () => { settings.set(d.key, c.value); draw(); }; }
    else if (d.type === 'number') { c = el('input'); c.type = 'number'; c.value = v; c.onchange = () => { settings.set(d.key, c.value); draw(); }; }
    else { c = el('input'); c.type = 'text'; c.value = Array.isArray(v) ? v.join(', ') : v; c.onchange = () => { settings.set(d.key, c.value); draw(); }; }
    return c;
  };
  function draw() {
    nav.innerHTML = '';
    for (const c of cats) { const b = el('button', c === cat && !q ? 'on' : '', esc(c)); b.onclick = () => { cat = c; q = ''; search.value = ''; draw(); }; nav.append(b); }
    content.innerHTML = '';
    let list;
    if (q) { const w = q.toLowerCase().split(/\s+/); list = DEFS.filter((d) => w.every((x) => (d.key + ' ' + d.desc + ' ' + prettyKey(d.key)).toLowerCase().includes(x))); }
    else if (cat === 'Commonly Used') list = common.map((k) => settings.def(k));
    else list = DEFS.filter((d) => d.cat === cat);
    let sub = '';
    for (const d of list) {
      if (!q && cat !== 'Commonly Used' && d.sub !== sub) { sub = d.sub; content.append(el('div', 'sgrp', esc(sub))); }
      const it = el('div', 'sitem');
      const k = el('div', 'k', esc(prettyKey(d.key)) + (settings.isModified(d.key) ? '<span class="mod"></span><button class="rs">Reset</button>' : '') + (d.applied ? '' : '<span class="na">not applied yet</span>'));
      const rs = k.querySelector('.rs');
      if (rs) rs.onclick = () => { settings.reset(d.key); draw(); };
      it.append(k, el('div', 'd', esc(d.desc) + ' <code>' + esc(d.key) + '</code>'));
      const c = control(d);
      if (d.key === 'nvgui.syntaxPalette' || d.key === 'nvgui.syntaxSaturation') it.append(swatches());
      if (d.type === 'boolean') { const row = el('label', 'k'); row.append(c, el('span', '', 'Enabled')); it.append(row); } else it.append(c);
      content.append(it);
    }
    if (!list.length) content.append(el('div', 'empty', 'No settings found.'));
  }
  const { head, input: search } = pageHead('Settings', true, (v) => { q = v.trim(); draw(); }, [btn('json', 'Open Settings (JSON)', () => openJson('settings'))]);
  page.append(head);
  const body = el('div', 'pbody');
  body.append(nav, content);
  page.append(body);
  draw();
}

// Saved Copilot chats on a full page: search, open, rename and delete.
async function openChatHistory() {
  const AI = (fn, ...a) => lua("return require('nvgui.ai')." + fn + '(...)', a);
  let list = [], current = null, q = '';
  const content = el('div', 'pcontent');
  const when = (t) => (t ? new Date(t * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  async function load() {
    try {
      list = (await AI('chats_list')) || [];
      const info = await AI('info');
      current = info && info.chat && info.chat.id;
    } catch (e) { fail(e); }
    draw();
  }
  function draw() {
    content.innerHTML = '';
    const shown = list.filter((h) => String(h.title).toLowerCase().includes(q.toLowerCase()));
    for (const h of shown) {
      const row = el('div', 'hrow' + (h.id === current ? ' on' : ''));
      const main = el('button', 'hmain', '<span>' + esc(h.title) + '</span><small>' + esc(when(h.updated)) + '</small>');
      main.onclick = async () => {
        try { await AI('chat_open', h.id); closePage(); wb.showView('copilot'); } catch (e) { fail(e); }
      };
      row.append(main,
        btn('edit', 'Rename', async () => { const t = await dialog({ title: 'Rename chat', input: true, ok: 'Rename', value: h.title }); if (t) { await AI('chat_rename', h.id, t).catch(fail); load(); } }),
        btn('trash', 'Delete', async () => { if (await dialog({ title: 'Delete this chat?', text: h.title, ok: 'Delete' })) { await AI('chat_delete', h.id).catch(fail); load(); } }));
      content.append(row);
    }
    if (!shown.length) content.append(el('div', 'empty', list.length ? 'No chats match your search.' : 'No saved chats yet.'));
  }
  page.innerHTML = '';
  page.classList.add('show');
  const { head } = pageHead('Chat history', true, (v) => { q = v.trim(); draw(); }, [
    btn('clear-all', 'Delete all chats', async () => { if (list.length && await dialog({ title: 'Delete all chats?', text: 'Every saved chat will be removed. This cannot be undone.', ok: 'Delete all' })) { await AI('chat_delete_all').catch(fail); load(); } }),
  ]);
  const body = el('div', 'pbody');
  body.append(content);
  page.append(head, body);
  content.append(el('div', 'empty', 'Loading…'));
  await load();
}

function openCopilotSettings() {
  page.innerHTML = '';
  page.classList.add('show');
  const { head } = pageHead('Copilot settings', false);
  const content = el('div', 'pcontent'), host = el('div', 'cp-settings'), body = el('div', 'pbody');
  content.append(host);
  body.append(content);
  page.append(head, body);
  mountCopilotAccount(host, () => page.classList.remove('show'));
}

function openJson(kind) {
  const isKeys = kind === 'keybindings';
  page.innerHTML = '';
  page.classList.add('show');
  const text = isKeys ? (lastText.keybindings || JSON.stringify(userKeys, null, 2)) : settings.text();
  const area = el('textarea');
  area.value = text;
  area.spellcheck = false;
  const { head } = pageHead(isKeys ? 'keybindings.json' : 'settings.json', false, null, [el('span', 'grow')]);
  head.append(btn('save', 'Save', async () => {
    try {
      const v = parseJsonc(area.value || (isKeys ? '[]' : '{}'));
      if (isKeys) { if (!Array.isArray(v)) throw new Error('keybindings.json must be a list'); readKeys(area.value); await saveConfig('keybindings', area.value); }
      else { settings.load(area.value); await saveConfig('settings', area.value); }
      toast('Saved');
    } catch (e) { fail(e); }
  }));
  page.append(head);
  const box = el('div', 'jsonbox');
  box.append(area);
  page.append(box);
}

function writeUserKeys() {
  const text = JSON.stringify(userKeys, null, 2);
  saveConfig('keybindings', text);
  rebuildKeys();
}
function openKeybindings() {
  page.innerHTML = '';
  page.classList.add('show');
  const list = el('div', 'pcontent');
  let q = '';
  function draw() {
    list.innerHTML = '';
    const items = [...registry.values()].filter((c) => !q || (c.cat + ': ' + c.title + ' ' + c.id).toLowerCase().includes(q.toLowerCase()));
    for (const c of items.slice(0, 200)) {
      const k = keymap.keyFor(c.id);
      const user = userKeys.some((u) => u.command === c.id);
      const r = el('div', 'row', '<span class="nm wrap"><div class="act-t">' + esc(c.cat + ': ' + c.title) + '</div><div class="act-d">' + esc(c.id) + (user ? ' · user' : '') + '</div></span><span class="qh">' + esc(k ? keyLabel(k) : '') + '</span>');
      r.style.paddingLeft = '4px';
      r.append(btn('edit', 'Change Keybinding', () => editKey(c)));
      if (user) r.append(btn('discard', 'Reset Keybinding', () => { userKeys = userKeys.filter((u) => u.command !== c.id && u.command !== '-' + c.id); writeUserKeys(); draw(); }));
      list.append(r);
    }
  }
  async function editKey(c) {
    const p = dialog({ title: 'Press the key combination for ' + c.title, text: 'Press the keys on a keyboard, or type them, for example ctrl+shift+t. Use a space for a chord such as ctrl+k ctrl+s.', input: true, ok: 'OK' });
    const inp = $('dlg-in');
    if (inp) inp.addEventListener('keydown', (e) => { const ch = chordFromEvent(e); if (ch && e.key !== 'Enter' && e.key !== 'Escape') { e.preventDefault(); inp.value = ch; } });
    const v = await p;
    if (!v || !v.trim()) return;
    const key = normalizeKey(v);
    const old = keymap.keyFor(c.id);
    userKeys = userKeys.filter((u) => u.command !== c.id && u.command !== '-' + c.id);
    if (old) userKeys.push({ key: old, command: '-' + c.id });
    userKeys.push({ key, command: c.id });
    writeUserKeys();
    draw();
  }
  const { head } = pageHead('Keyboard Shortcuts', true, (v) => { q = v.trim(); draw(); }, [btn('json', 'Open Keyboard Shortcuts (JSON)', () => openJson('keybindings'))]);
  page.append(head, list);
  draw();
}

// ---- applying settings ----
function applyThemeAll() {
  const t = applyTheme(get('workbench.colorTheme'), document.documentElement);
  const sx = syntaxColors(get('nvgui.syntaxPalette'), get('nvgui.syntaxSaturation'), t.scheme === 'dark');
  if (isOpen()) lua("require('nvgui.theme').apply(...)", [t.nvim, { syntax: sx || {} }]).catch(() => {});
}
function pushNvim() {
  if (!isOpen()) return;
  lua("require('nvgui').configure(...)", [nvimOptions(get)]).catch(() => {});
}
function applyChrome() {
  $('status').hidden = !get('workbench.statusBar.visible');
  $('keys').hidden = !get('nvgui.extraKeys.visible');
  renderMenuBar();
  renderLayoutControls();
  renderTabs();
  renderStatus();
  if (window.Native && window.Native.setStatusBarHidden) window.Native.setStatusBarHidden(!!get('nvgui.android.hideStatusBar'));
  if (window.Native && window.Native.setBackendConfig) window.Native.setBackendConfig(!!get('nvgui.backend.autoStart'), Math.round(get('nvgui.backend.idleMinutes')), get('nvgui.backend.projectFolder') || '');
}
const pushIdle = () => { if (isOpen()) api('/api/idle', { minutes: get('nvgui.backend.idleMinutes') }).catch(() => {}); };
function applyAll(changed) {
  const has = (p) => !changed || changed.some((k) => k.startsWith(p));
  if (has('workbench.colorTheme') || has('nvgui.syntax')) applyThemeAll();
  if (has('editor.') || has('nvgui.editorMode')) configureGrid(gridOptions(get));
  if (has('editor.') || has('files.') || has('nvgui.')) pushNvim();
  if (has('nvgui.editorMode')) rebuildKeys();
  if (has('nvgui.backend.idleMinutes')) pushIdle();
  applyChrome();
  if (has('workbench.') || has('window.') || has('nvgui.') || has('terminal.') || has('git.')) wb.settingsChanged();
}
let pendingKeys = null;
settings.onChange((keys) => {
  if (!pendingKeys) { pendingKeys = []; Promise.resolve().then(() => { const k = pendingKeys; pendingKeys = null; applyAll(k); }); }
  pendingKeys.push(...keys);
});
hooks.fontStep = (d) => settings.set('editor.fontSize', get('editor.fontSize') + d);

// ---- connection events ----
on('redraw', (events) => {
  for (const ev of events) {
    for (let i = 1; i < ev.length; i++) {
      if (ev[0] === 'tabline_update') { S.tabs = tabsFrom(ev[i]); renderTabs(); }
      else if (ev[0] === 'mode_change') { S.mode = ev[i][0].charAt(0).toUpperCase() + ev[i][0].slice(1).replace('_', ' '); renderStatus(); }
    }
  }
});
on('open', () => {
  S.mode = 'Connected';
  renderStatus();
  api('/api/env').then((e) => { S.env = e; renderStatus(); toast('Connected to ' + e.label + (e.nvim ? ' · ' + e.nvim : '')); }).catch(() => {});
  applyThemeAll();
  pushNvim();
  pushIdle();
  closes = 0;
  pollStatus();
  refreshGit();
});
// Neovim asks for a terminal (Run File, :terminal, Claude Code): it always goes to the Terminal panel.
on('notify', (m) => {
  if (m.method !== 'nvgui_run') return;
  const p = (Array.isArray(m.params) ? m.params[0] : m.params) || {};
  runInPanel({ wb }, p.cmd || '', { raw: true, cwd: p.cwd || '' }).catch(fail);
});
let closes = 0, lastEnsure = 0;
on('close', () => {
  S.mode = 'Disconnected';
  renderStatus();
  // The backend may have stopped by itself after being idle: ask the app to start it again.
  closes++;
  if (window.Native && window.Native.ensureBackend && closes >= 2 && Date.now() - lastEnsure > 20000) { lastEnsure = Date.now(); window.Native.ensureBackend(); }
});

// ---- extras ----
$('stage').addEventListener('wheel', (e) => { if (e.ctrlKey && get('editor.mouseWheelZoom')) { e.preventDefault(); hooks.fontStep(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
const autoSaveOnBlur = () => { const m = get('files.autoSave'); if ((m === 'onFocusChange' || m === 'onWindowChange') && isOpen()) call('nvim_command', ['silent! wall']).catch(() => {}); };
window.addEventListener('blur', autoSaveOnBlur);
document.addEventListener('visibilitychange', () => { if (document.hidden) autoSaveOnBlur(); });
window.addEventListener('resize', () => { renderMenuBar(); });

async function pollConfig() {
  for (const name of ['settings', 'keybindings']) {
    const t = await loadConfig(name);
    if (t === null || t === lastText[name]) continue;
    lastText[name] = t;
    try { if (name === 'settings') settings.load(t); else readKeys(t); } catch (e) { fail(new Error(name + '.json: ' + e.message)); }
  }
}

(async () => {
  const t = await loadConfig('settings');
  if (t !== null) { lastText.settings = t; try { settings.load(t); } catch (e) { fail(new Error('settings.json: ' + e.message)); } }
  const k = await loadConfig('keybindings');
  if (k !== null) { lastText.keybindings = k; readKeys(k); } else rebuildKeys();
  applyAll();
  wb.render();
  refreshGit();
  setInterval(pollStatus, 500);
  setInterval(refreshGit, 5000);
  setInterval(pollConfig, 3000);
})();
rebuildKeys();
applyChrome();
wb.render();
