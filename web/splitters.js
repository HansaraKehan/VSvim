// Drag handles on the dividers between split windows. Neovim does the resizing.
import { lua } from './rpc.js';
import { el, $ } from './util.js';

let dragging = false, sig = '';
const MOVE = 'local win, n, side = ... if not vim.api.nvim_win_is_valid(win) then return false end ' +
  'if side then vim.fn.win_move_separator(win, n) else vim.fn.win_move_statusline(win, n) end return true';

// wins: the list from nvgui.wintabs.info(). env: { metrics: () => ({ cw, ch }), onMove: () => void }
export function renderSplitters(wins, env) {
  const layer = $('splitters');
  if (dragging) return; // the handle under the finger must not be replaced
  const m = env.metrics();
  const next = JSON.stringify([wins.map((w) => w.slice(0, 5)), m.cw, m.ch]);
  if (next === sig) return;
  sig = next;
  layer.innerHTML = '';
  if (wins.length < 2) return;
  for (const [win, row, col, width, height] of wins) {
    // A window starting just past this one's right edge: there is a divider to the side.
    if (wins.some((o) => o[2] === col + width + 1 && o[1] < row + height && o[1] + o[4] > row)) {
      handle('v', win, { left: (col + width + 0.5) * m.cw - 11 + 'px', top: row * m.ch + 'px', width: '22px', height: height * m.ch + 'px' }, env);
    }
    // A window starting below: the divider is the row just above it.
    const below = wins.filter((o) => o[1] > row && o[2] < col + width && o[2] + o[3] > col).map((o) => o[1]);
    if (below.length) {
      const y = Math.min(...below) - 1;
      handle('h', win, { left: col * m.cw + 'px', top: y * m.ch + 'px', width: width * m.cw + 'px', height: m.ch + 'px' }, env);
    }
  }
}

function handle(kind, win, style, env) {
  const h = el('div', 'splitter ' + kind);
  Object.assign(h.style, style);
  for (const ev of ['touchstart', 'touchmove', 'touchend', 'mousedown', 'wheel']) h.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  h.onpointerdown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    h.setPointerCapture(e.pointerId);
    h.classList.add('drag');
    dragging = true;
    const m = env.metrics(), side = kind === 'v', size = side ? m.cw : m.ch;
    const from = side ? e.clientX : e.clientY, base = parseFloat(side ? h.style.left : h.style.top);
    let want = 0, done = 0, busy = false, over = false;
    const finish = () => { if (over && !busy && want === done) { dragging = false; sig = ''; env.onMove(); } };
    const apply = async () => {
      if (busy) return;
      busy = true;
      try {
        while (want !== done) {
          const n = want - done;
          done = want;
          await lua(MOVE, [win, n, side]);
          env.onMove();
        }
      } catch (err) { /* editor busy: the next drag tries again */ done = want; }
      busy = false;
      finish();
    };
    h.onpointermove = (ev) => {
      const d = (side ? ev.clientX : ev.clientY) - from;
      h.style[side ? 'left' : 'top'] = base + d + 'px';
      want = Math.round(d / size);
      apply();
    };
    h.onpointerup = h.onpointercancel = () => { h.onpointermove = null; over = true; h.classList.remove('drag'); finish(); };
  };
  $('splitters').append(h);
}
