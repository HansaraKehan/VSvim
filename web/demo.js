// A tiny fake Neovim and bridge so the whole interface can run without a backend (preview mode).
const KW1 = new Set(['def', 'class', 'None', 'True', 'False', 'lambda', 'in', 'not', 'and', 'or', 'as', 'pass', 'is', 'async', 'await']);
const KW2 = new Set(['if', 'elif', 'else', 'for', 'while', 'return', 'import', 'from', 'try', 'except', 'finally', 'with', 'raise', 'yield', 'break', 'continue']);

const MAIN = [
  '"""Small demo for the Nvim GUI preview."""',
  'import json',
  'from dataclasses import dataclass',
  '',
  '',
  '@dataclass',
  'class Task:',
  '    title: str',
  '    done: bool = False',
  '',
  '',
  'def load_tasks(path):',
  '    with open(path) as f:',
  '        raw = json.load(f)',
  '    return [Task(**item) for item in raw]',
  '',
  '',
  'def summary(tasks):',
  '    finished = sum(1 for t in tasks if t.done)',
  '    # Count how many tasks are still open',
  '    open_count = len(tasks) - finished',
  '    return f"{finished} done, {open_count} open"',
  '',
  '',
  'if __name__ == "__main__":',
  '    tasks = load_tasks("tasks.json")',
  '    print(summary(tasks))',
];
const UTILS = [
  'def slugify(text):',
  '    """Turn a title into a url friendly name."""',
  '    return "-".join(text.lower().split())',
  '',
  '',
  'def clamp(value, low, high):',
  '    return max(low, min(high, value))',
];
const README = ['# Demo project', '', 'This is sample content shown in **preview mode**.', 'Nothing here is saved.', '', 'Try tapping the menu button, the tabs and the ⋯ button.'];
const TASKS = ['[', '  { "title": "Write code", "done": true },', '  { "title": "Test the app", "done": false },', '  { "title": "Ship it", "done": 0 }', ']'];
const FILES = { 'main.py': ['python', MAIN], 'utils.py': ['python', UTILS], 'README.md': ['markdown', README], 'tasks.json': ['json', TASKS] };

