// Nvim GUI front end: draws Neovim's ext_linegrid UI on a canvas and sends touch/keys back.
import { on, notify, request, keys, connect } from './rpc.js';
import { cursorShape } from './apply.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c'), ctx = canvas.getContext('2d', { alpha: false });
const stage = $('stage'), ta = $('ta'), keysEl = $('keys');
const FALLBACK = ', \"Roboto Mono\", \"DejaVu Sans Mono\", \"Droid Sans Mono\", monospace';
let family = 'Consolas, \"Courier New\"' + FALLBACK;
let weight = 'normal', stroke = 0;
let lineHeight = 0, cursorStyle = 'line', cursorBlinking = 'blink', vscodeMode = true;
let interceptor = null;
export const hooks = { fontStep: null, longPress: null, scrolled: null };

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } },
};

// ---- state ----
let fontPx = 14;
let cols = 0, rows = 0, cw = 9, ch = 20, dpr = 1;
let want = { c: 0, r: 0 };
let chars = [], hls = new Uint32Array(0);
let dirty = new Set(), allDirty = true, scheduled = false;
let dfg = '#d4d4d4', dbg = '#1e1e1e';
const attrs = new Map(), resolved = new Map();
let cur = { r: 0, c: 0 }, modes = [], modeIdx = 0;
let attached = false;

const css = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');

// ---- layout & drawing ----
function measure() {
  ctx.font = fontPx + 'px ' + family;
  cw = ctx.measureText('M').width || fontPx * 0.6;
  ch = lineHeight >= 8 ? Math.round(lineHeight) : Math.ceil(fontPx * (lineHeight > 0 ? lineHeight : 1.4));
  resolved.clear();
}

function resetGrid() {
  chars = new Array(cols * rows).fill(' ');
  hls = new Uint32Array(cols * rows);
}

function layout() {
  const r = stage.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.floor(r.width * dpr));
  canvas.height = Math.max(1, Math.floor(r.height * dpr));
  const nc = Math.max(20, Math.floor(r.width / cw)), nr = Math.max(4, Math.floor(r.height / ch));
  if (nc !== want.c || nr !== want.r) {
    want = { c: nc, r: nr };
    if (attached) notify('nvim_ui_try_resize', [nc, nr]);
  }
  allDirty = true;
  schedule();
}

function style(id) {
  let s = resolved.get(id);
  if (s) return s;
  const a = attrs.get(id) || {};
  let fg = a.foreground != null ? css(a.foreground) : dfg;
  let bg = a.background != null ? css(a.background) : dbg;
  if (a.reverse) [fg, bg] = [bg, fg];
  const line = a.underline || a.undercurl || a.underdouble || a.underdotted || a.underdashed;
  s = {
    fg, bg,
    font: (a.italic ? 'italic ' : '') + (a.bold ? 'bold ' : weight + ' ') + fontPx + 'px ' + family,
    uc: !!a.undercurl,
    ul: line ? (a.special != null ? css(a.special) : fg) : null,
    st: !!a.strikethrough,
  };
  resolved.set(id, s);
  return s;
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(paint);
}

function paint() {
  scheduled = false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = 'middle';
  if (allDirty) {
    ctx.fillStyle = dbg;
    ctx.fillRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    for (let r = 0; r < rows; r++) drawRow(r);
    allDirty = false;
  } else {
    for (const r of dirty) if (r < rows) drawRow(r);
  }
  dirty.clear();
}

