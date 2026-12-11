-- Copilot for the GUI: status, sign-in with a device code, inline suggestions and chat.
-- Everything here returns plain tables so the web view can poll it. Plugins are optional.
local M = {}
local uv = vim.uv or vim.loop

M.state = { signin = { phase = 'idle' }, chat = { phase = 'idle', messages = {} }, setup_error = nil }

local function installed(name) return uv.fs_stat((uv.os_homedir() or '') .. '/.nvgui/plugins/' .. name) ~= nil end

-- Node 22 or newer is needed for the JavaScript language server (it uses node:sqlite).
-- Checked in the background and cached: running a process inside an RPC request can stall the editor.
local function node_major()
  if vim.fn.executable('node') ~= 1 then return 0 end
  local now = uv.now()
  if not M._node_at or now - M._node_at > 20000 then
    M._node_at = now
    pcall(vim.system, { 'node', '-p', 'process.versions.node.split(".")[0]' }, { text = true }, function(o)
      M._node = tonumber(vim.trim(o.stdout or '')) or 0
    end)
  end
  return M._node or 99 -- unknown yet: assume fine, the next poll has the real value
end

local function server_type()
  -- The prebuilt binary is linked for glibc and does not run on Termux, so prefer node there.
  if node_major() >= 22 then return 'nodejs' end
  return 'binary'
end

local function consent_file() return (uv.os_homedir() or '') .. '/.nvgui/copilot-consent' end
local function consented() return uv.fs_stat(consent_file()) ~= nil end

