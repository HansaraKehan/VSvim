// Preview, Data, API and Git Graph panels.
import { lua, api, token } from './rpc.js';
import { el, esc, btn, toast, fail, dialog, writeClip, popupMenu } from './util.js';
import { registerView } from './views.js';
import { parseCsv, csvSet, matches, compare, graphLanes } from './gridlogic.js';

export const PANELS = true;

const demo = () => window.NVGUI_DEMO || location.protocol === 'file:';
const note = (html) => el('div', 'empty', html);
const button = (label, fn, cls) => { const b = el('button', cls || 'tbtn', esc(label)); b.onclick = fn; return b; };
const select = (list, value) => { const s = el('select', 'xin', list.map((o) => '<option value="' + esc(o) + '">' + esc(o) + '</option>').join('')); if (value) s.value = value; return s; };
const input = (placeholder, value) => { const i = el('input', 'xin'); i.placeholder = placeholder; i.value = value || ''; i.autocomplete = 'off'; i.spellcheck = false; i.setAttribute('autocapitalize', 'off'); return i; };
const area = (placeholder, value) => { const t = el('textarea', 'xin'); t.placeholder = placeholder; t.value = value || ''; t.rows = 3; t.spellcheck = false; t.setAttribute('autocapitalize', 'off'); return t; };
function layout(ctx) {
  const bar = el('div', 'xbar'), main = el('div', 'xmain');
  const wrap = el('div', 'xview');
  wrap.append(bar, main);
  ctx.el.append(wrap);
  return { bar, main };
}
const BUF_INFO = "local b=vim.api.nvim_get_current_buf() return {b, vim.api.nvim_buf_get_name(b), vim.api.nvim_buf_get_changedtick(b)}";
const BUF_TEXT = "return table.concat(vim.api.nvim_buf_get_lines(..., 0, -1, false), '\\n')";
const BUF_SET = "local b,tick,text=... if vim.api.nvim_buf_get_changedtick(b)~=tick then return false end vim.api.nvim_buf_set_lines(b,0,-1,false,vim.split(text,'\\n',{plain=true})) return true";
const extOf = (name) => (/\.([^./]+)$/.exec(name) || [0, ''])[1].toLowerCase();

