-- Debugging through nvim-dap (installed from the Tools view). Keeps state the GUI can read.
local M = {}
local S = { out = {}, stack = {}, vars = {} }

local function push_out(text)
  for line in tostring(text):gmatch('[^\r\n]+') do
    S.out[#S.out + 1] = line
    if #S.out > 300 then table.remove(S.out, 1) end
  end
end

local function fetch(session)
  local tid = session.stopped_thread_id
  if not tid then return end
  session:request('stackTrace', { threadId = tid, levels = 20 }, function(err, resp)
    if err or not resp then return end
    S.stack = {}
    for _, f in ipairs(resp.stackFrames or {}) do
      S.stack[#S.stack + 1] = { f.name or '?', (f.source and (f.source.path or f.source.name)) or '', f.line or 0 }
    end
    local top = resp.stackFrames and resp.stackFrames[1]
    if not top then return end
    session:request('scopes', { frameId = top.id }, function(e2, sc)
      local scope = (not e2 and sc and sc.scopes) and sc.scopes[1] or nil
      if not scope then return end
      session:request('variables', { variablesReference = scope.variablesReference }, function(e3, vs)
        if e3 or not vs then return end
        S.vars = {}
        for _, v in ipairs(vs.variables or {}) do
          S.vars[#S.vars + 1] = { v.name or '', tostring(v.value or ''), v.type or '' }
        end
      end)
    end)
  end)
end

-- { status, stack, variables, console, breakpoints, dapInstalled }
function M.state()
  local ok, dap = pcall(require, 'dap')
  local status = 'idle'
  if ok then
    local s = dap.session()
    if s then status = s.stopped_thread_id and 'paused' or 'running' end
  end
  local bps = {}
  local okb, b = pcall(require, 'dap.breakpoints')
  if okb then
    for buf, list in pairs(b.get()) do
      for _, bp in ipairs(list) do bps[#bps + 1] = { vim.api.nvim_buf_get_name(buf), bp.line } end
    end
  end
  return { status, S.stack, S.vars, S.out, bps, ok and 1 or 0 }
end

function M.setup()
  local ok, dap = pcall(require, 'dap')
  if not ok then return end

  local function exe(n) return vim.fn.executable(n) == 1 end
  local py = exe('python3') and 'python3' or 'python'
  dap.adapters.python = { type = 'executable', command = py, args = { '-m', 'debugpy.adapter' } }
  dap.configurations.python = { { type = 'python', request = 'launch', name = 'Launch file', program = '${file}' } }

  -- C, C++ and Rust: prefer lldb, otherwise gdb 14 or newer (older gdb has no debug adapter mode)
  local native
  for _, n in ipairs({ 'lldb-dap', 'lldb-vscode' }) do
    if not native and exe(n) then native = { type = 'executable', command = n } end
  end
  if not native and exe('gdb') then
    local major = tonumber((vim.fn.system({ 'gdb', '--version' }) or ''):match('(%d+)%.%d+'))
    if major and major >= 14 then native = { type = 'executable', command = 'gdb', args = { '--interpreter=dap' } } end
  end
  if native then
    dap.adapters.native = native
    local launch = { {
      name = 'Launch executable', type = 'native', request = 'launch',
      program = function() return vim.fn.input('Executable: ', vim.fn.getcwd() .. '/', 'file') end,
      cwd = '${workspaceFolder}',
    } }
    dap.configurations.c, dap.configurations.cpp, dap.configurations.rust = launch, launch, launch
  end

  vim.fn.sign_define('DapBreakpoint', { text = '●', texthl = 'DiagnosticError' })
  vim.fn.sign_define('DapStopped', { text = '▶', texthl = 'DiagnosticWarn', linehl = 'Visual' })

  local clear = function() S.stack, S.vars = {}, {} end
  dap.listeners.after.event_output['nvgui'] = function(_, body) if body and body.output then push_out(body.output) end end
  dap.listeners.after.event_stopped['nvgui'] = function(session) fetch(session) end
  dap.listeners.after.event_continued['nvgui'] = clear
  dap.listeners.before.event_terminated['nvgui'] = clear
  dap.listeners.before.event_exited['nvgui'] = clear
  dap.listeners.on_session['nvgui'] = function(_, new) if new then S.out = {} end end
end

return M
