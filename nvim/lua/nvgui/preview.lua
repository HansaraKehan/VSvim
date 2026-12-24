-- Preview as an editor window: an empty, listed buffer that the web UI covers with the rendered page. Because it is a
-- normal Neovim buffer, splits, tabs, resizing and closing work the same as for code.
local M = {}

local function source_of(b)
  local ok, src = pcall(vim.api.nvim_buf_get_var, b, 'nvgui_preview')
  return ok and src or nil
end

function M.open(buf, side)
  buf = (buf and buf > 0) and buf or vim.api.nvim_get_current_buf()
  buf = source_of(buf) or buf
  local name = vim.api.nvim_buf_get_name(buf)
  local pv
  for _, b in ipairs(vim.api.nvim_list_bufs()) do
    if vim.api.nvim_buf_is_valid(b) and source_of(b) == buf then pv = b end
  end
  if not pv then
    pv = vim.api.nvim_create_buf(true, true)
    vim.api.nvim_buf_set_name(pv, 'preview://' .. buf .. '/Preview ' .. vim.fn.fnamemodify(name, ':t'))
    vim.api.nvim_buf_set_var(pv, 'nvgui_preview', buf)
    vim.bo[pv].modifiable = false
  end
  vim.bo[pv].buflisted = true
  if not side then
    vim.api.nvim_win_set_buf(0, pv)
    return true
  end
  for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
    if vim.api.nvim_win_get_buf(w) == pv then return true end
  end
  local prev = vim.api.nvim_get_current_win()
  vim.cmd('rightbelow vsplit')
  local win = vim.api.nvim_get_current_win()
  vim.api.nvim_win_set_buf(win, pv)
  vim.api.nvim_win_set_var(win, 'nvgui_bufs', { pv })
  vim.api.nvim_set_current_win(prev) -- keep typing in the code
  return true
end

-- { { win, row, col, width, height, source buffer, source file, changedtick } } for windows showing a preview.
function M.info()
  local out = {}
  for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
    local src = source_of(vim.api.nvim_win_get_buf(w))
    if src and vim.api.nvim_buf_is_valid(src) then
      local i = vim.fn.getwininfo(w)[1]
      out[#out + 1] = { w, i.winrow - 1 + (i.winbar or 0), i.wincol - 1, i.width, i.height, src,
        vim.api.nvim_buf_get_name(src), vim.api.nvim_buf_get_changedtick(src) }
    end
  end
  return out
end

return M