// ---- Data grid: sort, filter, resize columns, edit a cell ----
// o: { columns, rows: [[value]], edit(rowIndex, colIndex, text) or null, note }
function grid(host, o) {
  const st = host.gridState && host.gridState.key === o.columns.join('\u0001') ? host.gridState : { key: o.columns.join('\u0001'), sort: -1, dir: 1, filters: [], widths: [] };
  host.gridState = st;
  host.innerHTML = '';
  const table = el('table', 'grid'), cg = el('colgroup'), thead = el('thead'), tbody = el('tbody'), info = el('div', 'xnote');
  cg.append(el('col'));
  cg.lastChild.style.width = '44px';
  const hr = el('tr'), fr = el('tr', 'filters');
  hr.append(el('th', 'rn', '#'));
  fr.append(el('th', 'rn'));
  const width = () => { table.style.width = 44 + st.widths.reduce((a, b) => a + b, 0) + 'px'; };
  let limit = 500;
  function body() {
    let list = o.rows.map((r, i) => ({ r, i })).filter((x) => o.columns.every((c, k) => matches(x.r[k], st.filters[k])));
    if (st.sort >= 0) list.sort((a, b) => st.dir * compare(a.r[st.sort], b.r[st.sort]));
    tbody.innerHTML = '';
    for (const x of list.slice(0, limit)) {
      const tr = el('tr');
      tr.append(el('td', 'rn', String(x.i + 1)));
      o.columns.forEach((c, k) => {
        const v = x.r[k];
        const td = el('td', v === null ? 'nul' : '');
        td.textContent = v === null ? 'NULL' : v === undefined ? '' : String(v);
        let last = 0;
        td.onclick = () => {
          const now = Date.now();
          if (now - last < 450) edit(td, x, k);
          last = now;
        };
        tr.append(td);
      });
      tbody.append(tr);
    }
    info.textContent = list.length + ' of ' + o.rows.length + ' rows' + (list.length > limit ? ' (showing ' + limit + ', scroll for more)' : '') + (o.note ? ' · ' + o.note : '') + (o.edit ? ' · double tap a cell to edit' : ' · read only');
    return list.length;
  }
  function edit(td, x, k) {
    if (!o.edit || td.querySelector('input')) return;
    const old = x.r[k] === null || x.r[k] === undefined ? '' : String(x.r[k]);
    const i = input('', old);
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      if (save && i.value !== old) { try { await o.edit(x.i, k, i.value); return; } catch (e) { fail(e); } }
      body();
    };
    i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
    i.onblur = () => finish(true);
    td.textContent = '';
    td.append(i);
    i.focus();
  }
  o.columns.forEach((name, k) => {
    const col = el('col');
    st.widths[k] = st.widths[k] || 140;
    col.style.width = st.widths[k] + 'px';
    cg.append(col);
    const th = el('th');
    const label = el('span', 'hl', esc(name) + (st.sort === k ? (st.dir > 0 ? ' ▲' : ' ▼') : ''));
    label.onclick = () => {
      if (st.sort !== k) { st.sort = k; st.dir = 1; } else if (st.dir > 0) st.dir = -1; else st.sort = -1;
      hr.querySelectorAll('.hl').forEach((n, j) => { n.textContent = o.columns[j] + (st.sort === j ? (st.dir > 0 ? ' ▲' : ' ▼') : ''); });
      body();
    };
    const grip = el('i', 'rz');
    grip.onpointerdown = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const x0 = e.clientX, w0 = st.widths[k];
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove = (m) => { st.widths[k] = Math.max(50, w0 + m.clientX - x0); col.style.width = st.widths[k] + 'px'; width(); };
      grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; };
    };
    th.append(label, grip);
    hr.append(th);
    const f = input('filter', st.filters[k]);
    f.oninput = () => { st.filters[k] = f.value; body(); };
    f.onkeydown = (e) => e.stopPropagation();
    const pick = button('▾', (e) => {
      const values = [...new Set(o.rows.map((r) => String(r[k] === null || r[k] === undefined ? '' : r[k])))].sort(compare).slice(0, 40);
      const set = (v) => { st.filters[k] = v; f.value = v; body(); };
      popupMenu([{ label: '(all)', run: () => set('') }, '-'].concat(values.map((v) => ({ label: v || '(empty)', run: () => set('=' + v) }))), e.clientX, e.clientY);
    }, 'fpick');
    const fth = el('th');
    fth.append(f, pick);
    fr.append(fth);
  });
  thead.append(hr, fr);
  table.append(cg, thead, tbody);
  width();
  const scroll = el('div', 'gscroll');
  scroll.append(table);
  scroll.onscroll = () => { st.top = scroll.scrollTop; st.left = scroll.scrollLeft; if (scroll.scrollTop + scroll.clientHeight > scroll.scrollHeight - 80 && limit < o.rows.length) { limit += 500; body(); } };
  host.append(info, scroll);
  body();
  scroll.scrollTop = st.top || 0;
  scroll.scrollLeft = st.left || 0;
}

