-- VS Code style editing: no modes (you are always typing), Shift+arrows select, typing replaces the selection.
-- Neovim's own Select mode provides the selection behavior.
local M = {}
local group = vim.api.nvim_create_augroup('nvgui_vscode', { clear = true })
local installed = {}

local function map(mode, lhs, rhs, opts)
  vim.keymap.set(mode, lhs, rhs, vim.tbl_extend('force', { silent = true }, opts or {}))
  installed[#installed + 1] = { mode, lhs }
end

function M.set(on)
  vim.api.nvim_clear_autocmds({ group = group })
  for _, m in ipairs(installed) do pcall(vim.keymap.del, m[1], m[2]) end
  installed = {}
  if not on then
    vim.o.selectmode = ''
    vim.o.keymodel = ''
    return
  end
  vim.o.selectmode = 'mouse,key'
  vim.o.keymodel = 'startsel,stopsel'
  vim.o.virtualedit = 'onemore'

  local function ensure_insert()
    vim.schedule(function()
      if vim.fn.mode() == 'n' and vim.bo.buftype == '' and vim.bo.modifiable and not vim.o.diff then
        vim.cmd('startinsert')
      end
    end)
  end
  vim.api.nvim_create_autocmd({ 'BufEnter', 'WinEnter', 'VimEnter' }, { group = group, callback = ensure_insert })
  vim.api.nvim_create_autocmd('ModeChanged', {
    group = group,
    callback = function() if vim.v.event.new_mode == 'n' then ensure_insert() end end,
  })

  -- Escape closes the suggestion list and otherwise does nothing, as in VS Code
  map('i', '<Esc>', function() return vim.fn.pumvisible() == 1 and '<C-e>' or '' end, { expr = true })
  -- Tab accepts nothing special; Shift+Tab unindents the line
  map('i', '<S-Tab>', '<C-d>')
  ensure_insert()
end

return M
