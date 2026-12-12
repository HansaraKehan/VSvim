-- Terminal buffers never open in the editor area. Whatever would run there (a Run File command, :terminal,
-- Claude Code, a plugin) is cancelled and handed to the Terminal panel of the GUI, where the output belongs.
-- Debug sessions keep their own terminal, because the debugger needs that buffer.
local M = {}

function M.setup()
  local g = vim.api.nvim_create_augroup('nvgui_term', { clear = true })
  vim.api.nvim_create_autocmd('TermOpen', { group = g, callback = function(a)
    local buf = a.buf
    vim.schedule(function()
      if not vim.api.nvim_buf_is_valid(buf) or vim.g.nvgui_keep_term then return end
      local ok, sess = pcall(function() return package.loaded['dap'] and require('dap').session() end)
      if ok and sess then return end
      local cwd, cmd = vim.api.nvim_buf_get_name(buf):match('^term://(.-)//%d+:(.*)$')
      if not cmd then return end
      local shell = vim.o.shell or ''
      local plain = cmd == shell or vim.fn.fnamemodify(cmd, ':t') == vim.fn.fnamemodify(shell, ':t')
      for _, w in ipairs(vim.fn.win_findbuf(buf)) do
        if #vim.api.nvim_tabpage_list_wins(0) > 1 then pcall(vim.api.nvim_win_close, w, true) end
      end
      pcall(vim.api.nvim_buf_delete, buf, { force = true })
      pcall(vim.rpcnotify, 0, 'nvgui_run', { cmd = plain and '' or cmd, cwd = cwd or '' })
    end)
  end })
end

return M
