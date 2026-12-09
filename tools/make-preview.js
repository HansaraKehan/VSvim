#!/usr/bin/env node
'use strict';
// Builds web/preview.html: one self-contained file (no server, no modules) that runs the interface
// against a fake editor, so it can be opened straight from the phone's file manager or a browser.
// Usage: node tools/make-preview.js [output.html]
const fs = require('fs');
const path = require('path');

const web = path.join(__dirname, '..', 'web');
const out = process.argv[2] || path.join(web, 'preview.html');
// Modules in dependency order, starting from the entry point (ui.js).
const importRe = /^import (?:\{[^}]*\}|\* as \w+) from '\.\/([\w-]+)\.js';/gm;
const order = [];
(function visit(name) {
  if (order.includes(name)) return;
  const src = fs.readFileSync(path.join(web, name + '.js'), 'utf8');
  for (const m of src.matchAll(importRe)) visit(m[1]);
  if (!order.includes(name)) order.push(name);
})('ui');

let code = 'window.NVGUI_DEMO = true;\nconst __mods = {};\n';
for (const name of order) {
  let src = fs.readFileSync(path.join(web, name + '.js'), 'utf8');
  const exported = [];
  src = src.replace(/^import \{([^}]*)\} from '\.\/([\w-]+)\.js';.*$/gm, (m, names, mod) =>
    'const {' + names.replace(/\s+as\s+/g, ': ') + '} = __mods[' + JSON.stringify(mod) + '];');
  src = src.replace(/^import \* as (\w+) from '\.\/([\w-]+)\.js';.*$/gm, (m, id, mod) =>
    'const ' + id + ' = __mods[' + JSON.stringify(mod) + '];');
  src = src.replace(/^export (async function|function|const|let|class) ([\w$]+)/gm, (m, kind, id) => {
    exported.push(id);
    return kind + ' ' + id;
  });
  code += '__mods[' + JSON.stringify(name) + '] = (function () {\n\'use strict\';\n' + src +
    '\nreturn { ' + exported.join(', ') + ' };\n})();\n';
}
code = code.replace(/<\/script/gi, '<\\/script');

let html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
html = html.replace('<link rel="stylesheet" href="/codicon/codicon.css">',
  '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@vscode/codicons/dist/codicon.css">');
html = html.replace(/<script type="module" src="[^"]+"><\/script>\s*/g, '');
html = html.replace(/<link[^>]*\/xterm\/[^>]*>\s*/g, '').replace(/<script src="\/xterm\/[^"]*"><\/script>\s*/g, '');
html = html.replace('</body>', () => '<script>\n' + code + '</script>\n</body>'); // function form: the code contains $ characters
fs.writeFileSync(out, html);
console.log('Wrote ' + out + ' (' + Math.round(html.length / 1024) + ' KB)');