function drawRow(r) {
  const y = r * ch, base = r * cols;
  ctx.fillStyle = dbg;
  ctx.fillRect(0, y, canvas.width / dpr, ch);
  let c = 0;
  while (c < cols) {
    const h = hls[base + c];
    let e = c + 1;
    while (e < cols && hls[base + e] === h) e++;
    const s = style(h);
    if (s.bg !== dbg) { ctx.fillStyle = s.bg; ctx.fillRect(c * cw, y, (e - c) * cw + 0.5, ch); }
    c = e;
  }
  let lastFont = '';
  for (c = 0; c < cols; c++) {
    const t = chars[base + c], s = style(hls[base + c]);
    if (t && t !== ' ') {
      if (s.font !== lastFont) { ctx.font = s.font; lastFont = s.font; }
      ctx.fillStyle = s.fg;
      ctx.fillText(t, c * cw, y + ch / 2 + 1);
      if (stroke) { ctx.strokeStyle = s.fg; ctx.lineWidth = stroke; ctx.strokeText(t, c * cw, y + ch / 2 + 1); }
    }
    if (s.ul && s.uc) wave(c * cw, y + ch - 3, cw, s.ul);
    else if (s.ul) { ctx.fillStyle = s.ul; ctx.fillRect(c * cw, y + ch - 2, cw, 1); }
    if (s.st) { ctx.fillStyle = s.fg; ctx.fillRect(c * cw, y + ch / 2, cw, 1); }
  }
  if (r === cur.r) drawCursor(y);
}

// A wavy underline, as VS Code draws for errors and warnings.
function wave(x, y, w, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const step = 2;
  ctx.moveTo(x, y + 1);
  for (let i = 0; i < w; i += step) ctx.lineTo(x + i + step / 2, y + ((i / step) % 2 === 0 ? 0 : 2));
  ctx.stroke();
}

let blinkOn = true, blinkTimer = 0;
function restartBlink() {
  blinkOn = true;
  clearInterval(blinkTimer);
  if (cursorBlinking === 'solid') return;
  blinkTimer = setInterval(() => { blinkOn = !blinkOn; dirty.add(cur.r); schedule(); }, 530);
}

function drawCursor(y) {
  if (cur.c >= cols) return;
  const m = modes[modeIdx] || {};
  let shape = m.cursor_shape || 'block', pct = m.cell_percentage || 100, outline = false;
  if (vscodeMode && (m.name === 'insert' || m.name === 'select' || m.name === 'visual')) {
    [shape, pct] = cursorShape(cursorStyle);
    outline = cursorStyle === 'block-outline';
  }
  if (!blinkOn) return;
  const i = cur.r * cols + cur.c, s = style(hls[i]), x = cur.c * cw;
  ctx.fillStyle = s.fg;
  if (outline) { ctx.strokeStyle = s.fg; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1); return; }
  if (shape === 'vertical') ctx.fillRect(x, y, Math.max(2, cw * pct / 100), ch);
  else if (shape === 'horizontal') { const h = Math.max(2, ch * pct / 100); ctx.fillRect(x, y + ch - h, cw, h); }
  else {
    ctx.fillRect(x, y, cw, ch);
    const t = chars[i];
    if (t && t !== ' ') { ctx.font = s.font; ctx.fillStyle = s.bg; ctx.fillText(t, x, y + ch / 2 + 1); }
  }
}

// ---- Neovim redraw events ----
function gridLine(row, col, cells) {
  let hl = 0;
  for (const cell of cells) {
    if (cell.length > 1 && cell[1] != null) hl = cell[1];
    const rep = cell.length > 2 ? cell[2] : 1;
    for (let i = 0; i < rep; i++, col++) {
      if (col < cols && row < rows) { chars[row * cols + col] = cell[0]; hls[row * cols + col] = hl; }
    }
  }
  dirty.add(row);
}

function copyRow(from, to, l, rt) {
  const f = from * cols, t = to * cols;
  for (let c = l; c < rt; c++) { chars[t + c] = chars[f + c]; hls[t + c] = hls[f + c]; }
}

function gridScroll(top, bot, left, right, n) {
  if (n > 0) for (let r = top; r < bot - n; r++) copyRow(r + n, r, left, right);
  else if (n < 0) for (let r = bot - 1; r >= top - n; r--) copyRow(r + n, r, left, right);
  for (let r = top; r < bot; r++) dirty.add(r);
}

