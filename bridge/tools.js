'use strict';
// Installable helpers shown in the Tools view. Only commands listed here can be run.
// The bridge detects what it is running on (Termux or a Debian/Ubuntu system) and picks the right package names,
// trying several alternatives when a package is called something different on another release.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');

const HOME = os.homedir();
const BASE = path.join(HOME, '.nvgui');
const BIN = path.join(BASE, 'bin');
const NPM = path.join(BASE, 'npm');
const PLUG = path.join(BASE, 'plugins');
const TERMUX = !!process.env.PREFIX && process.env.PREFIX.includes('com.termux');
const IS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;

const fullPath = () => [BIN, path.join(NPM, 'bin'), process.env.PATH || ''].join(path.delimiter);

function hasBin(name) {
  for (const d of fullPath().split(path.delimiter)) {
    try { fs.accessSync(path.join(d, name), fs.constants.X_OK); return true; } catch (e) { /* next */ }
  }
  return false;
}
const hasDir = (name) => fs.existsSync(path.join(PLUG, name));
const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { env: Object.assign({}, process.env, { PATH: fullPath() }) }, (err, out) => res(err ? null : String(out))));
const pyHas = async (mod) => (await run('python3', ['-c', 'import ' + mod])) !== null;
const pipOk = () => { try { execFileSync('python3', ['-m', 'pip', '--version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
const gdbOk = async () => {
  const out = hasBin('gdb') ? await run('gdb', ['--version']) : null;
  const m = out && /(\d+)\.\d+/.exec(out);
  return !!m && Number(m[1]) >= 14;
};

// ---- what are we connected to? ----
function detectEnv() {
  if (TERMUX) return { id: 'termux', label: 'Termux', pm: 'pkg' };
  if (hasBin('apt-get')) {
    let label = 'Debian or Ubuntu';
    try {
      const r = fs.readFileSync('/etc/os-release', 'utf8');
      const name = /^NAME="?([^"\n]+)/m.exec(r), ver = /^VERSION_ID="?([^"\n]+)/m.exec(r);
      if (name) label = name[1].split(' ')[0] + (ver ? ' ' + ver[1] : '');
    } catch (e) { /* keep default */ }
    return { id: 'apt', label, pm: 'apt' };
  }
  return { id: 'other', label: os.type(), pm: '' };
}
const ENV = detectEnv();

async function envInfo(root) {
  const out = await run(process.env.NVGUI_NVIM || 'nvim', ['--version']);
  const first = out ? out.split('\n')[0].replace(/^NVIM /, 'Neovim ') : '';
  return { label: ENV.label, id: ENV.id, pm: ENV.pm, arch: os.arch(), node: process.version, nvim: first, root };
}

// ---- install plans ----
// A plan is a list of stages: argv array | { any: [argv | { seq: [argv...] }] } (first that works) | { optional: argv } | { fail: text }
const sudo = () => (IS_ROOT ? [] : hasBin('sudo') ? ['sudo', '-n'] : []);
function sys(names) {
  const one = (p) => [].concat(p);
  if (ENV.id === 'termux') {
    return [{ optional: ['pkg', 'update', '-y'] }, { any: (names.termux || []).map((p) => ['pkg', 'install', '-y', ...one(p)]) }];
  }
  if (ENV.id === 'apt') {
    const s = sudo();
    return [{ optional: [...s, 'apt-get', 'update'] }, { any: (names.apt || []).map((p) => [...s, 'apt-get', 'install', '-y', ...one(p)]) }];
  }
  return [{ fail: 'Automatic install is not supported on this system. Install it with your package manager.' }];
}
const npmi = (...pk) => () => [
  ...(hasBin('npm') ? [] : sys({ termux: ['nodejs'], apt: [['nodejs', 'npm'], 'npm'] })),
  ['npm', 'install', '-g', '--prefix', NPM, ...pk],
];
const clone = (repo, name) => ['git', 'clone', '--depth', '1', 'https://github.com/' + repo, path.join(PLUG, name)];
const VERS = (base, from, to) => { const l = [base]; for (let v = to; v >= from; v--) l.push(base + '-' + v); return l; };

