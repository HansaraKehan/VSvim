-- Copilot suggestions and chat, enabled when the plugins are installed from the Tools view.
local M = {}

function M.setup()
  vim.api.nvim_create_autocmd('VimEnter', {
    once = true,
    callback = function()
      local ok, copilot = pcall(require, 'copilot')
      if ok then
        copilot.setup({
          suggestion = { enabled = true, auto_trigger = true, keymap = { accept = '<M-l>', next = '<M-]>', prev = '<M-[>', dismiss = '<C-]>' } },
          panel = { enabled = false },
        })
      end
      local ok2, chat = pcall(require, 'CopilotChat')
      if ok2 then pcall(chat.setup, {}) end
    end,
  })
end

return M
