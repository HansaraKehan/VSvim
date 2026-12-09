-- Change markers in the sign column (compared with HEAD) and a side-by-side diff helper.
local M = {}
local ns = vim.api.nvim_create_namespace('nvgui_git')
local seq = {}

local function head_version(path, cb)
  local dir, base = vim.fs.dirname(path), vim.fs.basename(path)
  vim.system({ 'git', '-C', dir, 'show', 'HEAD:./' .. base }, { text = true }, cb)
end

local function mark(buf, line, group, text)
  if line < 0 or line >= vim.api.nvim_buf_line_count(buf) then return end
  pcall(vim.api.nvim_buf_set_extmark, buf, ns, line, 0, { sign_text = text or '▎', sign_hl_group = group })
end

local function refresh(buf)
  if not vim.api.nvim_buf_is_valid(buf) then return end
  local name = vim.api.nvim_buf_get_name(buf)
  if name == '' or vim.bo[buf].buftype ~= '' or vim.fn.filereadable(name) ~= 1 then return end
  head_version(name, function(res)
    vim.schedule(function()
      if not vim.api.nvim_buf_is_valid(buf) then return end
      vim.api.nvim_buf_clear_namespace(buf, ns, 0, -1)
      local err = res.stderr or ''
      if res.code ~= 0 and err:match('not a git repository') then return end
      local old = res.code == 0 and res.stdout or ''
      local new = table.concat(vim.api.nvim_buf_get_lines(buf, 0, -1, false), '\n') .. '\n'
      local ok, hunks = pcall(vim.diff, old, new, { result_type = 'indices' })
      if not ok then return end
      for _, h in ipairs(hunks) do
        local count_a, start_b, count_b = h[2], h[3], h[4]
        if count_a == 0 then
          for l = start_b, start_b + count_b - 1 do mark(buf, l - 1, 'GitSignsAdd') end
        elseif count_b == 0 then
          mark(buf, math.max(start_b - 1, 0), 'GitSignsDelete', '▁')
        else
          for l = start_b, start_b + count_b - 1 do mark(buf, l - 1, 'GitSignsChange') end
        end
      end
    end)
  end)
end

local function later(buf)
  seq[buf] = (seq[buf] or 0) + 1
  local n = seq[buf]
  vim.defer_fn(function() if seq[buf] == n then refresh(buf) end end, 300)
end

function M.setup()
  if not vim.system then return end
  local group = vim.api.nvim_create_augroup('nvgui_git', { clear = true })
  vim.api.nvim_create_autocmd({ 'BufReadPost', 'BufWritePost', 'FileChangedShellPost' }, {
    group = group, callback = function(a) refresh(a.buf) end,
  })
  vim.api.nvim_create_autocmd({ 'TextChanged', 'InsertLeave' }, {
    group = group, callback = function(a) later(a.buf) end,
  })
end

-- Opens `path` next to its HEAD version in diff mode.
function M.diff(path)
  vim.cmd('edit ' .. vim.fn.fnameescape(path))
  local buf = vim.api.nvim_get_current_buf()
  local res = vim.system({ 'git', '-C', vim.fs.dirname(path), 'show', 'HEAD:./' .. vim.fs.basename(path) }, { text = true }):wait()
  local lines = vim.split(res.code == 0 and res.stdout or '', '\n', { plain = true })
  if lines[#lines] == '' then table.remove(lines) end
  vim.cmd('diffthis')
  vim.cmd('vertical leftabove new')
  local sb = vim.api.nvim_get_current_buf()
  vim.bo[sb].buftype = 'nofile'
  vim.bo[sb].bufhidden = 'wipe'
  vim.bo[sb].swapfile = false
  vim.api.nvim_buf_set_lines(sb, 0, -1, false, lines)
  vim.bo[sb].filetype = vim.bo[buf].filetype
  pcall(vim.api.nvim_buf_set_name, sb, 'HEAD:' .. vim.fs.basename(path))
  vim.cmd('diffthis')
  vim.bo[sb].modifiable = false
end

function M.close_diff()
  vim.cmd('diffoff!')
  for _, w in ipairs(vim.api.nvim_list_wins()) do
    local b = vim.api.nvim_win_get_buf(w)
    if vim.api.nvim_buf_get_name(b):match('HEAD:') and #vim.api.nvim_list_wins() > 1 then
      pcall(vim.api.nvim_win_close, w, true)
    end
  end
end

return M