const TOOLS = [
  { id: 'git', group: 'Basics', title: 'Git', description: 'Needed for Source Control and downloading plugins',
    check: () => hasBin('git'), steps: () => sys({ termux: ['git'], apt: ['git'] }) },
  { id: 'node', group: 'Basics', title: 'Node.js and npm', description: 'Needed for most language servers',
    check: () => hasBin('npm'), steps: () => sys({ termux: ['nodejs'], apt: [['nodejs', 'npm'], 'npm'] }) },
  { id: 'python', group: 'Basics', title: 'Python and pip', description: 'Needed for the Python debugger',
    check: () => pipOk(), steps: () => sys({ termux: [['python', 'python-pip'], 'python-pip'], apt: [['python3', 'python3-pip'], 'python3-pip'] }) },

  { id: 'lsp-python', group: 'Language servers', title: 'Python', description: 'Completion, errors and hover for Python (Pyright)',
    check: () => hasBin('pyright-langserver'), steps: npmi('pyright') },
  { id: 'lsp-ts', group: 'Language servers', title: 'JavaScript and TypeScript', description: 'Completion, errors and hover for JS and TS',
    check: () => hasBin('typescript-language-server'), steps: npmi('typescript', 'typescript-language-server') },
  { id: 'lsp-web', group: 'Language servers', title: 'HTML, CSS and JSON', description: 'Completion and errors for web files',
    check: () => hasBin('vscode-html-language-server'), steps: npmi('vscode-langservers-extracted') },
  { id: 'lsp-bash', group: 'Language servers', title: 'Shell scripts', description: 'Completion and errors for bash scripts',
    check: () => hasBin('bash-language-server'), steps: npmi('bash-language-server') },
  { id: 'lsp-c', group: 'Language servers', title: 'C and C++', description: 'Completion and errors for C and C++ (clangd)',
    check: () => hasBin('clangd'), link: ['clangd'],
    steps: () => sys({ termux: ['clang'], apt: VERS('clangd', 14, 19).concat(['clang-tools']) }) },
  { id: 'lsp-lua', group: 'Language servers', title: 'Lua', description: 'Completion and errors for Lua',
    check: () => hasBin('lua-language-server'), steps: () => sys({ termux: ['lua-language-server'], apt: ['lua-language-server'] }),
    hint: 'This package is not in every Debian release. Download lua-language-server from its GitHub releases page instead.' },
  { id: 'lsp-rust', group: 'Language servers', title: 'Rust', description: 'Completion and errors for Rust (rust-analyzer)',
    check: () => hasBin('rust-analyzer'), steps: () => sys({ termux: ['rust-analyzer'], apt: ['rust-analyzer'] }) },

  { id: 'dbg-core', group: 'Debugging', title: 'Debugger core', description: 'Breakpoints, stepping and variables (nvim-dap)',
    check: () => hasDir('nvim-dap'), steps: () => [clone('mfussenegger/nvim-dap', 'nvim-dap')] },
  { id: 'dbg-python', group: 'Debugging', title: 'Python debugger', description: 'Lets you debug Python files (debugpy)',
    check: () => pyHas('debugpy'),
    steps: () => {
      const user = TERMUX ? [] : ['--user'];
      const pip = [{ any: [
        ['python3', '-m', 'pip', 'install', ...user, 'debugpy'],
        ['python', '-m', 'pip', 'install', ...user, 'debugpy'],
        ...(ENV.id === 'apt' ? [[...sudo(), 'apt-get', 'install', '-y', 'python3-debugpy']] : []),
      ] }];
      return [...(pipOk() ? [] : sys({ termux: [['python', 'python-pip'], 'python-pip'], apt: [['python3', 'python3-pip'], 'python3-pip'] })), ...pip];
    } },
  { id: 'dbg-lldb', group: 'Debugging', title: 'C, C++ and Rust debugger (lldb)', description: 'Debug compiled programs. Try this first',
    check: () => hasBin('lldb-dap') || hasBin('lldb-vscode'), link: ['lldb-dap', 'lldb-vscode'],
    steps: () => sys({ termux: ['lldb'], apt: VERS('lldb', 14, 19) }) },
  { id: 'dbg-gdb', group: 'Debugging', title: 'C and C++ debugger (gdb)', description: 'Alternative to lldb. Needs gdb 14 or newer',
    check: () => gdbOk(), steps: () => sys({ termux: ['gdb'], apt: ['gdb'] }),
    hint: 'The installed gdb is older than version 14, which cannot be used for debugging here. Install the lldb debugger instead.' },

  { id: 'ai-copilot', group: 'AI', title: 'Copilot suggestions', description: 'Inline code suggestions as you type (needs a Copilot plan)',
    check: () => hasDir('copilot.lua'),
    steps: () => [...(hasBin('unzip') ? [] : sys({ termux: ['unzip'], apt: ['unzip'] })), ...(hasBin('curl') ? [] : sys({ termux: ['curl'], apt: ['curl'] })),
      ...(hasBin('node') ? [] : sys({ termux: ['nodejs'], apt: [['nodejs', 'npm'], 'npm'] })), clone('zbirenbaum/copilot.lua', 'copilot.lua')] },
  { id: 'ai-chat', group: 'AI', title: 'Copilot Chat', description: 'Ask Copilot questions about your code',
    check: () => hasDir('CopilotChat.nvim') && hasDir('plenary.nvim'),
    steps: () => [clone('nvim-lua/plenary.nvim', 'plenary.nvim'), clone('CopilotC-Nvim/CopilotChat.nvim', 'CopilotChat.nvim')] },
  { id: 'ai-claude', group: 'AI', title: 'Claude Code', description: 'Install it yourself, then use "Open Claude Code" from the commands',
    check: () => hasBin('claude'), steps: null },
];

