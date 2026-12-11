-- One tab bar per editor split, like VS Code. Each window remembers the buffers it has shown.
-- When there is more than one window every window gets a blank one-line winbar; the web UI draws the tabs over it.
local M = {}

local function list_of(w)
  local ok, l = pcall(vim.api.nvim_win_get_var, w, 'nvgui_bufs')
  return ok and type(l) == 'table' and l or {}
end

local function remember(w, b)
  if not vim.api.nvim_win_is_valid(w) or not vim.api.nvim_buf_is_valid(b) then return end
  if vim.api.nvim_win_get_config(w).relative ~= '' or not vim.bo[b].buflisted then return end
  local l = list_of(w)
  for _, x in ipairs(l) do if x == b then return end end
  l[#l + 1] = b
  vim.api.nvim_win_set_var(w, 'nvgui_bufs', l)
end

function M.setup()
  vim.api.nvim_create_autocmd({ 'BufWinEnter', 'WinNew' }, { callback = function(a)
    local w = vim.api.nvim_get_current_win()
    remember(w, vim.api.nvim_win_get_buf(w))
  end })
end

local function set_bar(w, on)
  local want = on and ' ' or ''
  if vim.wo[w].winbar ~= want then vim.api.nvim_set_option_value('winbar', want, { win = w }) end
end

-- { { win, row, col, width, height, cur, tabs = { { id, name, mod } } } } for every normal window, or {} for a single window.
function M.info()
  local wins = {}
  for _, w in ipairs(vim.api.nvim_tabpage_list_wins(0)) do
    if vim.api.nvim_win_get_config(w).relative == '' and vim.bo[vim.api.nvim_win_get_buf(w)].buftype ~= 'terminal' then wins[#wins + 1] = w end
  end
  local split = #wins >= 2
  local out = {}
  for _, w in ipairs(wins) do
    set_bar(w, split)
    if split then
      local cur = vim.api.nvim_win_get_buf(w)
      remember(w, cur)
      local keep, tabs = {}, {}
      for _, b in ipairs(list_of(w)) do
        if vim.api.nvim_buf_is_valid(b) and vim.bo[b].buflisted then
          keep[#keep + 1] = b
          tabs[#tabs + 1] = { b, vim.api.nvim_buf_get_name(b), vim.bo[b].modified }
        end
      end
      vim.api.nvim_win_set_var(w, 'nvgui_bufs', keep)
      local pos = vim.api.nvim_win_get_position(w)
      out[#out + 1] = { w, pos[1], pos[2], vim.api.nvim_win_get_width(w), vim.api.nvim_win_get_height(w), cur, tabs, w == vim.api.nvim_get_current_win() }
    end
  end
  return out
end

function M.activate(win, buf)
  if not vim.api.nvim_win_is_valid(win) or not vim.api.nvim_buf_is_valid(buf) then return false end
  vim.api.nvim_set_current_win(win)
  vim.api.nvim_win_set_buf(win, buf)
  return true
end

return M
