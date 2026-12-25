// The welcome message on an empty editor (it replaces Neovim's own intro).
import { lua, api } from './rpc.js';
import { el, $ } from './util.js';
import { S } from './state.js';

const EMPTY = "local b=vim.api.nvim_get_current_buf() local n=0 for _,w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do if vim.api.nvim_win_get_config(w).relative=='' then n=n+1 end end " +
  "return n==1 and vim.api.nvim_buf_get_name(b)=='' and vim.bo[b].buftype=='' and not vim.bo[b].modified and vim.api.nvim_buf_line_count(b)==1 and vim.api.nvim_buf_get_lines(b,0,1,false)[1]==''";
// The app icon (a prompt in a rounded square) as text. Plain ASCII, so that every phone font lines it up.
const ICON = [
  '.---------------.',
  '|  \\\\           |',
  '|   \\\\          |',
  '|   //          |',
  '|  //    _____  |',
  "'---------------'",
];
const ROWS = [
  ['Splits & Tabs', 'Drag grips to resize · Move splits cleanly'],
  ['Live Preview', 'Markdown, Mermaid, HTML, SVG & browsers'],
  ['Data & API', 'CSV/TSV/SQLite sheets · HTTP & Git Graph'],
  ['Copilot Chat', 'Streaming replies · History · Own Settings'],
  ['Terminal', 'Copy/paste & Run output in bottom panel'],
];

const div = (cls, text) => { const d = el('div', cls); if (text !== undefined) d.textContent = text; return d; };

// The chevron is blue and the underscore light, as in the app icon.
function icon() {
  const pre = el('pre', 'wicon');
  pre.innerHTML = ICON.join('\n').replace(/\\\\|\/\/|_+/g, (m) => '<b class="' + (m[0] === '_' ? 'us' : 'ch') + '">' + m + '</b>');
  return pre;
}

// Each part is centred by the page itself, not with spaces, so they share one axis.
function message(version) {
  const table = div('wtable');
  for (const [name, what] of ROWS) table.append(div('wname', name), div('', what));
  const head = div('whead');
  head.append(div('', 'Neovim GUI  ·  v' + version), div('', 'Copyright (c) 2026 HansaraKehan  (VSvim)'), div('', 'https://github.com/HansaraKehan'));
  const foot = div('wfoot');
  foot.append(div('', 'Open a folder (Ctrl+K Ctrl+O), pick a file in Explorer,'), div('', 'or toggle panels from View / Copilot gear.'));
  return [icon(), head, table, foot];
}

// Set only in the special build (see .github/workflows/build-special.yml).
const dedication = () => {
  try { return window.Native && window.Native.dedication ? String(window.Native.dedication() || '') : ''; } catch (e) { return ''; }
};

let version = '', busy = false;

export async function syncWelcome() {
  if (busy) return;
  busy = true;
  try {
    const show = !String(S.st.mode || '').startsWith('i') && (await lua(EMPTY)) === true;
    let box = $('welcome');
    if (!show) { if (box) box.remove(); return; }
    if (box) return;
    if (!version) version = (await api('/api/x/about')).version;
    box = el('div');
    box.id = 'welcome';
    box.append(...message(version));
    const love = dedication();
    if (love) { const p = el('div', 'love'); p.textContent = love; box.append(p); }
    $('stage').append(box);
  } catch (e) { /* editor busy */ } finally { busy = false; }
}
