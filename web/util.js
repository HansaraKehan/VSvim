// Small DOM helpers shared by every part of the interface.
export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (n, cls) => '<i class="codicon codicon-' + n + (cls ? ' ' + cls : '') + '"></i>';
export function btn(icon, label, fn) {
  const b = document.createElement('button');
  b.innerHTML = ic(icon);
  b.setAttribute('aria-label', label);
  b.title = label;
  b.onclick = fn;
  return b;
}
export function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

let toastTimer = 0;
export function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
export const fail = (e) => toast((e && e.message) || String(e));

// o: { title, text, input, placeholder, value, ok, buttons: [{ label, value }] } -> resolves with the value, or null.
export function dialog(o) {
  return new Promise((resolve) => {
    const m = $('modal');
    const buttons = o.buttons || [{ label: 'Cancel', value: null }, { label: o.ok || 'OK', value: true, primary: true }];
    m.innerHTML = '<div class="box"><div class="bt">' + esc(o.title) + '</div>' +
      (o.text ? '<div class="bx">' + esc(o.text) + '</div>' : '') +
      (o.input ? '<input id="dlg-in" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + esc(o.placeholder || '') + '" value="' + esc(o.value || '') + '">' : '') +
      '<div class="br">' + buttons.map((b, i) => '<button data-i="' + i + '" class="' + (b.primary ? 'pri' : '') + '">' + esc(b.label) + '</button>').join('') + '</div></div>';
    m.classList.add('show');
    const done = (v) => { m.classList.remove('show'); m.innerHTML = ''; resolve(v); };
    m.querySelectorAll('button').forEach((b) => {
      b.onclick = () => { const x = buttons[Number(b.dataset.i)]; done(o.input && x.value === true ? $('dlg-in').value : x.value); };
    });
    if (o.input) {
      const i = $('dlg-in');
      i.focus();
      i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { const p = buttons.findIndex((b) => b.primary); if (p >= 0) done(i.value); }
        if (e.key === 'Escape') done(null);
      });
    }
  });
}

// A small popup menu at (x, y). items: [{ label, run, checked, disabled, hint, sub }] or '-' for a divider.
export function popupMenu(items, x, y, isSub) {
  if (!isSub) closePopup();
  const p = el('div', 'popup' + (isSub ? ' sub' : ''));
  for (const it of items) {
    if (it === '-') { p.append(el('div', 'pdiv')); continue; }
    const row = el('div', 'pitem' + (it.disabled ? ' off' : ''),
      '<span class="pchk">' + (it.checked ? '<i class="codicon codicon-check"></i>' : '') + '</span><span class="plab">' + esc(it.label) + '</span>' +
      (it.hint ? '<span class="phint">' + esc(it.hint) + '</span>' : '') + (it.sub ? '<i class="codicon codicon-chevron-right"></i>' : ''));
    if (!it.disabled) {
      row.onclick = (e) => {
        e.stopPropagation();
        if (it.sub) {
          document.querySelectorAll('.popup.sub').forEach((n) => n.remove());
          const r = row.getBoundingClientRect();
          popupMenu(it.sub, r.right - 4, r.top, true);
        } else { closePopup(); if (it.run) it.run(); }
      };
    }
    p.append(row);
  }
  $('layer').append(p);
  const w = Math.min(300, window.innerWidth - 8);
  p.style.left = Math.max(4, Math.min(x, window.innerWidth - w - 4)) + 'px';
  p.style.top = Math.max(4, Math.min(y, window.innerHeight - 60)) + 'px';
  p.style.maxHeight = (window.innerHeight - 16) + 'px';
  return p;
}
export function closePopup() {
  document.querySelectorAll('.popup').forEach((n) => n.remove());
}

export async function writeClip(text) {
  // The Android app copies through the system clipboard directly. Browsers block that API in a web view.
  try { if (window.Native && window.Native.copy) { window.Native.copy(text); return true; } } catch (e) { /* fall back below */ }
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall back below */ }
  try {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch (e) { return false; }
}