registerView({ id: 'table', title: 'Data', icon: 'table', kind: 'panel', create(ctx) {
  const { bar, main } = layout(ctx);
  if (demo()) { main.append(note('Open a .csv file or a SQLite database with the bridge running.')); return; }
  const src = select(['Current file (CSV/TSV)', 'SQLite database']);
  const path = input('database file, e.g. app.db'), tables = select([]), sql = area('SELECT * FROM …  (optional)');
  const writes = el('label', 'xchk', '<input type="checkbox"> allow changes');
  const host = el('div', 'dhost');
  let seen = '';
  async function csv(force) {
    const [b, name, tick] = await lua(BUF_INFO);
    const ext = extOf(name), key = b + ':' + tick;
    if (!force && key === seen) return;
    seen = key;
    if (!['csv', 'tsv', 'psv'].includes(ext)) { host.innerHTML = ''; host.gridState = null; host.append(note('Open a .csv or .tsv file in the editor, or choose SQLite database above.')); return; }
    const text = await lua(BUF_TEXT, [b]);
    if (text.length > 2e6) { host.innerHTML = ''; host.append(note('This file is over 2 MB. Put it in SQLite or edit it as text.')); return; }
    const delim = ext === 'tsv' ? '\t' : ext === 'psv' ? '|' : (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length ? ';' : ',');
    const rows = parseCsv(text, delim);
    if (!rows.length) { host.innerHTML = ''; host.append(note('The file is empty.')); return; }
    const cols = Math.max(...rows.map((r) => r.cells.length));
    const columns = Array.from({ length: cols }, (_, k) => (rows[0].cells[k] ? rows[0].cells[k].v : 'col ' + (k + 1)));
    const data = rows.slice(1);
    grid(host, { columns, rows: data.map((r) => columns.map((c, k) => (r.cells[k] ? r.cells[k].v : ''))), note: 'first line is the header, changes are not saved until you save the file',
      edit: async (i, k, v) => {
        if (!(await lua(BUF_SET, [b, tick, csvSet(text, data[i], k, v, delim)]))) toast('The file changed, try the edit again');
        await csv(true);
      } });
  }
  async function listTables() {
    const r = await api('/api/x/sqlite', { file: path.value, op: 'tables' });
    tables.innerHTML = r.tables.map((t) => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('');
    if (r.tables.length) await showTable(); else { host.innerHTML = ''; host.append(note('No tables in this database.')); }
  }
  async function showTable() {
    const table = tables.value, file = path.value;
    const r = await api('/api/x/sqlite', { file, op: 'query', table });
    grid(host, { columns: r.columns, rows: r.rows, note: r.more ? 'only the first 1000 rows are loaded' : '',
      edit: r.ids ? async (i, k, v) => { await api('/api/x/sqlite', { file, op: 'update', table, column: r.columns[k], rowid: r.ids[i], value: v }); await showTable(); } : null });
  }
  async function runSql() {
    if (!sql.value.trim()) return;
    const r = await api('/api/x/sqlite', { file: path.value, op: 'query', sql: sql.value, write: writes.firstChild.checked });
    if (!r.columns.length) { host.innerHTML = ''; host.append(note('Done. The statement returned no rows.')); return; }
    grid(host, { columns: r.columns, rows: r.rows, edit: null, note: r.more ? 'only the first 1000 rows are loaded' : '' });
  }
  const db = el('div', 'xcol');
  const r1 = el('div', 'xrow');
  r1.append(path, button('Open', () => listTables().catch(fail)), tables);
  const r2 = el('div', 'xrow');
  r2.append(sql, button('Run SQL', () => runSql().catch(fail)), writes);
  db.append(r1, r2);
  tables.onchange = () => showTable().catch(fail);
  bar.append(src, db);
  main.append(host);
  const isDb = () => src.value === 'SQLite database';
  src.onchange = () => { db.hidden = !isDb(); host.innerHTML = ''; host.gridState = null; seen = ''; ctx.draw(); };
  db.hidden = true;
  ctx.poll = 1200;
  let busy = false;
  ctx.draw = async () => {
    if (isDb() || busy || host.querySelector('td input')) return;
    busy = true;
    try { await csv(false); } catch (e) { seen = ''; } finally { busy = false; }
  };
} });

// ---- Preview: Markdown (with math and Mermaid), Mermaid, HTML and SVG ----
function frameDoc(ext, text, base, nonce, run) {
  const origin = location.origin;
  const json = JSON.stringify(text).replace(/</g, '\\u003c');
  const report = 'addEventListener("scroll",()=>parent.postMessage({nv:"scroll",y:scrollY},"*"));';
  if (ext === 'html' || ext === 'htm' || ext === 'svg') {
    const head = '<base href="' + esc(base) + '">';
    return /<head[^>]*>/i.test(text) ? text.replace(/<head[^>]*>/i, (m) => m + head) : head + text;
  }
  const csp = "default-src 'none'; script-src 'nonce-" + nonce + "' " + origin + "/lib/; style-src 'unsafe-inline' " + origin + '/lib/; font-src ' + origin + '/lib/ data:; img-src * data:';
  const lib = (f) => '<script nonce="' + nonce + '" src="' + origin + '/lib/' + f + '"></' + 'script>';
  return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="' + esc(base) + '">' +
    '<link rel="stylesheet" href="' + origin + '/lib/katex.css"><style>body{font:15px/1.6 system-ui,sans-serif;margin:12px;color:#ccc;background:#1f1f1f;word-wrap:break-word}a{color:#4daafc}pre,code{background:#2b2b2b;border-radius:4px;font-size:13px}pre{padding:10px;overflow:auto}code{padding:1px 4px}pre code{padding:0}table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid #444;padding:4px 10px}img,svg{max-width:100%}blockquote{border-left:3px solid #555;margin-left:0;padding-left:12px;color:#999}</style><div id="o"></div>' +
    lib('marked.js') + lib('katex.js') + lib('mermaid.js') +
    '<script nonce="' + nonce + '">' + report + 'const src=' + json + ',kind=' + JSON.stringify(ext) + ';const o=document.getElementById("o");' +
    'const E=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;");' +
    'if(!window.marked){o.textContent="The preview libraries are missing. Run npm install --omit=dev in the bridge folder.";}else{' +
    'if(kind==="mmd"||kind==="mermaid"){o.innerHTML="<pre class=mermaid>"+E(src)+"</pre>";}else{' +
    // Math is taken out before Markdown sees it, but never out of code.
    'const math=[];const safe=src.split(/(```[\\s\\S]*?```|`[^`\\n]*`)/).map((p,i)=>i%2?p:p.replace(/\\$\\$([\\s\\S]+?)\\$\\$|\\$(?!\\s)([^$\\n]+?)(?<!\\s)\\$(?!\\d)/g,(m,a,b)=>"@@M"+(math.push([a||b,!!a])-1)+"@@")).join("");' +
    'o.innerHTML=marked.parse(safe).replace(/@@M(\\d+)@@/g,(m,i)=>window.katex?katex.renderToString(math[i][0],{displayMode:math[i][1],throwOnError:false}):E(math[i][0]));' +
    'o.querySelectorAll("code.language-mermaid").forEach(c=>{const p=c.parentNode;p.className="mermaid";p.textContent=c.textContent;});}' +
    'if(window.mermaid){mermaid.initialize({startOnLoad:false,theme:"dark"});mermaid.run().catch(()=>{}).then(()=>scrollTo(0,' + (Number(run) || 0) + '));}else scrollTo(0,' + (Number(run) || 0) + ');}' +
    'addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("a[href]");if(!a)return;const h=a.getAttribute("href");e.preventDefault();if(/^https?:/i.test(h))parent.postMessage({nv:"open",u:h},"*");});</' + 'script>';
}

registerView({ id: 'preview', title: 'Preview', icon: 'open-preview', kind: 'panel', create(ctx) {
  const { bar, main } = layout(ctx);
  if (demo()) { main.append(note('Live preview of Markdown, Mermaid, HTML and SVG files needs the bridge.')); return; }
  const name = el('span', 'xnote');
  const js = el('label', 'xchk', '<input type="checkbox"> run scripts (HTML)');
  let frame = null, seen = '', scrollY = 0, last = '', key = null;
  const force = () => { seen = ''; ctx.draw(); };
  js.firstChild.onchange = force;
  bar.append(name, js, button('Reload', force));
  window.addEventListener('message', (e) => {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.nv === 'scroll') scrollY = e.data.y;
    if (e.data.nv === 'open' && /^https?:/i.test(e.data.u)) { if (window.Native && window.Native.openUrl) window.Native.openUrl(e.data.u); else window.open(e.data.u, '_blank', 'noopener'); }
  });
  let busy = false;
  ctx.poll = 900;
  ctx.draw = async () => {
    if (busy) return;
    busy = true;
    try {
      const [b, file, tick] = await lua(BUF_INFO);
      const id = b + ':' + tick;
      if (id === seen) return;
      const ext = extOf(file);
      if (!['md', 'markdown', 'mmd', 'mermaid', 'html', 'htm', 'svg'].includes(ext)) {
        seen = id; frame = null; name.textContent = '';
        main.innerHTML = '';
        main.append(note('Open a Markdown, Mermaid, HTML or SVG file to see it here. React and LaTeX documents are not supported (math inside Markdown is).'));
        return;
      }
      const text = await lua(BUF_TEXT, [b]);
      const info = await api('/api/x/previewkey');
      key = info.key;
      if (file !== last) { scrollY = 0; last = file; }
      const dir = file.startsWith(info.root + '/') ? file.slice(info.root.length + 1).split('/').slice(0, -1) : [];
      const base = location.origin + '/preview/' + key + '/' + dir.map(encodeURIComponent).join('/') + (dir.length ? '/' : '');
      const isHtml = ext === 'html' || ext === 'htm' || ext === 'svg';
      js.hidden = !isHtml;
      const f = el('iframe', 'pframe');
      // Never allow-same-origin: the page being previewed must not reach the app or its token.
      f.setAttribute('sandbox', !isHtml || js.firstChild.checked ? 'allow-scripts' : '');
      f.setAttribute('referrerpolicy', 'no-referrer');
      const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      f.srcdoc = frameDoc(ext, text, base, nonce, scrollY);
      main.innerHTML = '';
      main.append(f);
      frame = f;
      name.textContent = file.split('/').pop();
      seen = id;
    } catch (e) { seen = ''; } finally { busy = false; }
  };
} });