function hlFor(line, ft) {
  const h = new Array(line.length).fill(0);
  if (ft === 'markdown') {
    if (/^#/.test(line)) h.fill(1);
    line.replace(/\*\*[^*]*\*\*|`[^`]*`/g, (m, i) => { h.fill(3, i, i + m.length); return m; });
    return h;
  }
  if (ft === 'json') {
    line.replace(/"[^"]*"(?=\s*:)/g, (m, i) => { h.fill(7, i, i + m.length); return m; });
    line.replace(/:\s*("[^"]*")/g, (m, s, i) => { const j = i + m.indexOf(s); h.fill(3, j, j + s.length); return m; });
    line.replace(/\b(true|false|null)\b/g, (m, w, i) => { h.fill(1, i, i + m.length); return m; });
    line.replace(/\b\d+\b/g, (m, i) => { if (!h[i]) h.fill(4, i, i + m.length); return m; });
    return h;
  }
  if (line.trim().startsWith('"""')) { h.fill(3); return h; }
  const re = /(#.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  let m, prev = '';
  while ((m = re.exec(line))) {
    const i = m.index, n = m[0].length;
    if (m[1]) h.fill(5, i, i + n);
    else if (m[2]) h.fill(3, i, i + n);
    else if (m[3]) h.fill(4, i, i + n);
    else {
      const w = m[4];
      if (KW2.has(w)) h.fill(2, i, i + n);
      else if (KW1.has(w)) h.fill(1, i, i + n);
      else if (prev === 'def') h.fill(6, i, i + n);
      else if (prev === 'class') h.fill(7, i, i + n);
      else if (line[i + n] === '(') h.fill(6, i, i + n);
      prev = w;
      continue;
    }
    prev = '';
  }
  return h;
}

const base = (p) => p.split('/').pop();

export function createDemo(host) {
  let cols = 60, rows = 30, mode = 'normal', top = 0, cy = 0, cx = 0, pending = '', msg = '';
  let nextId = 4, cur = 1;
  const bufs = [1, 2, 3].map((id, i) => {
    const name = ['main.py', 'utils.py', 'README.md'][i];
    return { id, name: '/demo/' + name, ft: FILES[name][0], lines: FILES[name][1].slice(), mod: false };
  });
  const dbg = { status: 'idle', line: -1, out: [], bps: [] };
  let git = [{ path: 'main.py', x: ' ', y: 'M' }, { path: 'notes.txt', x: '?', y: '?' }, { path: 'README.md', x: 'M', y: ' ' }];
  let branchDirty = true;
  const tools = [
    ['git', 'Basics', 'Git', 'Needed for Source Control and downloading plugins', true],
    ['lsp-python', 'Language servers', 'Python', 'Completion, errors and hover for Python (Pyright)', true],
    ['lsp-ts', 'Language servers', 'JavaScript and TypeScript', 'Completion, errors and hover for JS and TS', false],
    ['lsp-c', 'Language servers', 'C and C++', 'Completion and errors for C and C++ (clangd)', false],
    ['dbg-core', 'Debugging', 'Debugger core', 'Breakpoints, stepping and variables (nvim-dap)', false],
    ['dbg-python', 'Debugging', 'Python debugger', 'Lets you debug Python files (debugpy)', false],
    ['ai-copilot', 'AI', 'Copilot suggestions', 'Inline code suggestions as you type (needs a Copilot plan)', false],
    ['ai-claude', 'AI', 'Claude Code', 'Install it yourself, then use "Open Claude Code" from the commands', false],
  ].map((t) => ({ id: t[0], group: t[1], title: t[2], description: t[3], installed: t[4], manual: t[0] === 'ai-claude', state: 'idle', tail: [] }));

  const buf = () => bufs.find((b) => b.id === cur) || bufs[0];
  const GUTTER = 4;

  function cells(text, hlOf) {
    const out = [];
    let prev = -1;
    const n = Math.min(text.length, cols);
    for (let i = 0; i < n; i++) {
      const hl = hlOf(i);
      out.push(hl === prev ? [text[i]] : [text[i], hl]);
      prev = hl;
    }
    if (n < cols) out.push([' ', 0, cols - n]);
    return out;
  }

  function drawAll() {
    const b = buf(), lines = [];
    const visible = rows - 1;
    for (let r = 0; r < visible; r++) {
      const n = top + r;
      let text = '', hls = [];
      if (n < b.lines.length) {
        const num = String(n + 1).padStart(GUTTER - 1, ' ') + ' ';
        const line = b.lines[n].slice(0, Math.max(0, cols - GUTTER));
        const h = hlFor(line, b.ft);
        text = num + line;
        hls = new Array(GUTTER).fill(n === cy ? 9 : 8).concat(h);
        if (dbg.bps.includes(n)) { text = '●' + text.slice(1); hls[0] = 10; }
        if (dbg.status === 'paused' && dbg.line === n) { text = '▶' + text.slice(1); hls[0] = 11; }
      } else { text = '~'; hls = [8]; }
      lines.push([1, r, 0, cells(text, (i) => hls[i] || 0), false]);
    }
    lines.push([1, rows - 1, 0, cells(msg, () => 0), false]);
    const col = Math.min(cx, Math.max(0, (b.lines[cy] || '').length - (mode === 'insert' ? 0 : 1)));
    host.redraw([['grid_line'].concat(lines), ['grid_cursor_goto', [1, cy - top, GUTTER + col]], ['flush', []]]);
  }

  function tabs() {
    host.redraw([['tabline_update', [1, [], cur, bufs.map((b) => ({ buffer: b.id, name: b.name }))]]]);
  }
  function setMode(m) {
    mode = m;
    host.redraw([['mode_change', [m, m === 'insert' ? 1 : 0]]]);
  }
  function scrollIntoView() {
    const visible = rows - 1;
    if (cy < top) top = cy;
    if (cy >= top + visible) top = cy - visible + 1;
  }
  function clamp() {
    const b = buf();
    cy = Math.max(0, Math.min(b.lines.length - 1, cy));
    const max = (b.lines[cy] || '').length - (mode === 'insert' ? 0 : 1);
    cx = Math.max(0, Math.min(Math.max(0, max), cx));
    scrollIntoView();
  }

  function openFile(path) {
    const name = base(path);
    let b = bufs.find((x) => x.name === path || base(x.name) === name);
    if (!b) {
      const f = FILES[name] || ['text', ['']];
      b = { id: nextId++, name: path, ft: f[0], lines: f[1].slice(), mod: false };
      bufs.push(b);
    }
    cur = b.id; cy = 0; cx = 0; top = 0;
    tabs(); drawAll();
  }
  function closeBuf(id) {
    const i = bufs.findIndex((b) => b.id === id);
    if (i < 0) return;
    bufs.splice(i, 1);
    if (!bufs.length) bufs.push({ id: nextId++, name: '', ft: '', lines: [''], mod: false });
    if (cur === id) { cur = bufs[Math.max(0, i - 1)].id; cy = 0; cx = 0; top = 0; }
    tabs(); drawAll();
  }

  function edit(fn) { fn(buf()); buf().mod = true; }
  function type(ch) {
    edit((b) => { const l = b.lines[cy]; b.lines[cy] = l.slice(0, cx) + ch + l.slice(cx); cx++; });
  }

  function key(k) {
    const b = buf();
    const nav = { '<Left>': 'h', '<Right>': 'l', '<Up>': 'k', '<Down>': 'j' }[k] || k;
    if (mode === 'insert') {
      if (k === '<Esc>') { setMode('normal'); cx = Math.max(0, cx - 1); }
      else if (k === '<CR>') edit(() => { const l = b.lines[cy]; b.lines[cy] = l.slice(0, cx); b.lines.splice(cy + 1, 0, l.slice(cx)); cy++; cx = 0; });
      else if (k === '<BS>') edit(() => {
        if (cx > 0) { const l = b.lines[cy]; b.lines[cy] = l.slice(0, cx - 1) + l.slice(cx); cx--; }
        else if (cy > 0) { cx = b.lines[cy - 1].length; b.lines[cy - 1] += b.lines[cy]; b.lines.splice(cy, 1); cy--; }
      });
      else if (k === '<Tab>') { type(' '); type(' '); type(' '); type(' '); }
      else if (k === '<lt>') type('<');
      else if (k.length === 1 || [...k].length === 1) type(k);
      else if (['h', 'j', 'k', 'l'].includes(nav) && k !== nav) { move(nav); }
      return;
    }
    if (pending === 'd') { pending = ''; if (k === 'd') edit(() => { b.lines.splice(cy, 1); if (!b.lines.length) b.lines.push(''); }); return; }
    switch (nav) {
      case 'i': setMode('insert'); break;
      case 'a': setMode('insert'); cx++; break;
      case 'o': setMode('insert'); edit(() => { b.lines.splice(cy + 1, 0, ''); cy++; cx = 0; }); break;
      case 'x': edit(() => { const l = b.lines[cy]; b.lines[cy] = l.slice(0, cx) + l.slice(cx + 1); }); break;
      case 'd': pending = 'd'; break;
      case 'h': case 'j': case 'k': case 'l': move(nav); break;
      case '0': cx = 0; break;
      case '$': cx = 9999; break;
      case 'G': cy = b.lines.length - 1; break;
      case ':': msg = ':'; break;
      default: break;
    }
  }
  function move(c) {
    if (c === 'h') cx--; else if (c === 'l') cx++; else if (c === 'j') cy++; else cy--;
  }

  function input(s) {
    msg = '';
    for (const k of s.match(/<[^>]+>|[\s\S]/gu) || []) key(k);
    clamp();
    drawAll();
  }

  function command(c) {
    const b = buf();
    if (c === 'write' || c === 'wall') { bufs.forEach((x) => { x.mod = false; }); msg = '"' + base(b.name) + '" written'; }
    else if (c === 'bnext' || c === 'bprevious') {
      const i = bufs.findIndex((x) => x.id === cur), d = c === 'bnext' ? 1 : -1;
      cur = bufs[(i + d + bufs.length) % bufs.length].id; cy = 0; cx = 0; top = 0; tabs();
    } else if (c.startsWith('bdelete')) { closeBuf(cur); return; }
    else msg = 'Preview mode: ' + c.split(' ')[0] + ' is not available here';
    drawAll();
  }

  function dbgStep(call) {
    const b = buf();
    if (call.includes('toggle_breakpoint')) {
      const i = dbg.bps.indexOf(cy);
      if (i >= 0) dbg.bps.splice(i, 1); else dbg.bps.push(cy);
    } else if (call.includes('.continue(')) {
      if (dbg.status === 'idle') {
        dbg.out = ['Debugger attached', 'Running main.py'];
        dbg.status = 'paused';
        dbg.line = dbg.bps.length ? dbg.bps[0] : b.lines.findIndex((l) => l.includes('finished = sum'));
      } else { dbg.status = 'idle'; dbg.line = -1; dbg.out.push('Program exited with code 0'); }
    } else if (call.includes('step_')) { if (dbg.status === 'paused') dbg.line = Math.min(b.lines.length - 1, dbg.line + 1); }
    else if (call.includes('terminate') || call.includes('restart')) { dbg.status = 'idle'; dbg.line = -1; }
    if (dbg.status === 'paused') { cy = dbg.line; scrollIntoView(); }
    drawAll();
  }

  function lua(code, args) {
    if (code.includes("nvgui').configure") || code.includes('nvgui.theme')) return null;
    if (code.includes("nvgui').selection()")) return [(buf().lines[cy] || '') + '\n', 0, mode];
    if (code.includes('nvgui.dbg')) {
      const f = '/demo/main.py';
      const paused = dbg.status === 'paused';
      return [dbg.status,
        paused ? [['summary', f, dbg.line + 1], ['<module>', f, 27]] : [],
        paused ? [['finished', '2', 'int'], ['tasks', '[Task(title=...), Task(title=...)]', 'list']] : [],
        dbg.out, dbg.bps.map((l) => [f, l + 1]), 1];
    }
    if (code.includes('vim.diagnostic.get')) {
      const m = bufs.find((x) => x.name.endsWith('main.py'));
      const i = m ? m.lines.findIndex((l) => l.includes('open_count =')) : -1;
      return i < 0 ? [] : [['/demo/main.py', i + 1, 5, 2, 'Local variable "open_count" is assigned but could be inlined']];
    }
    if (code.includes('set_cursor')) { openFile(args[0]); cy = args[1] - 1; cx = Math.max(0, args[2] - 1); clamp(); drawAll(); return null; }
    if (code.includes('nvim_win_get_cursor')) {
      const b = buf();
      return [cy + 1, cx + 1, 0, b.ft === 'python' ? 1 : 0, b.ft, b.mod ? 1 : 0, dbg.status === 'idle' ? 0 : 1, b.ft === 'python' ? 1 : 0, b.name];
    }
    const d = code.match(/d\.([a-z_]+)\(/);
    if (d) { dbgStep(d[0]); return null; }
    if (code.includes('local f = vim.fn.expand')) { msg = 'Preview mode: running files needs the bridge'; drawAll(); return null; }
    msg = 'Preview mode: that command needs the bridge';
    drawAll();
    return null;
  }

  function start(c, r) {
    cols = c; rows = r;
    host.redraw([
      ['grid_resize', [1, cols, rows]],
      ['default_colors_set', [0xcccccc, 0x1f1f1f, 0xff0000, 0, 0]],
      ['hl_attr_define',
        [1, { foreground: 0x569cd6 }, {}, []], [2, { foreground: 0xc586c0 }, {}, []], [3, { foreground: 0xce9178 }, {}, []],
        [4, { foreground: 0xb5cea8 }, {}, []], [5, { foreground: 0x6a9955, italic: true }, {}, []], [6, { foreground: 0xdcdcaa }, {}, []],
        [7, { foreground: 0x4ec9b0 }, {}, []], [8, { foreground: 0x6e7681 }, {}, []], [9, { foreground: 0xcccccc }, {}, []],
        [10, { foreground: 0xf14c4c }, {}, []], [11, { foreground: 0xcca700 }, {}, []]],
      ['mode_info_set', [true, [{ cursor_shape: 'block', cell_percentage: 100 }, { cursor_shape: 'vertical', cell_percentage: 25 }]]],
      ['mode_change', ['normal', 0]],
    ]);
    tabs();
    drawAll();
  }

  function rpc(m) {
    const [type, a, b, c] = m;
    const method = type === 0 ? b : a;
    const params = type === 0 ? c : b;
    let result = null, err = null;
    try {
      if (method === 'nvim_ui_attach') setTimeout(() => start(params[0], params[1]), 40); // like a real editor, answer a moment later
      else if (method === 'nvim_ui_try_resize') {
        cols = params[0]; rows = params[1];
        host.redraw([['grid_resize', [1, cols, rows]]]);
        clamp(); drawAll();
      } else if (method === 'nvim_input') input(params[0]);
      else if (method === 'nvim_paste') input(params[0].split('\n').join('<CR>'));
      else if (method === 'nvim_input_mouse') {
        const [button, action, , , row, col] = params;
        if (button === 'wheel') { top = Math.max(0, Math.min(Math.max(0, buf().lines.length - 3), top + (action === 'up' ? -3 : 3))); drawAll(); }
        else if (button === 'left' && action === 'press') { cy = top + row; cx = col - GUTTER; clamp(); drawAll(); }
      } else if (method === 'nvim_command') command(params[0]);
      else if (method === 'nvim_cmd') {
        const [spec] = params;
        if (spec.cmd === 'edit') openFile(spec.args[0]);
        else if (spec.cmd === 'buffer') { cur = Number(spec.args[0]); cy = 0; cx = 0; top = 0; tabs(); drawAll(); }
        else if (spec.cmd === 'bdelete') closeBuf(Number(spec.args[0] || cur));
        else command(spec.cmd);
      } else if (method === 'nvim_exec_lua') result = lua(params[0], params[1]);
    } catch (e) { err = [0, String(e.message || e)]; }
    if (type === 0) setTimeout(() => host.reply(a, err, result), 0);
  }

  const ok = () => Promise.resolve({ ok: true });
  function api(path, body) {
    const u = new URL(path, 'http://demo');
    const p = u.pathname;
    if (p === '/api/env') return Promise.resolve({ label: 'Preview', nvim: 'simulated editor', node: '', root: '/demo', arch: 'demo', pm: '' });
    if (p === '/api/config') {
      const key = 'nvgui.demo.' + (body ? body.name : u.searchParams.get('name'));
      if (body) { try { localStorage.setItem(key, body.text); } catch (e) { /* storage blocked */ } return ok(); }
      let text = '';
      try { text = localStorage.getItem(key) || ''; } catch (e) { /* storage blocked */ }
      return Promise.resolve({ text });
    }
    if (p === '/api/files') return Promise.resolve({ root: '/demo', files: ['main.py', 'utils.py', 'README.md', 'tasks.json', 'src/app.py', 'src/models.py', 'tests/test_app.py'] });
    if (p === '/api/search') {
      const q = (u.searchParams.get('q') || '').toLowerCase(), results = [];
      for (const [name, f] of Object.entries(FILES)) f[1].forEach((line, i) => { if (q && line.toLowerCase().includes(q)) results.push({ file: name, line: i + 1, text: line }); });
      return Promise.resolve({ root: '/demo', results, truncated: false });
    }
    if (p === '/api/output') return Promise.resolve({ channels: [{ id: 'bridge', title: 'Bridge', lines: ['Preview mode: no bridge is running.', 'Output from installs appears here.'] }] });
    if (p === '/api/restart' || p === '/api/idle' || p === '/api/shutdown') return ok();
    if (p === '/api/ls') {
      const rel = u.searchParams.get('path') || '';
      const tree = {
        '': [['src', 1], ['tests', 1], ['main.py', 0], ['utils.py', 0], ['README.md', 0], ['tasks.json', 0]],
        src: [['app.py', 0], ['models.py', 0]], tests: [['test_app.py', 0]],
      };
      return Promise.resolve({ root: '/demo', path: rel, items: (tree[rel] || []).map(([name, dir]) => ({ name, dir: !!dir })) });
    }
    if (p === '/api/git/status') return Promise.resolve({ top: '/demo', branch: 'main', ahead: 0, behind: 0, files: git.slice() });
    if (p.startsWith('/api/git/')) {
      const op = p.slice(9), paths = (body && body.paths) || [];
      if (op === 'stage') git.forEach((f) => { if (body.all || paths.includes(f.path)) { f.x = f.y === '?' ? 'A' : f.y; f.y = ' '; } });
      else if (op === 'unstage') git.forEach((f) => { if (body.all || paths.includes(f.path)) { f.y = f.x === 'A' ? '?' : f.x; if (f.x === 'A') f.x = '?'; else f.x = ' '; } });
      else if (op === 'discard') git = git.filter((f) => !paths.includes(f.path));
      else if (op === 'commit') {
        if (!String((body && body.message) || '').trim()) return Promise.reject(new Error('Enter a commit message'));
        git = git.filter((f) => f.x === ' ' || f.x === '?'); branchDirty = false;
      } else if (op === 'push' || op === 'pull') return Promise.reject(new Error('Preview mode: no remote'));
      return ok();
    }
    if (p === '/api/tools' && !body) return Promise.resolve({ env: { id: 'demo', label: 'Preview', pm: '' }, tools: tools.map((t) => Object.assign({}, t)) });
    if (p === '/api/tools/install') {
      const t = tools.find((x) => x.id === body.id);
      if (!t || t.manual) return Promise.reject(new Error('This one has to be installed manually'));
      t.state = 'running'; t.tail = ['$ npm install -g pyright', 'added 1 package'];
      setTimeout(() => { t.state = 'done'; t.installed = true; t.tail = []; }, 2500);
      return ok();
    }
    return Promise.reject(new Error('Not available in preview'));
  }

  return { rpc, api, dirty: () => branchDirty };
}