function handle(name, a) {
  switch (name) {
    case 'grid_resize':
      if (a[0] === 1) { cols = a[1]; rows = a[2]; resetGrid(); allDirty = true; }
      break;
    case 'default_colors_set':
      if (a[0] >= 0) dfg = css(a[0]);
      if (a[1] >= 0) dbg = css(a[1]);
      document.documentElement.style.setProperty('--bg', dbg);
      resolved.clear(); allDirty = true;
      break;
    case 'hl_attr_define': attrs.set(a[0], a[1] || {}); resolved.delete(a[0]); break;
    case 'grid_line': if (a[0] === 1) gridLine(a[1], a[2], a[3]); break;
    case 'grid_clear': if (a[0] === 1) { chars.fill(' '); hls.fill(0); allDirty = true; } break;
    case 'grid_cursor_goto': if (a[0] === 1) { dirty.add(cur.r); cur = { r: a[1], c: a[2] }; dirty.add(cur.r); restartBlink(); } break;
    case 'grid_scroll': if (a[0] === 1) gridScroll(a[1], a[2], a[3], a[4], a[5]); break;
    case 'mode_info_set': modes = a[1] || []; break;
    case 'mode_change': modeIdx = a[1]; dirty.add(cur.r); break;
    case 'flush': schedule(); break;
    default: break;
  }
}

function redraw(events) {
  for (const ev of events) {
    if (ev.length === 1) handle(ev[0], []);
    for (let i = 1; i < ev.length; i++) handle(ev[0], ev[i]);
  }
}

// ---- connection events ----
on('redraw', redraw);
on('open', () => {
  cols = rows = 0; attrs.clear(); resolved.clear();
  request('nvim_ui_attach', [want.c, want.r, { ext_linegrid: true, rgb: true, ext_tabline: true }]);
  attached = true;
});
on('close', () => { attached = false; });

// ---- keyboard input ----
const SPECIAL = {
  Enter: 'CR', Backspace: 'BS', Tab: 'Tab', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down',
  ArrowLeft: 'Left', ArrowRight: 'Right', Delete: 'Del', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert',
};
for (let i = 1; i <= 12; i++) SPECIAL['F' + i] = 'F' + i;
const mods = { ctrl: false, alt: false };
const modBtn = {};

function paintMods() { for (const m in modBtn) modBtn[m].classList.toggle('on', mods[m]); }
function clearMods() { mods.ctrl = mods.alt = false; paintMods(); }

const CHORD_NAMES = { Left: 'left', Right: 'right', Up: 'up', Down: 'down', CR: 'enter', Tab: 'tab', Del: 'delete', BS: 'backspace', Esc: 'escape', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown' };
// Lets the workbench take a shortcut (typed with the sticky Ctrl/Alt buttons) before it reaches Neovim.
function intercepted(shift, name) {
  if (!interceptor || !(mods.ctrl || mods.alt)) return false;
  const chord = (mods.ctrl ? 'ctrl+' : '') + (shift ? 'shift+' : '') + (mods.alt ? 'alt+' : '') + name;
  if (!interceptor(chord)) return false;
  clearMods();
  return true;
}

function key(name, shift) {
  if (intercepted(shift, CHORD_NAMES[name] || name.toLowerCase())) return;
  const p = (mods.ctrl ? 'C-' : '') + (mods.alt ? 'A-' : '') + (shift ? 'S-' : '');
  clearMods();
  keys('<' + p + name + '>');
}

function typeText(s) {
  let out = '';
  for (const c of s) {
    if (intercepted(false, c === ' ' ? 'space' : c.toLowerCase())) continue;
    if (mods.ctrl || mods.alt) {
      out += '<' + (mods.ctrl ? 'C-' : '') + (mods.alt ? 'A-' : '') + (c === '<' ? 'lt' : mods.ctrl ? c.toLowerCase() : c) + '>';
      clearMods();
    } else out += c === '<' ? '<lt>' : c;
  }
  if (out) keys(out);
}

// Hardware keyboards and IMEs that report real keys.
ta.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || e.key === 'Unidentified' || e.key === 'Process') return;
  const sp = SPECIAL[e.key];
  if (sp) {
    e.preventDefault();
    mods.ctrl = mods.ctrl || e.ctrlKey; mods.alt = mods.alt || e.altKey;
    key(sp, e.shiftKey);
  } else if ([...e.key].length === 1) {
    e.preventDefault();
    mods.ctrl = mods.ctrl || e.ctrlKey; mods.alt = mods.alt || e.altKey;
    typeText(e.key);
  }
});