// ---- running a plan ----
function versioned(name) {
  let best = null, bestV = -1;
  const re = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&') + '-(\\d+)$');
  for (const d of fullPath().split(path.delimiter)) {
    let list;
    try { list = fs.readdirSync(d); } catch (e) { continue; }
    for (const f of list) {
      const m = re.exec(f);
      if (!m || Number(m[1]) <= bestV) continue;
      try { fs.accessSync(path.join(d, f), fs.constants.X_OK); best = path.join(d, f); bestV = Number(m[1]); } catch (e) { /* skip */ }
    }
  }
  return best;
}

// Packages such as clangd-18 install a versioned binary; expose it under the plain name.
function linkBins(names) {
  fs.mkdirSync(BIN, { recursive: true });
  for (const name of names) {
    if (hasBin(name)) continue;
    const found = versioned(name);
    if (found) { try { fs.symlinkSync(found, path.join(BIN, name)); } catch (e) { /* ignore */ } }
  }
}

function execArgv(argv, add, env) {
  return new Promise((resolve) => {
    add('$ ' + argv.join(' '));
    const p = spawn(argv[0], argv.slice(1), { env, cwd: HOME });
    p.stdout.on('data', add);
    p.stderr.on('data', add);
    p.on('error', (e) => { add(e.message); resolve(1); });
    p.on('close', (c) => resolve(c === null ? 1 : c));
  });
}

async function runStages(stages, add, env) {
  for (const stage of stages) {
    if (Array.isArray(stage)) { if (await execArgv(stage, add, env) !== 0) return 1; continue; }
    if (stage.optional) { await execArgv(stage.optional, add, env); continue; }
    if (stage.fail) { add(stage.fail); return 1; }
    if (stage.any) {
      if (!stage.any.length) { add('No package is known for this system.'); return 1; }
      let ok = false;
      for (let i = 0; i < stage.any.length && !ok; i++) {
        const alt = stage.any[i];
        ok = true;
        for (const argv of (alt.seq || [alt])) { if (await execArgv(argv, add, env) !== 0) { ok = false; break; } }
        if (!ok && i < stage.any.length - 1) add('That did not work. Trying the next option.');
      }
      if (!ok) return 1;
    }
  }
  return 0;
}

const runs = new Map();

function install(id) {
  const t = TOOLS.find((x) => x.id === id);
  if (!t) throw new Error('Unknown tool');
  if (!t.steps) throw new Error('This one has to be installed manually');
  const cur = runs.get(id);
  if (cur && cur.state === 'running') return;
  const run = { state: 'running', log: [] };
  runs.set(id, run);
  fs.mkdirSync(PLUG, { recursive: true });
  fs.mkdirSync(NPM, { recursive: true });
  const env = Object.assign({}, process.env, {
    PATH: fullPath(), PIP_BREAK_SYSTEM_PACKAGES: '1', DEBIAN_FRONTEND: 'noninteractive', npm_config_update_notifier: 'false',
  });
  const add = (d) => {
    for (const l of String(d).split(/\r?\n/)) {
      if (!l.trim()) continue;
      run.log.push(l.slice(0, 300));
      if (run.log.length > 400) run.log.shift();
    }
  };
  (async () => {
    try {
      add('Detected: ' + ENV.label + (ENV.pm ? ' (using ' + ENV.pm + ')' : ''));
      const code = await runStages(t.steps(), add, env);
      if (t.link) linkBins(t.link);
      const ok = code === 0 && !!(await Promise.resolve(t.check()).catch(() => false));
      if (!ok) {
        if (code === 0) add(t.title + ' still cannot be found after installing.');
        if (t.hint) add(t.hint);
      }
      run.state = ok ? 'done' : 'failed';
    } catch (e) {
      add(String(e.message || e));
      run.state = 'failed';
    }
  })();
}

async function list() {
  return Promise.all(TOOLS.map(async (t) => {
    const r = runs.get(t.id);
    let installed = false;
    try { installed = !!(await Promise.resolve(t.check())); } catch (e) { installed = false; }
    return {
      id: t.id, group: t.group, title: t.title, description: t.description,
      installed, manual: !t.steps, state: r ? r.state : 'idle',
      tail: r && r.state !== 'done' ? r.log.slice(-8) : [],
    };
  }));
}

const bridgeLog = [];
function note(msg) {
  bridgeLog.push(new Date().toTimeString().slice(0, 8) + ' ' + msg);
  if (bridgeLog.length > 200) bridgeLog.shift();
}
// Text shown in the Output panel: the bridge's own messages and the progress of every tool install.
function outputs() {
  const out = [];
  if (bridgeLog.length) out.push({ id: 'bridge', title: 'Bridge', lines: bridgeLog.slice() });
  for (const [id, r] of runs) {
    const t = TOOLS.find((x) => x.id === id);
    out.push({ id: 'tool-' + id, title: 'Install: ' + (t ? t.title : id) + ' (' + r.state + ')', lines: r.log.slice() });
  }
  return out;
}

module.exports = { list, install, fullPath, envInfo, hasBin, outputs, note, env: () => ENV, _runStages: runStages, _linkBins: linkBins };
