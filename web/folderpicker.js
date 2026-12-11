// The Open Folder dialog: browse folders on the backend (Termux home and, once allowed, the phone's storage) and pick one.
import { $, esc, ic } from './util.js';
import { api } from './rpc.js';

// Resolves with the chosen absolute path, or null when cancelled.
export function pickFolder(start) {
  return new Promise((resolve) => {
    const m = $('modal');
    let cur = start || '', data = null, asked = false, timer = 0, gone = false;
    m.innerHTML = '<div class="box"><div class="bt">Open Folder</div>' +
      '<div class="fp-path"><input id="fp-in" autocomplete="off" autocapitalize="off" spellcheck="false"><button id="fp-go">Go</button></div>' +
      '<div class="fp-chips" id="fp-chips"></div><div id="fp-warn"></div><div class="fp-list" id="fp-list"></div>' +
      '<div class="br"><button id="fp-cancel">Cancel</button><button id="fp-ok" class="pri">Open this folder</button></div></div>';
    m.classList.add('show');
    const done = (v) => { gone = true; clearInterval(timer); m.classList.remove('show'); m.innerHTML = ''; resolve(v); };
    $('fp-cancel').onclick = () => done(null);
    $('fp-ok').onclick = () => { if (data && !data.error) done(data.path); };
    $('fp-go').onclick = () => load($('fp-in').value.trim());
    $('fp-in').addEventListener('keydown', (e) => { if (e.key === 'Enter') load($('fp-in').value.trim()); if (e.key === 'Escape') done(null); });

    // Asks Termux to allow access to the phone's files. In the app this opens Termux and runs termux-setup-storage.
    function askStorage() {
      asked = true;
      if (window.Native && window.Native.grantStorage) {
        try { window.Native.grantStorage(); } catch (e) { /* shown below */ }
      }
      // Check again every two seconds, so the list fills in as soon as the permission is granted.
      clearInterval(timer);
      timer = setInterval(() => { if (!gone) load(cur, true); }, 2000);
    }

    function draw() {
      const chips = $('fp-chips'), warn = $('fp-warn'), list = $('fp-list');
      chips.innerHTML = '';
      for (const s of data.shortcuts || []) {
        const b = document.createElement('button');
        b.textContent = s.label; b.onclick = () => load(s.path);
        chips.append(b);
      }
      warn.innerHTML = '';
      if (data.storage === 'denied') {
        const hasNative = !!(window.Native && window.Native.grantStorage);
        warn.className = 'fp-warn';
        warn.innerHTML = esc(hasNative
          ? (asked ? 'Waiting for permission. In Termux, tap Allow on the "files and media" dialog, then come back here. This list updates by itself.' : 'Termux needs permission to see your phone\'s files.')
          : 'Termux cannot see your phone\'s files yet. In Termux run: termux-setup-storage, and tap Allow.');
        if (hasNative) {
          const b = document.createElement('button');
          b.textContent = asked ? 'Ask again' : 'Allow access to phone files';
          b.onclick = askStorage;
          warn.append(document.createElement('br'), b);
        }
        if (hasNative && !asked) askStorage();
      }
      if (data.storage === 'ok' && asked) { asked = false; clearInterval(timer); }
      list.innerHTML = '';
      const row = (icon, label, path) => {
        const b = document.createElement('button');
        b.className = 'fp-row'; b.innerHTML = ic(icon) + '<span>' + esc(label) + '</span>';
        b.onclick = () => load(path);
        list.append(b);
      };
      if (data.parent) row('arrow-up', '..', data.parent);
      if (data.error) {
        const d = document.createElement('div');
        d.className = 'fp-msg';
        d.textContent = data.error === 'denied' ? 'This folder cannot be read. Termux has no permission for it.' : data.error === 'missing' ? 'This folder does not exist.' : data.error;
        list.append(d);
      } else if (!data.dirs.length) {
        const d = document.createElement('div');
        d.className = 'fp-msg'; d.textContent = 'No folders here. You can still open this one.';
        list.append(d);
      }
      for (const n of data.dirs || []) row('folder', n, (data.path === '/' ? '' : data.path) + '/' + n);
      $('fp-ok').disabled = !!data.error;
    }

    async function load(p, quiet) {
      try {
        const r = await api('/api/dirs?path=' + encodeURIComponent(p || ''));
        if (gone) return;
        data = r; cur = r.path; $('fp-in').value = r.path;
        draw();
      } catch (e) {
        if (!quiet && !gone) { $('fp-list').innerHTML = ''; const d = document.createElement('div'); d.className = 'fp-msg'; d.textContent = e.message; $('fp-list').append(d); }
      }
    }
    load(cur);
  });
}