// Soft keyboards: a zero-width sentinel makes Backspace observable, and composition is synced live.
const S = '\u200b';
let comp = false, sent = '';
function resetTa() { ta.value = S; try { ta.setSelectionRange(1, 1); } catch (e) { /* ignore */ } }
function sync() {
  const v = ta.value.startsWith(S) ? ta.value.slice(1) : ta.value;
  let i = 0;
  while (i < sent.length && i < v.length && sent[i] === v[i]) i++;
  if (sent.length - i > 0) keys('<BS>'.repeat(sent.length - i));
  if (v.length > i) typeText(v.slice(i));
  sent = v;
}
ta.addEventListener('compositionstart', () => { comp = true; sent = ''; });
ta.addEventListener('compositionend', () => { sync(); comp = false; sent = ''; resetTa(); });
ta.addEventListener('input', () => {
  if (comp) { sync(); return; }
  const v = ta.value;
  if (v === S) return;
  if (v.startsWith(S)) typeText(v.slice(1));
  else { keys('<BS>'); typeText(v); }
  resetTa();
});
ta.addEventListener('focus', () => { if (!comp) resetTa(); });
ta.addEventListener('paste', (e) => {
  const t = e.clipboardData && e.clipboardData.getData('text');
  if (t) { e.preventDefault(); notify('nvim_paste', [t, true, -1]); }
});

// ---- touch: tap = click, drag = scroll ----
function mouse(button, action, x, y) {
  const r = stage.getBoundingClientRect();
  const row = Math.max(0, Math.min(rows - 1, Math.floor((y - r.top) / ch)));
  const col = Math.max(0, Math.min(cols - 1, Math.floor((x - r.left) / cw)));
  notify('nvim_input_mouse', [button, action, '', 0, row, col]);
}
// Finger movement is multiplied so a short swipe moves a useful distance, and a flick keeps going (momentum).
// One wheel notch scrolls 3 lines in Neovim (the 'mousescroll' default).
const SCROLL_GAIN = 2.2;
let tp = null, scrollAcc = 0, fling = 0;
function scrollPx(px, x, y) {
  scrollAcc += px * SCROLL_GAIN;
  const step = ch * 3;
  let n = 0;
  while (Math.abs(scrollAcc) >= step && n < 8) {
    const up = scrollAcc > 0;
    mouse('wheel', up ? 'up' : 'down', x, y);
    scrollAcc -= up ? step : -step;
    n++;
  }
  if (n === 8) scrollAcc = 0;
  if (n && hooks.scrolled) hooks.scrolled();
}
function stopFling() { if (fling) { cancelAnimationFrame(fling); fling = 0; } }
function startFling(v, x, y) {
  // v: pixels per millisecond, the speed of the finger when it lifted
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(48, now - last); last = now;
    scrollPx(v * dt, x, y);
    v *= Math.pow(0.94, dt / 16);
    if (Math.abs(v) > 0.04) fling = requestAnimationFrame(frame); else fling = 0;
  };
  fling = requestAnimationFrame(frame);
}
stage.addEventListener('touchstart', (e) => {
  stopFling();
  const t = e.touches[0];
  tp = { x: t.clientX, y: t.clientY, ly: t.clientY, moved: false, long: false, t: Date.now(), samples: [[performance.now(), t.clientY]] };
  scrollAcc = 0;
  // Press and hold: put the cursor there and offer Paste, Copy, Cut and Select All.
  const press = tp;
  press.timer = setTimeout(() => {
    if (tp !== press || press.moved || !hooks.longPress) return;
    press.long = true;
    mouse('left', 'press', press.x, press.y);
    mouse('left', 'release', press.x, press.y);
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (err) { /* not supported */ }
    hooks.longPress(press.x, press.y);
  }, 550);
}, { passive: true });
stage.addEventListener('touchmove', (e) => {
  if (!tp) return;
  e.preventDefault();
  const t = e.touches[0];
  if (Math.abs(t.clientY - tp.y) > 10) { tp.moved = true; clearTimeout(tp.timer); }
  if (tp.moved) scrollPx(t.clientY - tp.ly, tp.x, tp.y);
  tp.ly = t.clientY;
  const now = performance.now();
  tp.samples.push([now, t.clientY]);
  while (tp.samples.length > 2 && now - tp.samples[0][0] > 100) tp.samples.shift();
}, { passive: false });
stage.addEventListener('touchend', (e) => {
  if (tp) clearTimeout(tp.timer);
  if (tp && tp.long) {
    if (e.cancelable) e.preventDefault();
  } else if (tp && !tp.moved && Date.now() - tp.t < 500) {
    mouse('left', 'press', tp.x, tp.y);
    mouse('left', 'release', tp.x, tp.y);
    // Without this the browser sends a mouse click next, which moves focus off the keyboard input and hides the keyboard.
    if (e.cancelable) e.preventDefault();
    ta.focus();
  } else if (tp && tp.moved && tp.samples.length > 1) {
    const f = tp.samples[0], l = tp.samples[tp.samples.length - 1];
    const v = (l[1] - f[1]) / Math.max(1, l[0] - f[0]);
    if (Math.abs(v) > 0.25 && performance.now() - l[0] < 80) startFling(v, tp.x, tp.y);
  }
  tp = null;
});
stage.addEventListener('touchcancel', () => { if (tp) clearTimeout(tp.timer); tp = null; });
// No system text menu or magnifier on the canvas: the editor shows its own menu on a long press.
stage.addEventListener('contextmenu', (e) => e.preventDefault());
// A mouse or pen: keep the keyboard input focused when the editor is clicked.
stage.addEventListener('mousedown', (e) => { e.preventDefault(); ta.focus(); });