-- Tools the Copilot language server needs. Returns the names that are missing.
local function missing_tools()
  local m = {}
  if node_major() < 22 then m[#m + 1] = 'node' end
  for _, b in ipairs({ 'curl', 'unzip' }) do if vim.fn.executable(b) ~= 1 then m[#m + 1] = b end end
  return m
end

local function start_copilot()
  local ok, copilot = pcall(require, 'copilot')
  if not ok then return false end
  if M._started then return true end
  M._started = true
  local ok2, err = pcall(copilot.setup, {
    server = { type = 'nodejs' },
    suggestion = { enabled = true, auto_trigger = true, keymap = { accept = '<M-l>', next = '<M-]>', prev = '<M-[>', dismiss = '<C-]>' } },
    panel = { enabled = false },
    filetypes = { ['*'] = true },
  })
  if not ok2 then M.state.setup_error = tostring(err) end
  return ok2
end

-- Copilot messages go to the panel instead of the command line. A message there can make the
-- embedded UI wait for Enter, which freezes the editor.
local function quiet_notify()
  if M._qn then return end
  M._qn = true
  local orig = vim.notify
  vim.notify = function(msg, level, opts)
    if type(msg) == 'string' and (msg:find('Copilot', 1, true) or msg:find('copilot', 1, true)) then
      M.state.log = M.state.log or {}
      table.insert(M.state.log, msg)
      if #M.state.log > 20 then table.remove(M.state.log, 1) end
      return
    end
    return orig(msg, level, opts)
  end
end

function M.setup()
  quiet_notify()
  vim.api.nvim_create_autocmd('VimEnter', { once = true, callback = function()
    -- Copilot downloads its language server on first use, so wait until the user has allowed that.
    if consented() then start_copilot() end
    local ok3, chat = pcall(require, 'CopilotChat')
    -- Quiet logging: a multi-line message would make the embedded UI wait for Enter and freeze the editor.
    if ok3 then pcall(chat.setup, { log_level = 'fatal', debug = false }) end
  end })
end

-- The user agreed to download the language server (from github.com). Starts the download.
function M.allow_download()
  if not installed('copilot.lua') then return { ok = false, error = 'Install Copilot first.' } end
  local miss = missing_tools()
  if #miss > 0 then return { ok = false, missing = miss } end
  pcall(function()
    vim.fn.mkdir((uv.os_homedir() or '') .. '/.nvgui', 'p')
    local f = io.open(consent_file(), 'w'); if f then f:write('ok\n'); f:close() end
  end)
  start_copilot()
  pcall(function() require('copilot.lsp.installer').reset() end)
    pcall(function() require('copilot.client').ensure_client_started() end)
  pcall(vim.cmd, 'Copilot enable')
  return { ok = true }
end

local function client_ready()
  local ok, c = pcall(require, 'copilot.client')
  if not ok then return nil end
  local ok2, cl = pcall(c.get, true)
  if ok2 and cl then return cl end
  local ok3, cl2 = pcall(c.get)
  if ok3 then return cl2 end
  return nil
end

local function installer_status()
  local ok, inst = pcall(require, 'copilot.lsp.installer')
  if not ok or not inst.get_status then return nil end
  local ok2, st = pcall(inst.get_status)
  if not ok2 or type(st) ~= 'table' then return nil end
  return { state = tostring(st.state or ''), error = st.error and tostring(st.error) or nil }
end

-- What the Copilot view shows. Cheap: no network, no waiting.
function M.info()
  local r = {
    installed = installed('copilot.lua'), chat_installed = installed('CopilotChat.nvim') and installed('plenary.nvim'),
    node = node_major(), server = server_type(), signin = M.state.signin, chat = M.state.chat,
    error = M.state.setup_error, user = M.state.user, enabled = nil, installer = installer_status(),
    missing = missing_tools(), consent = consented(), log = M.state.log,
  }
  if r.installed then
    local ok, cl = pcall(require, 'copilot.client')
    if ok then
      local ok2, dis = pcall(cl.is_disabled)
      r.enabled = ok2 and not dis or nil
      local ok3, c = pcall(cl.get)
      r.running = ok3 and c ~= nil
    end
  end
  return r
end

local function start_client()
  if not consented() or #missing_tools() > 0 then return end
  start_copilot()
  pcall(function() require('copilot.client').ensure_client_started() end)
  pcall(vim.cmd, 'Copilot enable')
end

-- Run fn(client) as soon as the language server is running, or fail after timeout ms.
local function with_client(timeout, fn, on_fail)
  start_client()
  local waited = 0
  local timer = uv.new_timer()
  timer:start(300, 300, vim.schedule_wrap(function()
    local cl = client_ready()
    if cl then timer:stop(); timer:close(); fn(cl); return end
    waited = waited + 300
    if waited >= timeout then
      timer:stop(); timer:close()
      local st = installer_status()
      local why = st and st.error or nil
      on_fail(why and ('The Copilot helper could not be downloaded: ' .. why) or
        'The Copilot helper is not ready yet' .. ((st and st.state ~= '' and st.state ~= 'idle') and (' (' .. st.state .. ')') or '') .. '. Check the connection and try again.')
    end
  end))
end

function M.retry_download()
  pcall(function() require('copilot.lsp.installer').reset() end)
  M.state.signin = { phase = 'idle' }
  return M.allow_download()
end

-- Starts the GitHub device flow. The view shows signin.code and signin.url, then polls info().
function M.signin()
  if not installed('copilot.lua') then return { phase = 'error', error = 'Install Copilot first.' } end
  local s = M.state.signin
  if s.phase == 'starting' or s.phase == 'waiting' then return s end
  M.state.signin = { phase = 'starting' }
  with_client(120000, function(client)
    local api = require('copilot.api')
    coroutine.wrap(function()
      local ok, err = pcall(function()
        local st = api.check_status(client, {})
        if type(st) == 'table' and st.user then
          M.state.user = st.user
          M.state.signin = { phase = 'done', user = st.user }
          return
        end
        local init = api.sign_in_initiate(client)
        if type(init) ~= 'table' or not init.userCode then error('GitHub did not return a sign-in code. Check the connection.') end
        M.state.signin = { phase = 'waiting', code = init.userCode, url = init.verificationUri or 'https://github.com/login/device', at = os.time() }
        local res = api.sign_in_confirm(client, { userCode = init.userCode })
        local user = type(res) == 'table' and (res.user or res.status == 'OK' and 'signed in') or nil
        if user then
          M.state.user = type(user) == 'string' and user or nil
          M.state.signin = { phase = 'done', user = M.state.user }
        else
          error('Sign-in was not completed. Try again.')
        end
      end)
      if not ok then M.state.signin = { phase = 'error', error = tostring(err) } end
    end)()
  end, function(msg) M.state.signin = { phase = 'error', error = msg } end)
  return M.state.signin
end

function M.signin_cancel() M.state.signin = { phase = 'idle' } end

function M.signout()
  M.state.user = nil
  M.state.signin = { phase = 'idle' }
  local cl = client_ready()
  if cl then
    pcall(function() coroutine.wrap(function() require('copilot.api').sign_out(cl) end)() end)
  end
  return true
end

-- Re-checks who is signed in (used after the view opens).
function M.refresh()
  if not installed('copilot.lua') then return false end
  local cl = client_ready()
  if not cl then return false end
  coroutine.wrap(function()
    local ok, st = pcall(require('copilot.api').check_status, cl, {})
    if ok and type(st) == 'table' then
      M.state.user = st.user
      if st.user and M.state.signin.phase ~= 'waiting' then M.state.signin = { phase = 'done', user = st.user } end
    end
  end)()
  return true
end

function M.toggle(enable)
  if not installed('copilot.lua') then return false end
  local ok, sug = pcall(require, 'copilot.suggestion')
  if not ok then return false end
  pcall(vim.cmd, enable and 'Copilot enable' or 'Copilot disable')
  return true
end

-- Chat. CopilotChat does its own sign-in the first time, so the device code is captured here and shown in the view.
local function hook_notify()
  if M._hooked then return end
  local ok, notify = pcall(require, 'CopilotChat.utils.notify')
  if not ok or not notify.listen then return end
  M._hooked = true
  notify.listen(notify.MESSAGE, function(msg)
    msg = tostring(msg or '')
    local url, code = msg:match('Visit%s+(%S+)%s+and enter code:%s*(%S+)')
    if code then M.state.chat.auth = { url = url, code = code } end
  end)
end

function M.chat_ask(prompt, history)
  if not installed('CopilotChat.nvim') then return { phase = 'error', error = 'Install Copilot Chat first.' } end
  local ok, chat = pcall(require, 'CopilotChat')
  if not ok then return { phase = 'error', error = tostring(chat) } end
  local c = M.state.chat
  if c.phase == 'thinking' then return c end
  hook_notify()
  c.messages = c.messages or {}
  table.insert(c.messages, { role = 'user', text = prompt })
  c.phase, c.error, c.auth = 'thinking', nil, nil
  local full = prompt
  if type(history) == 'string' and history ~= '' then full = history .. '\n\nUser: ' .. prompt end
  local ok2, err = pcall(chat.ask, full, {
    headless = true,
    callback = function(response)
      local text = type(response) == 'table' and (response.content or response.message) or tostring(response or '')
      table.insert(c.messages, { role = 'assistant', text = text or '' })
      c.phase, c.auth = 'idle', nil
    end,
  })
  if not ok2 then c.phase, c.error = 'error', tostring(err) end
  -- If no reply ever arrives (not signed in, offline) stop spinning and say so.
  local started = #c.messages
  vim.defer_fn(function()
    if c.phase == 'thinking' and #c.messages == started and not c.auth then
      c.phase, c.error = 'error', 'No reply from Copilot Chat. Check that you are signed in and online.'
    end
  end, 45000)
  vim.defer_fn(function()
    if c.phase == 'thinking' and #c.messages == started then
      c.phase, c.error = 'error', 'Chat sign-in was not completed in time. Try again.'
    end
  end, 300000)
  return c
end

function M.chat_clear() M.state.chat = { phase = 'idle', messages = {} }; return true end

return M
