-- Bootstraps nvgui features. Every module is optional: a failure is reported but never stops Neovim.
local M = {}

local function warn(mod, err)
  vim.schedule(function() vim.notify('nvgui ' .. mod .. ': ' .. tostring(err), vim.log.levels.WARN) end)
end

function M.setup()
  vim.opt.shortmess:append('I') -- the app shows its own welcome message
  -- Neovim always draws a status line between windows that are stacked. Show it as a plain divider, without the path.
  vim.opt.fillchars:append({ stl = '─', stlnc = '─' })
  vim.o.statusline = '%#WinSeparator#%='
  local uv = vim.uv or vim.loop
  local plugins = uv.os_homedir() .. '/.nvgui/plugins/'
  for _, name in ipairs({ 'plenary.nvim', 'copilot.lua', 'CopilotChat.nvim', 'nvim-dap' }) do
    if uv.fs_stat(plugins .. name) then vim.opt.rtp:append(plugins .. name) end
  end
  for _, mod in ipairs({ 'lsp', 'git', 'dbg', 'ai', 'wintabs', 'termredirect' }) do
    local ok, m = pcall(require, 'nvgui.' .. mod)
    if not ok then
      warn(mod, m)
    else
      local ok2, err = pcall(m.setup)
      if not ok2 then warn(mod, err) end
    end
  end
end


-- Text of the current selection (Visual or Select mode) or the current line: { text, hasSelection, mode }
function M.selection()
  local m = vim.fn.mode()
  local kind = ({ v = 'v', V = 'V', ['\22'] = '\22', s = 'v', S = 'V', ['\19'] = '\22' })[m]
  if kind then
    local ok, lines = pcall(vim.fn.getregion, vim.fn.getpos('v'), vim.fn.getpos('.'), { type = kind })
    if ok then
      local text = table.concat(lines, '\n')
      if kind == 'V' then text = text .. '\n' end
      return { text, 1, m }
    end
  end
  return { vim.api.nvim_get_current_line() .. '\n', 0, m }
end

-- Applies the settings sent from the interface (see web/apply.js).
function M.configure(o)
  local function set(fn) local ok, err = pcall(fn); if not ok then warn('configure', err) end end
  set(function()
    vim.o.tabstop = o.tabstop
    vim.o.shiftwidth = o.tabstop
    vim.o.softtabstop = o.tabstop
    vim.o.expandtab = o.expandtab
    vim.o.wrap = o.wrap
    vim.o.linebreak = o.wrap
    vim.o.number = o.lineNumbers ~= 'off'
    vim.o.relativenumber = o.lineNumbers == 'relative'
    vim.o.colorcolumn = table.concat(vim.tbl_map(tostring, o.rulers or {}), ',')
    vim.o.scrolloff = o.scrolloff
    vim.o.fixendofline = o.finalNewline
    vim.o.updatetime = o.hoverDelay
    local ws = o.whitespace
    vim.o.list = ws == 'all' or ws == 'boundary' or ws == 'trailing'
    vim.o.listchars = ws == 'all' and 'tab:→ ,space:·,trail:·' or ws == 'boundary' and 'tab:→ ,lead:·,trail:·' or 'tab:→ ,trail:·'
    vim.o.cursorline = o.lineHighlight ~= 'none'
    vim.o.cursorlineopt = o.lineHighlight == 'gutter' and 'number' or o.lineHighlight == 'all' and 'both' or 'line,number'
    if o.eol ~= 'auto' then vim.o.fileformat = o.eol == '\r\n' and 'dos' or 'unix' end
    vim.cmd(o.matchBrackets == 'never' and 'NoMatchParen' or 'DoMatchParen')
    vim.g.nvgui_autocomplete = o.quickSuggestions
    vim.diagnostic.config({ virtual_text = o.errorLens and { prefix = '●', spacing = 2 } or false })
  end)
  set(function()
    local g = vim.api.nvim_create_augroup('nvgui_settings', { clear = true })
    vim.api.nvim_create_autocmd('BufWritePre', { group = g, callback = function(a)
      if vim.bo[a.buf].buftype ~= '' then return end
      if o.trimWhitespace then
        local view = vim.fn.winsaveview()
        vim.cmd([[silent! keeppatterns %s/\s\+$//e]])
        vim.fn.winrestview(view)
      end
      if o.formatOnSave and #(vim.lsp.get_clients or vim.lsp.get_active_clients)({ bufnr = a.buf }) > 0 then
        pcall(vim.lsp.buf.format, { bufnr = a.buf, timeout_ms = 1500 })
      end
    end })
    if o.hover then
      vim.api.nvim_create_autocmd({ 'CursorHold', 'CursorHoldI' }, { group = g, callback = function()
        if vim.bo.buftype ~= '' or vim.fn.mode():match('[vVsS]') then return end
        if #vim.diagnostic.get(0, { lnum = vim.fn.line('.') - 1 }) > 0 then
          pcall(vim.diagnostic.open_float, nil, { focus = false, scope = 'cursor', border = 'rounded' })
        end
      end })
    end
    if o.autoSave == 'afterDelay' then
      local n = 0
      vim.api.nvim_create_autocmd({ 'TextChanged', 'TextChangedI' }, { group = g, callback = function(a)
        if vim.bo[a.buf].buftype ~= '' or vim.api.nvim_buf_get_name(a.buf) == '' then return end
        n = n + 1
        local mine = n
        vim.defer_fn(function() if mine == n and vim.api.nvim_buf_is_valid(a.buf) then vim.api.nvim_buf_call(a.buf, function() vim.cmd('silent! update') end) end end, o.autoSaveDelay)
      end })
    end
  end)
  set(function() require('nvgui.vscode').set(o.editorMode == 'vscode') end)
end

return M