// ---- extra keys row ----
const setFont = (n) => { if (hooks.fontStep) hooks.fontStep(n); };
const toggleKb = () => (document.activeElement === ta ? ta.blur() : ta.focus());
const BUTTONS = [
  ['Esc', () => key('Esc')], ['Tab', () => key('Tab')], ['Ctrl', null, 'ctrl'], ['Alt', null, 'alt'],
  ['←', () => key('Left')], ['↓', () => key('Down')], ['↑', () => key('Up')], ['→', () => key('Right')],
  ['⌫', () => key('BS')], ['↵', () => key('CR')],
  ['Term Esc', () => keys('<C-\\><C-n>')], ['Accept', () => keys('<M-l>')], ['Next tip', () => keys('<M-]>')],
  ...[...':/-_=(){}[]<>|\\~"\'`$#*&;!?@%+.,'].map((s) => [s, () => typeText(s)]),
  ['A−', () => setFont(-1)], ['A+', () => setFont(1)], ['⌨', toggleKb],
];
for (const [label, fn, mod] of BUTTONS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', () => { if (mod) { mods[mod] = !mods[mod]; paintMods(); } else fn(); });
  keysEl.append(b);
  if (mod) modBtn[mod] = b;
}

// ---- start ----
measure();
layout();
new ResizeObserver(layout).observe(stage);
window.addEventListener('resize', layout);
document.addEventListener('visibilitychange', () => { if (!document.hidden) connect(); });
resetTa();
connect();

// ---- called by the settings code ----
export function configureGrid(o) {
  let changed = false;
  if (o.fontPx && o.fontPx !== fontPx) { fontPx = o.fontPx; changed = true; }
  if (o.family !== undefined) { const f = (o.family || 'monospace') + FALLBACK; if (f !== family) { family = f; changed = true; } }
  if (o.lineHeight !== undefined && o.lineHeight !== lineHeight) { lineHeight = o.lineHeight; changed = true; }
  if (o.weight !== undefined && (o.weight !== weight || o.stroke !== stroke)) { weight = o.weight; stroke = o.stroke || 0; changed = true; }
  if (o.cursorStyle) cursorStyle = o.cursorStyle;
  if (o.cursorBlinking) { cursorBlinking = o.cursorBlinking; restartBlink(); }
  if (o.vscodeMode !== undefined) vscodeMode = o.vscodeMode;
  if (changed) { measure(); layout(); }
  dirty.add(cur.r);
  schedule();
}
export const setKeyInterceptor = (fn) => { interceptor = fn; };
export const focusEditor = () => ta.focus();
export const gridMetrics = () => ({ cw, ch });
export const fontPixels = () => fontPx;
