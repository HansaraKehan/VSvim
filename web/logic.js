// Pure helpers (no DOM) so they can be unit tested.
import { decodeOne } from './msgpack.js';

// Neovim sends buffer handles as msgpack ext values.
export const handleId = (x) => (x && typeof x === 'object' && x.ext !== undefined ? decodeOne(x.data) : x);

// tabline_update args: [curtab, tabs, curbuf, buffers]
export function tabsFrom(a) {
  return {
    cur: handleId(a[2]),
    bufs: (a[3] || []).map((b) => ({ id: handleId(b.buffer), name: b.name || '' })),
  };
}

export const baseName = (p) => (p ? p.split('/').filter(Boolean).pop() || p : 'untitled');

// Splits `git status` entries into the two lists VS Code shows.
export function groupGit(files) {
  const staged = [], changes = [];
  for (const f of files) {
    if (f.x !== ' ' && f.x !== '?' && f.x !== '!') staged.push({ path: f.path, s: f.x });
    if (f.y !== ' ' && f.y !== '!') changes.push({ path: f.path, s: f.y === '?' ? 'U' : f.y });
  }
  return { staged, changes };
}

export function filterActions(list, q) {
  const w = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length) return list;
  return list.filter((a) => {
    const t = (a.title + ' ' + a.description).toLowerCase();
    return w.every((x) => t.includes(x));
  });
}

export const SEVERITY = { 1: ['error', 'Error'], 2: ['warning', 'Warning'], 3: ['info', 'Info'], 4: ['lightbulb', 'Hint'] };

// Subsequence match for quick open and the command palette; higher is better, -1 means no match.
export function fuzzy(query, text) {
  const q = String(query).toLowerCase(), t = String(text).toLowerCase();
  if (!q) return 0;
  let score = 0, ti = 0, run = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const at = t.indexOf(q[qi], ti);
    if (at < 0) return -1;
    run = at === ti && qi > 0 ? run + 1 : 0;
    score += 1 + run * 2 + (at === 0 || /[\s/_.\-:]/.test(t[at - 1]) ? 3 : 0);
    ti = at + 1;
  }
  return score - Math.min(5, t.length / 40);
}

// "editor.cursorSurroundingLines" -> "Editor: Cursor Surrounding Lines"
export function prettyKey(key) {
  const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
  const parts = key.split('.');
  return words(parts[0]) + (parts.length > 1 ? ': ' + parts.slice(1).map(words).join(' ') : '');
}

const LANGS = {
  python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', javascriptreact: 'JavaScript React', typescriptreact: 'TypeScript React',
  lua: 'Lua', c: 'C', cpp: 'C++', rust: 'Rust', go: 'Go', java: 'Java', sh: 'Shell Script', bash: 'Shell Script', json: 'JSON', jsonc: 'JSON with Comments',
  markdown: 'Markdown', html: 'HTML', css: 'CSS', scss: 'SCSS', yaml: 'YAML', toml: 'TOML', vim: 'Vim Script', text: 'Plain Text', '': 'Plain Text',
};
export const languageName = (ft) => LANGS[ft] || ft.charAt(0).toUpperCase() + ft.slice(1);

// Path of a buffer relative to the project root, as breadcrumb segments.
export function crumbs(name, root) {
  if (!name) return [];
  const rel = root && name.startsWith(root + '/') ? name.slice(root.length + 1) : name;
  return rel.split('/').filter(Boolean);
}
