// The position bar on the right edge of the editor, like VS Code's scrollbar with its overview ruler:
// a thumb that shows which part of the file is on screen, ticks for errors and warnings, and the cursor line.
// Drag it to jump through a long file.
import { lua } from './rpc.js';
import { el } from './util.js';

// Pure: where the thumb goes, as fractions of the bar height. Returns null when the whole file is visible.
export function thumbGeometry(top, bot, total) {
  if (!(total > 0) || bot - top + 1 >= total) return null;
  return { top: (top - 1) / total, height: (bot - top + 1) / total };
}
// Pure: the first visible line to ask for when the finger is at fraction f (0..1) of the bar, with the thumb centred on it.
export function topForFraction(f, visible, total) {
  const max = Math.max(1, total - visible + 1);
  return Math.max(1, Math.min(max, Math.round(f * total - visible / 2) + 1));
}

const JUMP_LUA = `
local top = ...
local win = vim.api.nvim_get_current_win()
local h = vim.api.nvim_win_get_height(win)
local total = vim.api.nvim_buf_line_count(0)
top = math.max(1, math.min(top, total))
local cur = vim.api.nvim_win_get_cursor(win)[1]
local line = math.max(top, math.min(cur, math.min(total, top + h - 1)))
vim.api.nvim_win_set_cursor(win, { line, 0 })
vim.fn.winrestview({ topline = top })
`;

export function createOverview(stage, onJump) {
  const root = el('div', ''), thumb = el('div', 'ovr-thumb'), tip = el('div', 'ovr-tip'), marks = el('div', 'ovr-marks');
  root.id = 'ovr';
  root.append(marks, thumb, tip);
  stage.append(root);
  let st = { top: 1, bot: 1, total: 1, line: 1, marks: [] }, enabled = true, dragging = false, busy = false, want = null, tipTimer = 0;

  function draw() {
    root.hidden = !enabled;
    if (!enabled) return;
    const H = root.clientHeight || 1;
    const g = thumbGeometry(st.top, st.bot, st.total);
    thumb.hidden = !g;
    if (g) { thumb.style.top = Math.round(g.top * H) + 'px'; thumb.style.height = Math.max(28, Math.round(g.height * H)) + 'px'; }
    marks.innerHTML = '';
    const add = (line, cls) => {
      const m = el('i', 'ovr-mk ' + cls);
      m.style.top = Math.min(H - 3, Math.round((line - 1) / Math.max(1, st.total) * H)) + 'px';
      marks.append(m);
    };
    for (let i = 0; i + 1 < st.marks.length; i += 2) add(st.marks[i], st.marks[i + 1] === 1 ? 'e' : st.marks[i + 1] === 2 ? 'w' : 'i');
    add(st.line, 'c');
  }
  function showTip(text) {
    tip.textContent = text; tip.classList.add('show');
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => { if (!dragging) tip.classList.remove('show'); }, 900);
  }
  async function jump(top) {
    want = top;
    if (busy) return;
    busy = true;
    while (want !== null) {
      const t = want; want = null;
      try { await lua(JUMP_LUA, [t]); } catch (e) { /* the editor is busy */ }
    }
    busy = false;
    if (onJump) onJump();
  }
  function at(e) {
    const r = root.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
    const visible = st.bot - st.top + 1;
    const top = topForFraction(f, visible, st.total);
    st.top = top; st.bot = top + visible - 1;
    draw();
    showTip('Line ' + Math.min(st.total, top) + ' of ' + st.total);
    jump(top);
  }
  root.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    dragging = true; root.classList.add('drag');
    try { root.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    at(e);
  });
  root.addEventListener('pointermove', (e) => { if (dragging) at(e); });
  const end = () => { dragging = false; root.classList.remove('drag'); showTip(''); tip.classList.remove('show'); };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  // The editor's own touch scrolling must not start from the bar.
  for (const t of ['touchstart', 'touchmove', 'touchend']) root.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
  new ResizeObserver(draw).observe(root);

  return {
    // s: { top, bot, total, line, marks: [line, severity, ...] }
    update(s) {
      if (dragging) return;
      const changed = s.top !== st.top || s.bot !== st.bot || s.total !== st.total || s.line !== st.line || s.marks.join() !== st.marks.join();
      st = s;
      if (changed) draw();
    },
    enable(on) { enabled = !!on; draw(); },
  };
}
