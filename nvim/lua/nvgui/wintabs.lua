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

local function tab_windows()
  return vim.tbl_filter(function(w)
    return vim.api.nvim_win_get_config(w).relative == '' and vim.bo[vim.api.nvim_win_get_buf(w)].buftype ~= 'terminal'
  end, vim.api.nvim_tabpage_list_wins(0))
end

local function usable(b) return vim.api.nvim_buf_is_valid(b) and vim.bo[b].buflisted and vim.bo[b].buftype ~= 'terminal' end

-- Moves a tab: to a new split beside `target` (zone left, right, top, bottom) or into `target` itself (center).
-- A tab is only ever on the side it was put on. Returns 'only' when there is no other file to leave behind.
function M.move(buf, src, target, zone)
  if not vim.api.nvim_buf_is_valid(buf) then return false end
  if not (src and src > 0 and vim.api.nvim_win_is_valid(src)) then src = vim.api.nvim_get_current_win() end
  if not (target and target > 0 and vim.api.nvim_win_is_valid(target)) then target = src end
  if zone == 'center' and target == src then
    vim.api.nvim_set_current_win(src)
    vim.api.nvim_win_set_buf(src, buf)
    return true
  end
  -- With one window the tab bar shows every file, so that window takes them all with it.
  if #tab_windows() == 1 then
    local all = {}
    for _, b in ipairs(vim.api.nvim_list_bufs()) do if usable(b) then all[#all + 1] = b end end
    vim.api.nvim_win_set_var(src, 'nvgui_bufs', all)
  end
  if target == src then
    local others = vim.tbl_filter(function(b) return b ~= buf and usable(b) end, list_of(src))
    if #others == 0 then return 'only' end
  end
  vim.api.nvim_set_current_win(target)
  local dest = target
  if zone ~= 'center' then
    local cmds = { left = 'leftabove vsplit', right = 'rightbelow vsplit', top = 'leftabove split', bottom = 'rightbelow split' }
    vim.cmd(cmds[zone] or 'rightbelow vsplit')
    dest = vim.api.nvim_get_current_win()
  end
  vim.api.nvim_win_set_buf(dest, buf)
  if zone ~= 'center' then vim.api.nvim_win_set_var(dest, 'nvgui_bufs', { buf }) else remember(dest, buf) end
  -- Take the tab off every other side.
  for _, w in ipairs(tab_windows()) do
    if w ~= dest then
      local keep = vim.tbl_filter(function(b) return b ~= buf and usable(b) end, list_of(w))
      if vim.api.nvim_win_get_buf(w) == buf then
        if #keep > 0 then vim.api.nvim_win_set_buf(w, keep[#keep]) else vim.api.nvim_win_close(w, false) end
      end
      if vim.api.nvim_win_is_valid(w) then vim.api.nvim_win_set_var(w, 'nvgui_bufs', keep) end
    end
  end
  vim.api.nvim_set_current_win(dest)
  return true
end

function M.activate(win, buf)
  if not vim.api.nvim_win_is_valid(win) or not vim.api.nvim_buf_is_valid(buf) then return false end
  vim.api.nvim_set_current_win(win)
  vim.api.nvim_win_set_buf(win, buf)
  return true
end

return M