// ---- API client ----
const loadReq = () => { try { return JSON.parse(localStorage.getItem('nvgui.rest')) || {}; } catch (e) { return {}; } };
const saveReq = (v) => { try { localStorage.setItem('nvgui.rest', JSON.stringify(v)); } catch (e) { /* not kept */ } };
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

function jsonTree(value, name, depth) {
  const label = name === null ? '' : '<b>' + esc(name) + '</b>: ';
  if (value === null || typeof value !== 'object') return el('div', 'jv', label + '<span class="j-' + (value === null ? 'null' : typeof value) + '">' + esc(JSON.stringify(value)) + '</span>');
  const keys = Object.keys(value), list = Array.isArray(value);
  const d = el('details', 'jv');
  d.append(el('summary', '', label + (list ? '[ ' + keys.length + ' ]' : '{ ' + keys.length + ' }')));
  let filled = false;
  const fill = () => {
    if (filled || !d.open) return;
    filled = true;
    for (const k of keys.slice(0, 300)) d.append(jsonTree(value[k], k, depth + 1));
    if (keys.length > 300) d.append(el('div', 'xnote', (keys.length - 300) + ' more, see Raw'));
  };
  d.ontoggle = fill;
  d.open = depth < 2;
  fill();
  return d;
}

registerView({ id: 'rest', title: 'API', icon: 'globe', kind: 'panel', create(ctx) {
  const { bar, main } = layout(ctx);
  if (demo()) { main.append(note('Send HTTP requests with the bridge running.')); return; }
  const old = loadReq();
  const method = select(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'], old.method);
  const url = input('https://api.example.com/items', old.url);
  const auth = select(['No auth', 'Bearer token', 'Basic', 'API key header'], old.auth);
  const a1 = input(''), a2 = input('');
  const headers = area('Headers, one per line\nAccept: application/json', old.headers);
  const type = select(['No body', 'JSON', 'Text', 'Form (key=value lines)'], old.type);
  const bodyText = area('Body', old.body);
  const out = el('div', 'resp');
  const authFields = () => {
    const k = auth.value;
    a1.hidden = k === 'No auth'; a2.hidden = k !== 'Basic' && k !== 'API key header';
    a1.placeholder = k === 'Bearer token' ? 'token' : k === 'Basic' ? 'user name' : 'header name, e.g. X-API-Key';
    a2.placeholder = k === 'Basic' ? 'password' : 'key';
    a1.type = k === 'Bearer token' ? 'password' : 'text'; a2.type = 'password';
  };
  auth.onchange = () => { a1.value = ''; a2.value = ''; authFields(); };
  const showBody = () => { bodyText.hidden = type.value === 'No body'; };
  type.onchange = showBody;
  async function go() {
    const h = {};
    for (const line of headers.value.split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) h[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    if (auth.value === 'Bearer token') h.Authorization = 'Bearer ' + a1.value;
    if (auth.value === 'Basic') h.Authorization = 'Basic ' + b64(a1.value + ':' + a2.value);
    if (auth.value === 'API key header' && a1.value) h[a1.value] = a2.value;
    let body = '';
    const typed = Object.keys(h).some((k) => k.toLowerCase() === 'content-type');
    if (type.value === 'JSON') { body = bodyText.value; if (body) JSON.parse(body); if (!typed) h['Content-Type'] = 'application/json'; }
    if (type.value === 'Text') { body = bodyText.value; if (!typed) h['Content-Type'] = 'text/plain'; }
    if (type.value.startsWith('Form')) {
      body = new URLSearchParams(bodyText.value.split('\n').filter(Boolean).map((l) => { const i = l.indexOf('='); return i < 0 ? [l, ''] : [l.slice(0, i), l.slice(i + 1)]; })).toString();
      if (!typed) h['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    saveReq({ method: method.value, url: url.value, auth: auth.value, headers: headers.value, type: type.value, body: bodyText.value });
    out.innerHTML = '';
    out.append(note('Sending…'));
    let r;
    try { r = await api('/api/x/http', { method: method.value, url: url.value.trim(), headers: h, body }); } catch (e) { out.innerHTML = ''; out.append(note(esc(e.message))); return; }
    out.innerHTML = '';
    const top = el('div', 'xrow', '<b class="' + (r.status < 400 ? 'ok' : 'bad') + '">' + r.status + ' ' + esc(r.statusText) + '</b><span class="xnote">' + r.ms + ' ms · ' + r.size + ' bytes' + (r.truncated ? ' (cut at 2 MB)' : '') + '</span>');
    top.append(button('Copy body', async () => toast((await writeClip(r.body)) ? 'Copied' : 'Could not copy')));
    const hd = el('details', 'jv');
    hd.append(el('summary', '', 'Response headers'), el('pre', 'xsel', esc(Object.entries(r.headers).map(([k, v]) => k + ': ' + v).join('\n'))));
    out.append(top, hd);
    let parsed;
    try { parsed = JSON.parse(r.body); } catch (e) { parsed = undefined; }
    if (parsed !== undefined) out.append(jsonTree(parsed, null, 0));
    const raw = el('details', 'jv');
    raw.open = parsed === undefined;
    raw.append(el('summary', '', 'Raw'), el('pre', 'xsel', esc(r.body.slice(0, 200000))));
    out.append(raw);
  }
  const r1 = el('div', 'xrow');
  r1.append(method, url, button('Send', () => go().catch(fail)));
  const r2 = el('div', 'xrow');
  r2.append(auth, a1, a2, type);
  url.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') go().catch(fail); };
  const form = el('div', 'xcol xform');
  form.append(r1, r2, headers, bodyText);
  bar.remove();
  main.append(form, out);
  authFields();
  showBody();
} });

// ---- Git graph, commit actions and drag-and-drop interactive rebase ----
const COLORS = ['#4daafc', '#e5c07b', '#98c379', '#c678dd', '#e06c75', '#56b6c2'];
function laneSvg(g, width) {
  const W = 14, H = 44, x = (i) => 8 + i * W;
  const line = (a, y1, b, y2, c) => '<path d="M' + x(a) + ' ' + y1 + ' C' + x(a) + ' ' + (y1 + y2) / 2 + ' ' + x(b) + ' ' + (y1 + y2) / 2 + ' ' + x(b) + ' ' + y2 + '" stroke="' + COLORS[c % COLORS.length] + '" stroke-width="2" fill="none"/>';
  return '<svg width="' + (x(width - 1) + 9) + '" height="' + H + '">' + g.through.map((i) => line(i, 0, i, H, i)).join('') +
    g.top.map((i) => line(i, 0, g.lane, H / 2, i)).join('') + g.bottom.map((i) => line(g.lane, H / 2, i, H, i)).join('') +
    '<circle cx="' + x(g.lane) + '" cy="' + H / 2 + '" r="4.5" fill="' + COLORS[g.lane % COLORS.length] + '"/></svg>';
}

registerView({ id: 'graph', title: 'Git Graph', icon: 'git-commit', kind: 'panel', create(ctx) {
  const { bar, main } = layout(ctx);
  if (demo()) { main.append(note('The commit graph needs the bridge and a Git repository.')); return; }
  let rebasing = false;
  const act = async (path, body, done) => { await api(path, body); toast(done); rebasing = false; await ctx.draw(); };
  async function details(c, box) {
    if (box.childElementCount) { box.innerHTML = ''; return; }
    const r = await api('/api/x/show?hash=' + c.hash);
    const row = el('div', 'xrow');
    row.append(
      button('Copy hash', async () => toast((await writeClip(c.hash)) ? 'Copied' : 'Could not copy')),
      button('Checkout', async () => { if (await dialog({ title: 'Checkout ' + c.hash.slice(0, 7) + '?', text: 'You will be on a detached HEAD until you pick a branch.', ok: 'Checkout' })) act('/api/x/checkout', { hash: c.hash }, 'Checked out').catch(fail); }),
      button('Branch here', async () => { const name = await dialog({ title: 'New branch', input: true, ok: 'Create' }); if (name) act('/api/x/branch', { hash: c.hash, name }, 'Branch created').catch(fail); }),
      button('Rebase from here…', () => startRebase(c.hash).catch(fail)),
    );
    box.append(row, el('pre', 'xsel', esc(r.text)));
  }
  async function startRebase(from) {
    const r = await api('/api/x/rebase?from=' + from);
    rebasing = true;
    const todo = r.commits.map((c) => Object.assign({ action: 'pick' }, c));
    const list = el('div', 'rlist');
    const draw = () => {
      list.innerHTML = '';
      todo.forEach((t) => {
        const row = el('div', 'ritem' + (t.action === 'drop' ? ' drop' : ''));
        const grip = el('i', 'codicon codicon-gripper rgrip');
        const s = select(['pick', 'squash', 'fixup', 'drop'], t.action);
        s.onchange = () => { t.action = s.value; row.classList.toggle('drop', t.action === 'drop'); };
        row.append(grip, s, el('code', '', t.hash.slice(0, 7)), el('span', 'rs', esc(t.subject)));
        grip.onpointerdown = (e) => {
          e.preventDefault();
          grip.setPointerCapture(e.pointerId);
          row.classList.add('drag');
          grip.onpointermove = (m) => {
            for (const other of list.children) {
              if (other === row) continue;
              const b = other.getBoundingClientRect();
              if (m.clientY > b.top && m.clientY < b.bottom) {
                // Move the neighbour, not the dragged row, so the finger's pointer capture is kept.
                const after = row.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING;
                list.insertBefore(other, after ? row : row.nextSibling);
                break;
              }
            }
          };
          grip.onpointerup = grip.onpointercancel = () => {
            grip.onpointermove = null;
            const order = [...list.children].map((n) => n.todo);
            todo.splice(0, todo.length, ...order);
            draw();
          };
        };
        row.todo = t;
        list.append(row);
      });
    };
    draw();
    bar.innerHTML = '';
    bar.append(el('b', '', 'Interactive rebase'), el('span', 'xnote', 'oldest first, drag to reorder'),
      button('Apply', async () => {
        if (!(await dialog({ title: 'Rewrite ' + todo.length + ' commits?', text: 'Commits already pushed will need a force push. To undo: git reset --keep ' + r.head.slice(0, 10), ok: 'Rebase' }))) return;
        act('/api/x/rebase', { from, head: r.head, todo: todo.map((t) => ({ hash: t.hash, action: t.action })) }, 'Rebased. Undo: git reset --keep ' + r.head.slice(0, 10)).catch(fail);
      }),
      button('Cancel', () => { rebasing = false; ctx.draw(); }));
    main.innerHTML = '';
    main.append(list);
  }
  ctx.draw = async () => {
    if (rebasing) return;
    bar.innerHTML = '';
    bar.append(el('span', 'xnote', 'Tap a commit for its changes and actions'), button('Refresh', () => ctx.draw()));
    let r;
    try { r = await api('/api/x/graph'); } catch (e) { main.innerHTML = ''; main.append(note(esc(e.message))); return; }
    const lanes = graphLanes(r.commits), width = Math.max(1, ...lanes.map((g) => g.width));
    main.innerHTML = '';
    if (!r.commits.length) main.append(note('No commits yet.'));
    r.commits.forEach((c, i) => {
      const row = el('div', 'gc' + (c.hash === r.head ? ' head' : ''), laneSvg(lanes[i], width) +
        '<div class="gt"><div>' + c.refs.map((x) => '<span class="ref">' + esc(x) + '</span>').join('') + esc(c.subject) + '</div><small>' + c.hash.slice(0, 7) + ' · ' + esc(c.author) + ' · ' + esc(c.when) + '</small></div>');
      const box = el('div', 'gd');
      row.onclick = () => details(c, box).catch(fail);
      main.append(row, box);
    });
  };
} });
