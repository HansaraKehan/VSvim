// Runs a command spec ({ ex } or { lua }) in Neovim and reports errors as a toast.
import { call, lua } from './rpc.js';
import { fail } from './util.js';

// Handlers for specs that name a js action; filled in by ui.js once they exist.
export const execHooks = { js: {} };

export async function runSpec(spec) {
  try {
    if (spec.js) { const h = execHooks.js[spec.js]; if (h) await h(spec.arg); else throw new Error('Not available yet'); }
    else if (spec.ex) await call('nvim_command', [spec.ex]);
    else if (spec.lua) await lua(spec.lua);
  } catch (e) { fail(e); }
}

export const GOTO_LUA = `
local f, l, c = ...
vim.cmd('edit ' .. vim.fn.fnameescape(f))
vim.api.nvim_win_set_cursor(0, { l, math.max(c - 1, 0) })
`;
