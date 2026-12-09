// Commands shown in the palette and the Commands view. The UI shows title and description, never the command.
const RUN_FILE = `
local f = vim.fn.expand('%:p')
if f == '' then return vim.notify('Save the file first', vim.log.levels.WARN) end
vim.cmd('silent! write')
local q = vim.fn.shellescape(f)
local o = vim.fn.shellescape(vim.fn.tempname())
local ft = vim.bo.filetype
local cmds = {
  python = 'python3 ' .. q, javascript = 'node ' .. q, typescript = 'npx --yes tsx ' .. q,
  sh = 'bash ' .. q, bash = 'bash ' .. q, go = 'go run ' .. q, java = 'java ' .. q,
  c = 'gcc ' .. q .. ' -o ' .. o .. ' && ' .. o, cpp = 'g++ ' .. q .. ' -o ' .. o .. ' && ' .. o,
  rust = 'rustc ' .. q .. ' -o ' .. o .. ' && ' .. o,
}
if ft == 'lua' then return vim.cmd('luafile ' .. vim.fn.fnameescape(f)) end
local c = cmds[ft]
if not c then return vim.notify('No run command for filetype "' .. ft .. '"', vim.log.levels.WARN) end
vim.cmd('botright 12new')
vim.cmd('terminal ' .. c)
vim.cmd('normal! G')
`;

const next = (n) => `if vim.diagnostic.jump then vim.diagnostic.jump({ count = ${n}, float = true }) else vim.diagnostic.goto_${n > 0 ? 'next' : 'prev'}() end`;


const dap = (call) => `local ok, d = pcall(require, 'dap')
if not ok then return vim.notify('Install the debugger from the Tools view first', vim.log.levels.WARN) end
d.${call}`;

export const ACTIONS = [
  { id: 'run', title: 'Run file', description: 'Run the current file in a terminal at the bottom', icon: 'play', lua: RUN_FILE },
  { id: 'save', title: 'Save', description: 'Write the current file to disk', icon: 'save', ex: 'write' },
  { id: 'save-all', title: 'Save all', description: 'Write every modified file to disk', icon: 'save-all', ex: 'wall' },
  { id: 'close-tab', title: 'Close tab', description: 'Close the current file', icon: 'close', ex: 'bdelete' },
  { id: 'next-tab', title: 'Next tab', description: 'Switch to the next open file', icon: 'arrow-right', ex: 'bnext' },
  { id: 'prev-tab', title: 'Previous tab', description: 'Switch to the previous open file', icon: 'arrow-left', ex: 'bprevious' },
  { id: 'terminal', title: 'Open terminal', description: 'Open a shell in a panel at the bottom', icon: 'terminal', ex: 'botright 12new | terminal' },
  { id: 'close-terminal', title: 'Close terminal', description: 'Close the terminal or output panel', icon: 'close', ex: 'bdelete!' },
  { id: 'definition', title: 'Go to definition', description: 'Jump to where the symbol under the cursor is defined', icon: 'symbol-method', lua: 'vim.lsp.buf.definition()' },
  { id: 'references', title: 'Find references', description: 'List everywhere the symbol under the cursor is used', icon: 'references', lua: 'vim.lsp.buf.references()' },
  { id: 'hover', title: 'Show documentation', description: 'Show documentation for the symbol under the cursor', icon: 'info', lua: 'vim.lsp.buf.hover()' },
  { id: 'rename', title: 'Rename symbol', description: 'Rename the symbol under the cursor everywhere', icon: 'edit', lua: 'vim.lsp.buf.rename()' },
  { id: 'format', title: 'Format document', description: 'Tidy the code in the current file', icon: 'list-flat', lua: 'vim.lsp.buf.format({ async = true })' },
  { id: 'code-action', title: 'Quick fix', description: 'Show fixes and refactors available at the cursor', icon: 'lightbulb', lua: 'vim.lsp.buf.code_action()' },
  { id: 'next-problem', title: 'Next problem', description: 'Jump to the next error or warning', icon: 'arrow-down', lua: next(1) },
  { id: 'prev-problem', title: 'Previous problem', description: 'Jump to the previous error or warning', icon: 'arrow-up', lua: next(-1) },
  { id: 'split-right', title: 'Split editor right', description: 'Show the file in a second pane beside this one', icon: 'split-horizontal', ex: 'vsplit' },
  { id: 'split-down', title: 'Split editor down', description: 'Show the file in a second pane below this one', icon: 'split-vertical', ex: 'split' },
  { id: 'close-split', title: 'Close pane', description: 'Close the current pane', icon: 'close', ex: 'close' },
  { id: 'undo', title: 'Undo', description: 'Undo the last change', icon: 'discard', ex: 'undo' },
  { id: 'redo', title: 'Redo', description: 'Redo the change you undid', icon: 'redo', ex: 'redo' },
  { id: 'numbers', title: 'Toggle line numbers', description: 'Show or hide line numbers', icon: 'list-ordered', ex: 'set number!' },
  { id: 'wrap', title: 'Toggle word wrap', description: 'Wrap long lines or let them scroll sideways', icon: 'word-wrap', ex: 'set wrap!' },
  { id: 'find-file', title: 'Open file by name', description: 'Search for a file in the project', icon: 'search', lua: "if pcall(require, 'telescope.builtin') then require('telescope.builtin').find_files() else vim.notify('Install telescope.nvim for file search, or use the Explorer', vim.log.levels.WARN) end" },
  { id: 'dbg-start', title: 'Start or continue debugging', description: 'Debug the current file, or continue after a breakpoint', icon: 'debug-start', lua: dap('continue()') },
  { id: 'dbg-bp', title: 'Toggle breakpoint', description: 'Add or remove a breakpoint on the current line', icon: 'circle-filled', lua: dap('toggle_breakpoint()') },
  { id: 'dbg-over', title: 'Step over', description: 'Run the current line and stop at the next one', icon: 'debug-step-over', lua: dap('step_over()') },
  { id: 'dbg-into', title: 'Step into', description: 'Go inside the function called on this line', icon: 'debug-step-into', lua: dap('step_into()') },
  { id: 'dbg-out', title: 'Step out', description: 'Finish the current function and return to its caller', icon: 'debug-step-out', lua: dap('step_out()') },
  { id: 'dbg-restart', title: 'Restart debugging', description: 'Stop and start the debug session again', icon: 'debug-restart', lua: dap('restart()') },
  { id: 'dbg-stop', title: 'Stop debugging', description: 'End the debug session', icon: 'debug-stop', lua: dap('terminate()') },
  { id: 'diff-close', title: 'Close diff view', description: 'Leave the side-by-side comparison with the last commit', icon: 'close', lua: "require('nvgui.git').close_diff()" },
  { id: 'copilot-auth', title: 'Copilot: sign in', description: 'Sign in to GitHub Copilot (a code and a link appear at the bottom)', icon: 'github', ex: 'Copilot auth' },
  { id: 'copilot-chat', title: 'Copilot: open chat', description: 'Ask Copilot about your code', icon: 'comment-discussion', ex: 'CopilotChat' },
  { id: 'claude', title: 'Open Claude Code', description: 'Start Claude Code in a panel at the bottom', icon: 'sparkle', ex: 'botright 18new | terminal claude' },
];
