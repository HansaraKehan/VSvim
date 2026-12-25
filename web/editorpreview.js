// Draws the preview over each Neovim window that holds a preview buffer, and opens previews.
import { lua, api } from './rpc.js';
import { el, $, btn, toast, fail, writeClip } from './util.js';
import { createPreview, baseUrl, canPreview, isHtml, inApp } from './previewdoc.js';

const panes = new Map();
let busy = false;

const externalUrl = (file, info) => location.origin + '/external.html#key=' + info.key + '&file=' + encodeURIComponent(file.slice(info.root.length + 1));

async function openInBrowser(file) {
  const info = await api('/api/x/previewkey');
  if (!file.startsWith(info.root + '/')) return toast('Only files inside the open folder can be shown in a browser');
  const url = externalUrl(file, info);
  const copied = await writeClip(url);
  if (window.Native && window.Native.openUrl) window.Native.openUrl(url); else window.open(url, '_blank', 'noopener');
  toast((copied ? 'Link copied for other browsers. ' : '') + 'The browser shows the saved file.');
}

// mode: 'here' (in this window), 'side' (split to the right) or 'browser'. buf 0 means the current file.
export async function preview(mode, buf) {
  try {
    const file = await lua("local b=... if b==0 then b=vim.api.nvim_get_current_buf() end b=vim.b[b].nvgui_preview or b return vim.api.nvim_buf_get_name(b)", [buf || 0]);
    if (!canPreview(file)) return toast('Preview works for saved Markdown, Mermaid, HTML and SVG files');
    if (mode === 'browser') return await openInBrowser(file);
    await lua("local b,s=... return require('nvgui.preview').open(b,s)", [buf || 0, mode === 'side']);
    setTimeout(() => syncPreviews(), 150);
  } catch (e) { fail(e); }
}

function pane(win) {
  const box = el('div', 'pvpane'), bar = el('div', 'pvbar'), host = el('div', 'phost');
  const p = { box, host, view: createPreview(host), seen: '', scripts: false, file: '' };
  p.js = btn('debug-start', 'Run scripts in this page', () => { if (inApp()) return openInBrowser(p.file).catch(fail); p.scripts = !p.scripts; p.js.classList.toggle('on', p.scripts); p.seen = ''; syncPreviews(); });
  bar.append(p.js, btn('link-external', 'Open in browser', () => openInBrowser(p.file).catch(fail)), btn('refresh', 'Reload', () => { p.seen = ''; syncPreviews(); }));
  box.append(bar, host);
  for (const ev of ['touchstart', 'touchmove', 'touchend', 'mousedown', 'wheel']) box.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  $('pvlayer').append(box);
  panes.set(win, p);
  return p;
}

export async function syncPreviews(metrics) {
  if (metrics) syncPreviews.metrics = metrics;
  if (busy || !syncPreviews.metrics) return;
  busy = true;
  try {
    const list = await lua("return require('nvgui.preview').info()");
    const wins = Array.isArray(list) ? list : [];
    const m = syncPreviews.metrics();
    const live = new Set();
    for (const [win, row, col, width, height, src, file, tick] of wins) {
      live.add(win);
      const p = panes.get(win) || pane(win);
      Object.assign(p.box.style, { left: col * m.cw + 'px', top: row * m.ch + 'px', width: width * m.cw + 'px', height: height * m.ch + 'px' });
      const id = src + ':' + tick + ':' + p.scripts;
      if (id === p.seen) continue;
      const text = await lua("return table.concat(vim.api.nvim_buf_get_lines(..., 0, -1, false), '\\n')", [src]);
      const info = await api('/api/x/previewkey');
      p.file = file;
      p.js.hidden = !isHtml(file);
      p.view.show(file, text, baseUrl(file, info.root, info.key), p.scripts);
      p.seen = id;
    }
    for (const [win, p] of panes) if (!live.has(win)) { p.view.destroy(); p.box.remove(); panes.delete(win); }
  } catch (e) { /* editor busy */ } finally { busy = false; }
}
