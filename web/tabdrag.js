// Drag an editor tab onto the editor to open it in a split: drop on the left, right, top or bottom part of a window to split
// that window, or on its middle to show the tab there. Touch: press and hold the tab, then drag. Mouse: drag.
import { lua } from './rpc.js';
import { el, esc, $ } from './util.js';

const WINDOWS_LUA = `
local out = {}
for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
  if vim.api.nvim_win_get_config(w).relative == '' then
    local pos = vim.api.nvim_win_get_position(w)
    out[#out + 1] = { w, pos[1], pos[2], vim.api.nvim_win_get_width(w), vim.api.nvim_win_get_height(w) }
  end
end
return out
`;
const DROP_LUA = "return require('nvgui.wintabs').move(...)";
export const ONLY_ONE = 'Open a second file first. A tab shows on one side only.';

// Pure: which part of a rectangle the point is in. Returns 'left', 'right', 'top', 'bottom' (within 28% of that edge) or 'center'.
export function zoneAt(fx, fy) {
  const E = 0.28;
  const dl = fx, dr = 1 - fx, dt = fy, db = 1 - fy;
  const m = Math.min(dl, dr, dt, db);
  if (m > E) return 'center';
  return m === dl ? 'left' : m === dr ? 'right' : m === dt ? 'top' : 'bottom';
}
// Pure: the part of a rectangle {x, y, w, h} that a drop in this zone would fill.
export function zoneRect(r, zone) {
  if (zone === 'left') return { x: r.x, y: r.y, w: r.w / 2, h: r.h };
  if (zone === 'right') return { x: r.x + r.w / 2, y: r.y, w: r.w / 2, h: r.h };
  if (zone === 'top') return { x: r.x, y: r.y, w: r.w, h: r.h / 2 };
  if (zone === 'bottom') return { x: r.x, y: r.y + r.h / 2, w: r.w, h: r.h / 2 };
  return r;
}

let justDragged = 0;
export const tabDragJustEnded = () => Date.now() - justDragged < 400;

// env: { stage, metrics: () => ({ cw, ch }), onDone: () => void, toast }
// Split Right / Split Down: the current tab moves to the new side.
export async function splitTab(zone, toast) {
  const r = await lua("return require('nvgui.wintabs').move(vim.api.nvim_get_current_buf(), 0, 0, ...)", [zone]);
  if (r === 'only') toast(ONLY_ONE);
}

export function attachTabDrag(tab, buf, env) {
  let timer = 0, armed = false, moved = false, touching = false, start = null, ghost = null, hint = null, wins = [], target = null;

  function rects() {
    const sr = env.stage.getBoundingClientRect(), m = env.metrics();
    return wins.map((w) => ({ id: w[0], x: sr.left + w[2] * m.cw, y: sr.top + w[1] * m.ch, w: w[3] * m.cw, h: w[4] * m.ch }));
  }
  async function arm(x, y) {
    armed = true;
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* not supported */ }
    ghost = el('div', 'ghost', esc(tab.textContent.trim() || 'Tab'));
    hint = el('div', 'tdrop');
    $('layer').append(ghost, hint);
    place(x, y);
    try { wins = await lua(WINDOWS_LUA); } catch (e) { wins = []; }
    over(x, y);
  }
  function place(x, y) { ghost.style.left = x + 12 + 'px'; ghost.style.top = y + 12 + 'px'; }
  function over(x, y) {
    if (!armed || !hint) return;
    const all = rects();
    let r = all.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
    const sr = env.stage.getBoundingClientRect();
    if (!r && x >= sr.left && x <= sr.right && y >= sr.top && y <= sr.bottom) r = all[0] || { id: 0, x: sr.left, y: sr.top, w: sr.width, h: sr.height };
    if (!r) { target = null; hint.style.display = 'none'; return; }
    const zone = zoneAt((x - r.x) / r.w, (y - r.y) / r.h), z = zoneRect(r, zone);
    target = { win: r.id, zone };
    Object.assign(hint.style, { display: 'block', left: z.x + 'px', top: z.y + 'px', width: z.w + 'px', height: z.h + 'px' });
    hint.dataset.zone = zone;
  }
  function finish(drop) {
    clearTimeout(timer);
    const was = armed, t = target;
    armed = false; target = null;
    if (ghost) ghost.remove();
    if (hint) hint.remove();
    ghost = hint = null;
    if (was) {
      justDragged = Date.now();
      if (drop && t) lua(DROP_LUA, [buf, env.win || 0, t.win, t.zone]).then((r) => { if (r === 'only') env.toast(ONLY_ONE); if (env.onDone) env.onDone(); }).catch((e) => env.toast(e.message || String(e)));
    }
    start = null;
  }

  // touch
  tab.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = { x: t.clientX, y: t.clientY };
    moved = false;
    touching = true;
    clearTimeout(timer);
    timer = setTimeout(() => { if (start) arm(start.x, start.y); }, 320);
  }, { passive: true });
  tab.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (!armed) {
      if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 8) { clearTimeout(timer); start = null; }
      return;
    }
    if (e.cancelable) e.preventDefault();
    if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 12) moved = true;
    place(t.clientX, t.clientY);
    over(t.clientX, t.clientY);
  }, { passive: false });
  // Press and hold without dragging opens the tab's menu.
  tab.addEventListener('touchend', (e) => {
    touching = false;
    const menu = armed && !moved && env.onMenu, t = e.changedTouches[0];
    if (armed && e.cancelable) e.preventDefault();
    finish(!menu);
    if (menu) env.onMenu(t.clientX, t.clientY);
  });
  tab.addEventListener('touchcancel', () => { touching = false; finish(false); });
  tab.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!touching && env.onMenu) env.onMenu(e.clientX, e.clientY); });
  // mouse
  tab.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev) => {
      if (!armed && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) arm(ev.clientX, ev.clientY);
      if (armed) { place(ev.clientX, ev.clientY); over(ev.clientX, ev.clientY); }
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); finish(true); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}
