// The rendered preview, shared by the Preview panel, the editor preview window and the page for other browsers.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const extOf = (name) => (/\.([^./]+)$/.exec(name) || [0, ''])[1].toLowerCase();
export const canPreview = (name) => ['md', 'markdown', 'mmd', 'mermaid', 'html', 'htm', 'svg'].includes(extOf(name));
export const isHtml = (name) => ['html', 'htm', 'svg'].includes(extOf(name));

// Address of the folder a file is in, so that its images and style sheets load.
export function baseUrl(file, root, key) {
  const dir = file.startsWith(root + '/') ? file.slice(root.length + 1).split('/').slice(0, -1) : [];
  return location.origin + '/preview/' + key + '/' + dir.map(encodeURIComponent).join('/') + (dir.length ? '/' : '');
}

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
    'o.innerHTML=marked.parse(safe).replace(/<\\/?(meta|iframe|frame|object|embed|base)\\b[^>]*>/gi,"").replace(/@@M(\\d+)@@/g,(m,i)=>window.katex?katex.renderToString(math[i][0],{displayMode:math[i][1],throwOnError:false}):E(math[i][0]));' +
    'o.querySelectorAll("code.language-mermaid").forEach(c=>{const p=c.parentNode;p.className="mermaid";p.textContent=c.textContent;});}' +
    'if(window.mermaid){mermaid.initialize({startOnLoad:false,theme:"dark"});mermaid.run().catch(()=>{}).then(()=>scrollTo(0,' + (Number(run) || 0) + '));}else scrollTo(0,' + (Number(run) || 0) + ');}' +
    'addEventListener("click",e=>{const a=e.target.closest&&e.target.closest("a[href]");if(!a)return;const h=a.getAttribute("href");e.preventDefault();if(/^https?:/i.test(h))parent.postMessage({nv:"open",u:h},"*");});</' + 'script>';
}

// Android gives its native functions (clipboard and more) to every frame, sandboxed ones too.
export const inApp = () => !!window.Native;

// Keeps one sandboxed frame inside host, and the reading position when the text changes.
export function createPreview(host) {
  let frame = null, y = 0, last = '';
  const onMessage = (e) => {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.nv === 'scroll') y = e.data.y;
    if (e.data.nv === 'open' && /^https?:/i.test(e.data.u)) { if (window.Native && window.Native.openUrl) window.Native.openUrl(e.data.u); else window.open(e.data.u, '_blank', 'noopener'); }
  };
  window.addEventListener('message', onMessage);
  return {
    show(file, text, base, scripts) {
      if (file !== last) { y = 0; last = file; }
      const f = document.createElement('iframe');
      f.className = 'pframe';
      // Never allow-same-origin: the page being previewed must not reach the app or its token.
      f.setAttribute('sandbox', !isHtml(file) || (scripts && !inApp()) ? 'allow-scripts' : '');
      f.setAttribute('referrerpolicy', 'no-referrer');
      const nonce = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      f.srcdoc = frameDoc(extOf(file), text, base, nonce, y);
      host.innerHTML = '';
      host.append(f);
      frame = f;
    },
    clear() { frame = null; host.innerHTML = ''; },
    destroy() { window.removeEventListener('message', onMessage); },
  };
}
