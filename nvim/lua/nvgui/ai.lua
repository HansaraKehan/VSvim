-- Copilot for the GUI: status, sign-in with a device code, inline suggestions and chat.
-- Everything here returns plain tables so the web view can poll it. Plugins are optional.
local M = {}
local uv = vim.uv or vim.loop

M.state = { signin = { phase = 'idle' }, chat = { phase = 'idle', messages = {} }, setup_error = nil }

local function installed(name) return uv.fs_stat((uv.os_homedir() or '') .. '/.nvgui/plugins/' .. name .. '/lua') ~= nil end

-- Plugins installed from the GUI after Neovim started are not on the runtimepath yet. Add them now,
-- otherwise require('copilot') fails and nothing ever starts until the editor is restarted.
local function ensure_rtp()
  local base = (uv.os_homedir() or '') .. '/.nvgui/plugins/'
  local have = {}
  for _, p in ipairs(vim.opt.rtp:get()) do have[p] = true end
  for _, n in ipairs({ 'plenary.nvim', 'copilot.lua', 'CopilotChat.nvim', 'nvim-dap' }) do
    local p = base .. n
    if not have[p] and uv.fs_stat(p) then vim.opt.rtp:append(p) end
  end
end

-- True while the helper is being downloaded, checked or unpacked.
local function is_active(st)
  return st ~= nil and st.state ~= nil and st.state ~= '' and st.state ~= 'idle' and st.state ~= 'ready' and st.state ~= 'failed'
end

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

-- The language server comes from npm (about 90 MB on disk). Copilot's own installer downloads a 470 MB zip
-- that takes longer than its 10 minute limit on mobile data, so it is not used.
M.state.pkg = { state = 'idle' }
local function ls_dir() return (uv.os_homedir() or '') .. '/.nvgui/copilot-ls' end
local function ls_entry() return ls_dir() .. '/node_modules/@github/copilot-language-server/dist/language-server.js' end
local function ls_ready() return uv.fs_stat(ls_entry()) ~= nil end

-- Termux reports its platform as "android". The Copilot server then looks for a native file watcher module for
-- Android, which does not exist, and quits at once with exit code 1. This small file is loaded into Node before the
-- server and, on Android only, answers with a stand-in that watches nothing. Completions and chat do not need it.
local SHIM = [[
if (process.platform === 'android') {
  const Module = require('module');
  const load = Module._load;
  Module._load = function (request) {
    if (typeof request === 'string' && /watcher\.node$/.test(request)) {
      return { writeSnapshot: async () => {}, getEventsSince: async () => [], subscribe: async () => {}, unsubscribe: async () => {} };
    }
    return load.apply(this, arguments);
  };
}
]]
local function write_shim()
  local path = ls_dir() .. '/android-shim.js'
  local ok = pcall(function()
    vim.fn.mkdir(ls_dir(), 'p')
    local f = assert(io.open(path, 'w')); f:write(SHIM); f:close()
  end)
  if not ok then return end
  local o = vim.env.NODE_OPTIONS
  if not (o and o:find(path, 1, true)) then
    vim.env.NODE_OPTIONS = (o and o ~= '' and (o .. ' ') or '') .. '--require ' .. path
  end
end

-- The last lines of Neovim's language server log, where the Copilot server's own error message ends up.
local function lsp_log_tail(n)
  local ok, name = pcall(function() return vim.lsp.log.get_filename() end)
  if not ok or not name then return '' end
  local f = io.open(name, 'r')
  if not f then return '' end
  local lines = {}
  for l in f:lines() do lines[#lines + 1] = l; if #lines > 400 then table.remove(lines, 1) end end
  f:close()
  local out = {}
  for i = math.max(1, #lines - n + 1), #lines do
    local l = lines[i]
    if #l > 400 then l = '...' .. l:sub(-400) end
    out[#out + 1] = l
  end
  return table.concat(out, '\n')
end

-- Copilot's own download cache (up to gigabytes) is not needed once the npm server is in place.
local function cleanup_old_cache()
  if M._cleaned then return end
  M._cleaned = true
  local old = vim.fn.stdpath('data') .. '/copilot.lua/lsp'
  if uv.fs_stat(old) then pcall(vim.system, { 'rm', '-rf', old }) end
end

local function install_server(done)
  if M.state.pkg.state == 'downloading' then return end
  M.state.pkg = { state = 'downloading' }
  vim.fn.mkdir(ls_dir(), 'p')
  local ok, err = pcall(vim.system, {
    'npm', 'install', '--prefix', ls_dir(), '@github/copilot-language-server',
    '--omit=optional', '--no-audit', '--no-fund', '--loglevel=error',
  }, { text = true, timeout = 30 * 60 * 1000 }, vim.schedule_wrap(function(o)
    if o.code == 0 and ls_ready() then
      M.state.pkg = { state = 'ready' }
      cleanup_old_cache()
      if done then done() end
    else
      local msg = vim.trim((o.stderr ~= '' and o.stderr) or o.stdout or '')
      M.state.pkg = { state = 'failed', error = 'npm could not download the Copilot server: ' .. (msg ~= '' and msg:sub(-300) or ('exit code ' .. tostring(o.code))) }
    end
  end))
  if not ok then M.state.pkg = { state = 'failed', error = 'Could not run npm: ' .. tostring(err) } end
end

-- Tools the Copilot language server needs. Returns the names that are missing.
local function missing_tools()
  local m = {}
  if node_major() < 22 then m[#m + 1] = 'node' end
  if vim.fn.executable('npm') ~= 1 then m[#m + 1] = 'npm' end
  return m
end

-- Returns ok, fresh. fresh is true when this call did the first setup, which already begins the download.
local function start_copilot()
  ensure_rtp()
  if vim.fn.has('nvim-0.11') == 0 then
    M.state.setup_error = 'Copilot needs Neovim 0.11 or newer. In Termux run: pkg upgrade neovim'
    return false, false
  end
  local ok, copilot = pcall(require, 'copilot')
  if not ok then
    M.state.setup_error = 'Copilot is installed but could not be loaded: ' .. tostring(copilot)
    return false, false
  end
  if not ls_ready() then return false, false end
  if M._started then return true, false end
  M._started = true
  M.state.setup_error = nil
  write_shim()
  local ok2, err = pcall(copilot.setup, {
    server = { type = 'nodejs', custom_server_filepath = ls_entry() },
    suggestion = { enabled = true, auto_trigger = true, keymap = { accept = '<M-l>', next = '<M-]>', prev = '<M-[>', dismiss = '<C-]>' } },
    panel = { enabled = false },
    filetypes = { ['*'] = true },
  })
  if not ok2 then M.state.setup_error = tostring(err); M._started = false; return false, false end
  return true, true
end

-- Installs the server if it is missing, then starts Copilot.
local function boot()
  if #missing_tools() > 0 then return end
  if ls_ready() then cleanup_old_cache(); start_copilot() else install_server(function() start_copilot() end) end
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

local hook_suggestions_late = function() end
function M.setup()
  quiet_notify()
  ensure_rtp()
  M._late_hook = true
  vim.api.nvim_create_autocmd('VimEnter', { once = true, callback = function()
    -- Copilot downloads its language server on first use, so wait until the user has allowed that.
    if consented() then boot() end
    if M.ensure_chat then M.ensure_chat() end
    hook_suggestions_late()
  end })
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
  if ls_ready() then return { state = 'ready' } end
  local p = M.state.pkg
  if p.state == 'idle' then return { state = 'idle' } end
  return { state = p.state, error = p.error }
end

-- Stops any download that is stuck and runs the Copilot client setup again, which starts a new download.
-- Never call this while a download is running: the running one would be thrown away.
local function restart_client()
  pcall(function() require('copilot.lsp.installer').reset() end)
  local ok, err = pcall(function() require('copilot.command').enable() end)
  if not ok then M.state.setup_error = tostring(err) end
end

-- The user agreed to download the language server (from github.com). Starts the download.
function M.allow_download()
  if not installed('copilot.lua') then return { ok = false, error = 'Install Copilot first.' } end
  local miss = missing_tools()
  if #miss > 0 then return { ok = false, missing = miss, error = 'Missing: ' .. table.concat(miss, ', ') } end
  pcall(function()
    vim.fn.mkdir((uv.os_homedir() or '') .. '/.nvgui', 'p')
    local f = io.open(consent_file(), 'w'); if f then f:write('ok\n'); f:close() end
  end)
  if not ls_ready() then
    install_server(function() start_copilot() end)
    return { ok = true }
  end
  local ok, fresh = start_copilot()
  if not ok then return { ok = false, error = M.state.setup_error or 'Copilot could not start.' } end
  if not fresh and not client_ready() then restart_client() end
  return { ok = true }
end

-- What the Copilot view shows. Cheap: no network, no waiting.
-- Looks up (in the background) who is signed in, so a login made earlier, or in the terminal, shows up by itself.
local check_chat_error_hook = function() end
local function refresh_user()
  if M._checking or (M._checked_at and os.time() - M._checked_at < 4) then return end
  local cl = client_ready()
  if not cl then return end
  M._checking, M._checked_at = true, os.time()
  coroutine.wrap(function()
    local ok, e, st = pcall(function() return require('copilot.api').check_status(cl, {}) end)
    M._checking = false
    if ok and not e and type(st) == 'table' then
      M.state.user = st.user
      if st.user and M.state.signin.phase ~= 'waiting' then M.state.signin = { phase = 'done', user = st.user } end
    end
  end)()
end

local refresh_models_hook = function() end
function M.info()
  if not M._restored then
    M._restored = true
    if #M.state.chat.messages == 0 then local l = M.chats_list()[1]; if l then M.chat_open(l.id) end end
  end
  check_chat_error_hook()
  if M.state.user and installed('CopilotChat.nvim') and M._chat_ready then pcall(refresh_models_hook) end
  local r = {
    installed = installed('copilot.lua'), chat_installed = installed('CopilotChat.nvim') and installed('plenary.nvim'),
    node = node_major(), server = server_type(), signin = M.state.signin, chat = M.state.chat, chat_models = M.state.chat_models, chat_model = M.state.chat_model or M.state.chat.model,
    error = M.state.setup_error, user = M.state.user, enabled = nil, installer = installer_status(),
    nvim_ok = vim.fn.has('nvim-0.11') == 1,
    missing = missing_tools(), consent = consented(), log = M.state.log,
  }
  if r.installed then
    local ok, cl = pcall(require, 'copilot.client')
    if ok then
      r.enabled = M.state.suggestions
      local ok3, c = pcall(cl.get)
      r.running = ok3 and c ~= nil
      if r.running then refresh_user() end
      if not r.error and type(cl.startup_error) == 'string' and cl.startup_error ~= '' then r.error = cl.startup_error end
    end
  end
  return r
end

local function start_client()
  if not consented() or #missing_tools() > 0 then return end
  if not ls_ready() then
    if M.state.pkg.state == 'idle' then boot() end
    return
  end
  local ok, fresh = start_copilot()
  if not ok or fresh or client_ready() then return end
  local okc, c = pcall(require, 'copilot.client')
  if okc and c.config ~= nil then pcall(c.ensure_client_started) end
end

-- Run fn(client) as soon as the language server is running. A download that is making progress is
-- waited for (up to 15 minutes, mobile data can be slow). Failure is reported as soon as it is known.
local function with_client(timeout, fn, on_fail)
  start_client()
  local waited = 0
  local timer = uv.new_timer()
  local function stop() timer:stop(); timer:close() end
  timer:start(300, 300, vim.schedule_wrap(function()
    local cl = client_ready()
    if cl then stop(); fn(cl); return end
    local st = installer_status()
    local okc, c = pcall(require, 'copilot.client')
    local serr = okc and type(c.startup_error) == 'string' and c.startup_error ~= '' and c.startup_error or M.state.setup_error
    if serr then stop(); on_fail(serr); return end
    if st and st.state == 'failed' then
      stop(); on_fail('The Copilot helper could not be downloaded: ' .. (st.error or 'unknown error')); return
    end
    waited = waited + 300
    local limit = is_active(st) and 15 * 60 * 1000 or math.min(timeout, 45000)
    if waited >= limit then
      stop()
      local tail = lsp_log_tail(8)
      on_fail('The Copilot server did not start' .. ((st and st.state ~= '' and st.state ~= 'idle') and (' (' .. st.state .. ')') or '') .. '.'
        .. (tail ~= '' and ('\nLast lines of the server log:\n' .. tail) or ''))
    end
  end))
end

function M.retry_download()
  M.state.signin = { phase = 'idle' }
  M.state.setup_error = nil
  if not ls_ready() then
    M.state.pkg = { state = 'idle' }
    install_server(function() start_copilot() end)
    return { ok = true }
  end
  local ok, fresh = start_copilot()
  if not ok then return { ok = false, error = M.state.setup_error } end
  if not fresh then restart_client() end
  return { ok = true }
end

-- Starts the GitHub device flow. The view shows signin.code and signin.url, then polls info().
function M.signin()
  if not installed('copilot.lua') then return { phase = 'error', error = 'Install Copilot first.' } end
  local s = M.state.signin
  if s.phase == 'starting' or s.phase == 'waiting' then return s end
  M.state.signin = { phase = 'starting', at = os.time() }
  with_client(120000, function(client)
    local api = require('copilot.api')
    coroutine.wrap(function()
      local ok, err = pcall(function()
        -- Every copilot.api call returns three values: err, data, ctx.
        local _, st = api.check_status(client, {})
        if type(st) == 'table' and st.user then
          M.state.user = st.user
          M.state.signin = { phase = 'done', user = st.user }
          return
        end
        local ierr, init = api.sign_in_initiate(client)
        if ierr then error('GitHub sign-in could not start: ' .. (type(ierr) == 'table' and (ierr.message or vim.inspect(ierr)) or tostring(ierr))) end
        if type(init) ~= 'table' then error('GitHub did not return a sign-in code. Check the connection.') end
        if init.status == 'AlreadySignedIn' or init.user then
          M.state.user = init.user
          M.state.signin = { phase = 'done', user = init.user }
          return
        end
        if not init.userCode then error('GitHub did not return a sign-in code. Check the connection.') end
        M.state.signin = { phase = 'waiting', code = init.userCode, url = init.verificationUri or 'https://github.com/login/device', at = os.time() }
        local cerr, res = api.sign_in_confirm(client, { userCode = init.userCode })
        if cerr then error('Sign-in was not completed: ' .. (type(cerr) == 'table' and (cerr.message or vim.inspect(cerr)) or tostring(cerr))) end
        local user = type(res) == 'table' and (res.user or (res.status == 'OK' and 'signed in')) or nil
        if user then
          M.state.user = type(user) == 'string' and user ~= 'signed in' and user or nil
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

-- The same sign-in, but for a terminal: prints the code and waits. GitHub does not accept a username and
-- password for Copilot (only this code method), so the terminal shows the code instead of asking for a password.
-- Run it with the command from cli_command(). The login is saved for the GUI too, they share the same home folder.
function M.cli_signin()
  local function say(t) io.stdout:write(t .. '\n'); io.stdout:flush() end
  local function quit(code) vim.cmd(code == 0 and 'qa!' or 'cquit ' .. code) end
  ensure_rtp()
  if not installed('copilot.lua') then say('Copilot is not installed. Install it from the Copilot panel first.'); return quit(1) end
  local miss = missing_tools()
  if #miss > 0 then say('Missing: ' .. table.concat(miss, ', ') .. '. In Termux run: pkg install nodejs'); return quit(1) end
  pcall(function()
    vim.fn.mkdir((uv.os_homedir() or '') .. '/.nvgui', 'p')
    local f = io.open(consent_file(), 'w'); if f then f:write('ok\n'); f:close() end
  end)
  if not ls_ready() then
    say('Downloading the Copilot server (about 30 MB)...')
    install_server()
    vim.wait(30 * 60 * 1000, function() return M.state.pkg.state ~= 'downloading' end, 300)
    if not ls_ready() then say((M.state.pkg and M.state.pkg.error) or 'The download failed.'); return quit(1) end
  end
  say('Starting the Copilot server...')
  local ok = start_copilot()
  if not ok then say(M.state.setup_error or 'Copilot could not start.'); return quit(1) end
  M.signin()
  local shown = false
  vim.wait(12 * 60 * 1000, function()
    local s = M.state.signin
    if s.phase == 'waiting' and not shown then
      shown = true
      say('')
      say('1. On any device open: ' .. s.url)
      say('2. Enter this code:    ' .. s.code)
      say('3. Approve. This window continues by itself.')
      say('')
    end
    return s.phase == 'done' or s.phase == 'error'
  end, 300)
  local s = M.state.signin
  if s.phase == 'done' then
    say('Signed in' .. (s.user and (' as ' .. s.user) or '') .. '. Return to the app, it shows you as signed in.')
    return quit(0)
  end
  say('Sign-in failed: ' .. (s.error or 'it took too long') .. ' Run the command again to retry.')
  quit(1)
end

-- The shell command that runs cli_signin (with the same Neovim and the same nvgui files as the GUI uses).
function M.cli_command()
  local src = debug.getinfo(1, 'S').source:sub(2)
  local dir = vim.fn.fnamemodify(src, ':h:h:h')
  return vim.fn.shellescape(vim.v.progpath) .. ' --headless --cmd ' .. vim.fn.shellescape('set rtp^=' .. vim.fn.fnameescape(dir))
    .. ' -c ' .. vim.fn.shellescape("lua require('nvgui.ai').cli_signin()")
end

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
  M._checked_at = nil
  refresh_user()
  return true
end

-- Inline suggestions on or off for every buffer. The choice is kept in ~/.nvgui/suggestions-off.
local function sugg_file() return (uv.os_homedir() or '') .. '/.nvgui/suggestions-off' end
M.state.suggestions = uv.fs_stat(sugg_file()) == nil

local function apply_suggestions()
  local on = M.state.suggestions
  for _, b in ipairs(vim.api.nvim_list_bufs()) do pcall(function() vim.b[b].copilot_suggestion_auto_trigger = on end) end
  if not on then pcall(function() require('copilot.suggestion').dismiss() end) end
end

local function hook_suggestions()
  if M._sugg_hooked then return end
  M._sugg_hooked = true
  vim.api.nvim_create_autocmd({ 'BufNew', 'BufEnter', 'BufWinEnter' }, {
    group = vim.api.nvim_create_augroup('nvgui_suggestions', { clear = true }),
    callback = function(a) pcall(function() vim.b[a.buf].copilot_suggestion_auto_trigger = M.state.suggestions end) end,
  })
  apply_suggestions()
end

hook_suggestions_late = hook_suggestions

function M.toggle(enable)
  M.state.suggestions = enable and true or false
  pcall(function()
    vim.fn.mkdir((uv.os_homedir() or '') .. '/.nvgui', 'p')
    if M.state.suggestions then os.remove(sugg_file()) else local f = io.open(sugg_file(), 'w'); if f then f:write('off\n'); f:close() end end
  end)
  hook_suggestions()
  apply_suggestions()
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

local CHAT_LOG = vim.fn.stdpath('state') .. '/CopilotChat.log'

-- Sets Copilot Chat up once. Its messages go to a log file only (a message on screen would freeze the embedded UI),
-- and that file is read below, because in headless mode Copilot Chat reports errors nowhere else.
function M.ensure_chat()
  if not installed('CopilotChat.nvim') then return nil, 'Install Copilot Chat first.' end
  ensure_rtp()
  local ok, chat = pcall(require, 'CopilotChat')
  if not ok then return nil, tostring(chat) end
  if M._chat_ready then return chat end
  -- Termux has no /tmp. Lua's standard temporary file name and plenary's curl header file both use it, so every
  -- chat request failed with "Failed to open /tmp/plenary_curl_...". Point both at a folder that exists.
  -- (Only plain Lua and libuv here: vim.fn functions may not be called from a curl callback.)
  do
    local function usable(d) return type(d) == 'string' and d ~= '' and uv.fs_stat(d) ~= nil and uv.fs_access(d, 'W') end
    local dir = vim.env.XDG_RUNTIME_DIR
    if not usable(dir) then
      dir = nil
      for _, d in ipairs({ vim.env.TMPDIR, '/tmp' }) do if usable(d) then dir = d; break end end
      if not dir then
        dir = (uv.os_homedir() or '') .. '/.nvgui/tmp'
        vim.fn.mkdir(dir, 'p')
      end
      vim.env.XDG_RUNTIME_DIR = dir
    end
    math.randomseed(os.time() + math.floor(uv.hrtime() % 100000))
    os.tmpname = function()
      return string.format('%s/nvgui_%d_%d', dir, math.floor(uv.hrtime() % 1000000000), math.random(0, 16777215))
    end
  end
  local ok2, err = pcall(chat.setup, { log_level = 'warn', log_path = CHAT_LOG, debug = false })
  if not ok2 then return nil, tostring(err) end
  pcall(function()
    local plog = require('plenary.log')
    plog.new({
      plugin = 'CopilotChat', level = 'warn', use_console = false, use_file = true, outfile = CHAT_LOG,
      fmt_msg = function(_, mode_name, src_path, src_line, msg)
        return string.format('[%-6s%s] %s:%s: %s\n', mode_name:upper(), os.date(), src_path, src_line, msg)
      end,
    }, true)
    plog.level = 'warn'
  end)
  -- Copilot Chat does not pass the streamed text on in headless mode, so listen in on the client.
  local okc, cl = pcall(require, 'CopilotChat.client')
  if okc and cl and not cl._nvgui_stream then
    cl._nvgui_stream = true
    local orig = cl.ask
    cl.ask = function(self, opts)
      local prev = opts and opts.on_progress
      if opts then
        opts.on_progress = function(msg)
          if M._stream and type(msg) == 'table' then
            local text = msg.content or ''
            vim.schedule(function() pcall(M._stream, text) end)
          end
          if prev then prev(msg) end
        end
      end
      return orig(self, opts)
    end
  end
  M._chat_ready = true
  return chat
end

-- Errors written to the Copilot Chat log since this question was asked.
local function chat_log_error(pos)
  local f = io.open(CHAT_LOG, 'r')
  if not f then return nil end
  f:seek('set', pos or 0)
  local txt = f:read('*a') or ''
  f:close()
  for line in txt:gmatch('[^\n]+') do
    local msg = line:match('^%[ERROR[^%]]*%]%s+[^:]*:%d+:%s*(.*)$') or line:match('^%[FATAL[^%]]*%]%s+[^:]*:%d+:%s*(.*)$')
      or line:match('^%[WARN[^%]]*%]%s+[^:]*:%d+:%s*(.*)$')
    if msg and msg ~= '' and not msg:find('falling back', 1, true) then return msg:sub(1, 400) end
  end
  return nil
end

local function chat_log_size()
  local st = uv.fs_stat(CHAT_LOG)
  return st and st.size or 0
end

local function check_chat_error()
  local c = M.state.chat
  if c.phase ~= 'thinking' or c.auth then return end
  local e = chat_log_error(c.log_pos)
  if e then
    c.phase = 'error'
    c.error = 'Copilot Chat failed: ' .. e
    if e:lower():find('token') or e:lower():find('auth') or e:lower():find('401') or e:lower():find('oauth') then
      c.error = c.error .. '\nTry signing out and signing in again.'
    end
  end
end

check_chat_error_hook = check_chat_error

local function chat_client()
  local ok, c = pcall(require, 'CopilotChat.client')
  return ok and c or nil
end

-- Copilot Chat remembers the model list for 5 minutes, even an empty one from a failed or too early request
-- (for example before sign-in finished). That made "Model not found" stick. This forgets it.
local function reset_chat_cache()
  local c = chat_client()
  if c and c.provider_cache then
    for _, pc in pairs(c.provider_cache) do
      pc.models, pc.models_expires_at, pc.headers, pc.expires_at, pc.infos, pc.infos_expires_at = nil, nil, nil, nil, nil, nil
    end
  end
end

local PREFER = { 'gpt-4.1', 'gpt-4o', 'gpt-5-mini', 'auto', 'claude-sonnet-4', 'gemini-2.5-pro' }
-- The chosen model if the account has it, else the best one that it does have.
local function pick_model(models, want)
  local function usable(id) local m = models[id]; return m ~= nil and m.picker ~= false end
  if want and usable(want) then return want end
  for _, id in ipairs(PREFER) do if usable(id) then return id end end
  local ids = vim.tbl_keys(models)
  table.sort(ids)
  for _, id in ipairs(ids) do if usable(id) then return id end end
  return ids[1]
end

local function load_models(client)
  local ok, m = pcall(function() return client:models() end)
  m = ok and m or {}
  if next(m) == nil then
    reset_chat_cache()
    ok, m = pcall(function() return client:models() end)
    m = ok and m or {}
  end
  return m
end

-- Loads the list of models this account can use, in the background, for the model menu.
local function refresh_models()
  if M._models_loading or (M._models_at and os.time() - M._models_at < 120) then return end
  local client = chat_client()
  if not client or not M._chat_ready then return end
  M._models_loading, M._models_at = true, os.time()
  require('plenary.async').run(function()
    local m = load_models(client)
    local list = {}
    for id, mm in pairs(m) do
      if mm.picker ~= false then list[#list + 1] = { id = id, name = mm.name or id, mult = mm.multiplier } end
    end
    table.sort(list, function(x, y) return x.id < y.id end)
    vim.schedule(function() M.state.chat_models = list; M._models_loading = false end)
  end)
end

refresh_models_hook = refresh_models

function M.chat_set_model(id)
  M.state.chat_model = (type(id) == 'string' and id ~= '') and id or nil
  return true
end

-- ---- Saved conversations: one small file per chat in ~/.nvgui/chats. Copilot Chat has no list of chats we can use
-- here, so the app keeps its own.
local function chats_dir() return (uv.os_homedir() or '') .. '/.nvgui/chats' end
local function safe_id(id) return type(id) == 'string' and id:match('^[%w_%-]+$') ~= nil end
local function chat_path(id) return chats_dir() .. '/' .. id .. '.json' end

local function new_chat()
  return { id = os.date('%Y%m%d%H%M%S') .. '-' .. math.random(100, 999), phase = 'idle', messages = {} }
end
M.state.chat = new_chat()

local function title_from(messages)
  for _, m in ipairs(messages or {}) do
    if m.role == 'user' and m.text then
      local t = m.text:gsub('%s+', ' '):gsub('^ ', '')
      return (#t > 48) and (t:sub(1, 45) .. '...') or t
    end
  end
  return 'New chat'
end

local function chat_save(c)
  if not c or not safe_id(c.id) or #(c.messages or {}) == 0 then return end
  c.title = c.title or title_from(c.messages)
  c.updated = os.time()
  pcall(function()
    vim.fn.mkdir(chats_dir(), 'p')
    local f = assert(io.open(chat_path(c.id), 'w'))
    f:write(vim.json.encode({ id = c.id, title = c.title, updated = c.updated, messages = c.messages }))
    f:close()
  end)
end

local function read_json_file(path)
  local f = io.open(path, 'r')
  if not f then return nil end
  local txt = f:read('*a'); f:close()
  local ok, d = pcall(vim.json.decode, txt)
  return ok and type(d) == 'table' and d or nil
end

local function chat_read(id)
  if not safe_id(id) then return nil end
  return read_json_file(chat_path(id))
end

function M.chats_list()
  local out = {}
  local h = uv.fs_scandir(chats_dir())
  while h do
    local name = uv.fs_scandir_next(h)
    if not name then break end
    if name:match('%.json$') then
      local d = chat_read(name:gsub('%.json$', ''))
      if d and d.id then out[#out + 1] = { id = d.id, title = d.title or title_from(d.messages), updated = d.updated or 0, count = #(d.messages or {}) } end
    end
  end
  table.sort(out, function(a, b) return a.updated > b.updated end)
  while #out > 60 do table.remove(out) end
  return out
end

function M.chat_new()
  chat_save(M.state.chat)
  M.state.chat = new_chat()
  return true
end

function M.chat_open(id)
  local d = chat_read(id)
  if not d then return false end
  chat_save(M.state.chat)
  M.state.chat = { id = d.id, title = d.title, messages = d.messages or {}, phase = 'idle' }
  return true
end

function M.chat_rename(id, title)
  if type(title) ~= 'string' or vim.trim(title) == '' then return false end
  title = vim.trim(title):sub(1, 80)
  if M.state.chat.id == id then M.state.chat.title = title; chat_save(M.state.chat); return true end
  local d = chat_read(id)
  if not d then return false end
  d.title = title
  pcall(function() local f = assert(io.open(chat_path(id), 'w')); f:write(vim.json.encode(d)); f:close() end)
  return true
end

function M.chat_delete(id)
  if not safe_id(id) then return false end
  os.remove(chat_path(id))
  if M.state.chat.id == id then M.state.chat = new_chat() end
  return true
end

function M.chat_delete_all()
  for _, c in ipairs(M.chats_list()) do os.remove(chat_path(c.id)) end
  M.state.chat = new_chat()
  return true
end

-- ---- Chat sign-in. The newer Copilot server keeps its login in its own database, not in
-- ~/.config/github-copilot/apps.json where Copilot Chat looks for it. So chat gets its own GitHub code
-- (same Copilot app, same account), done here with curl so that any network error is shown, and the token is
-- saved in that file for Copilot Chat to find.
local CHAT_CLIENT_ID = 'Iv1.b507a08c87ecfe98'

local function copilot_config_dir()
  local x = vim.env.XDG_CONFIG_HOME
  if x and x ~= '' and uv.fs_stat(x) then return x end
  return (uv.os_homedir() or '') .. '/.config'
end

local function read_json(path)
  local f = io.open(path, 'r')
  if not f then return nil end
  local txt = f:read('*a'); f:close()
  local ok, d = pcall(vim.json.decode, txt)
  return ok and type(d) == 'table' and d or nil
end

local function have_chat_token()
  local dir = copilot_config_dir() .. '/github-copilot/'
  for _, n in ipairs({ 'hosts.json', 'apps.json' }) do
    local d = read_json(dir .. n)
    if d then
      for k, v in pairs(d) do
        if k:find('github.com', 1, true) and type(v) == 'table' and v.oauth_token then return true end
      end
    end
  end
  local t = read_json(vim.fn.stdpath('data') .. '/copilot_chat/tokens.json')
  return t ~= nil and t.github_copilot ~= nil
end

local function save_chat_token(token)
  local dir = copilot_config_dir() .. '/github-copilot'
  vim.fn.mkdir(dir, 'p', 448)
  local path = dir .. '/apps.json'
  local d = read_json(path) or {}
  d['github.com:' .. CHAT_CLIENT_ID] = { user = M.state.user or 'github-user', oauth_token = token, githubAppId = CHAT_CLIENT_ID }
  local f = assert(io.open(path, 'w'))
  f:write(vim.json.encode(d)); f:close()
  pcall(uv.fs_chmod, path, 384)
end

-- POST a form with curl. cb(decoded_json) or cb(nil, error_text).
local function curl_form(url, fields, cb)
  local args = { 'curl', '-sS', '--max-time', '20', '-X', 'POST', url, '-H', 'Accept: application/json' }
  for k, v in pairs(fields) do vim.list_extend(args, { '--data-urlencode', k .. '=' .. v }) end
  local ok, err = pcall(vim.system, args, { text = true }, vim.schedule_wrap(function(o)
    if o.code ~= 0 then
      return cb(nil, vim.trim((o.stderr or '') ~= '' and o.stderr or ('curl exit code ' .. tostring(o.code))))
    end
    local okj, d = pcall(vim.json.decode, o.stdout or '')
    if not okj or type(d) ~= 'table' then return cb(nil, 'Unexpected answer from GitHub: ' .. (o.stdout or ''):sub(1, 200)) end
    cb(d)
  end))
  if not ok then cb(nil, tostring(err)) end
end

local function chat_login(c, on_done, on_fail)
  if M._chat_login then return end
  M._chat_login = true
  curl_form('https://github.com/login/device/code', { client_id = CHAT_CLIENT_ID }, function(d, err)
    if not d or not d.device_code then
      M._chat_login = false
      return on_fail('Could not start the chat sign-in: ' .. tostring(err or (d and (d.error_description or d.error)) or 'no answer from GitHub'))
    end
    c.auth = { code = d.user_code, url = d.verification_uri or 'https://github.com/login/device' }
    local interval = (tonumber(d.interval) or 5) + 1
    local deadline = os.time() + (tonumber(d.expires_in) or 900)
    local function poll()
      if M.state.chat ~= c or c.phase ~= 'thinking' then M._chat_login = false; c.auth = nil; return end  -- cleared or stopped meanwhile
      if os.time() > deadline then
        M._chat_login, c.auth = false, nil
        return on_fail('The chat sign-in code expired. Ask again.')
      end
      curl_form('https://github.com/login/oauth/access_token', {
        client_id = CHAT_CLIENT_ID, device_code = d.device_code, grant_type = 'urn:ietf:params:oauth:grant-type:device_code',
      }, function(r, e)
        if r and r.access_token then
          M._chat_login, c.auth = false, nil
          local ok, serr = pcall(save_chat_token, r.access_token)
          if not ok then return on_fail('Could not save the chat sign-in: ' .. tostring(serr)) end
          return on_done()
        end
        local code = r and r.error
        if code == 'authorization_pending' or code == 'slow_down' or (not r and e) then
          if code == 'slow_down' then interval = interval + 5 end
          return vim.defer_fn(poll, interval * 1000)
        end
        M._chat_login, c.auth = false, nil
        on_fail('Chat sign-in failed: ' .. tostring(code or e or 'unknown'))
      end)
    end
    vim.defer_fn(poll, interval * 1000)
  end)
end

-- What curl says about reaching GitHub's API, for error messages.
local function curl_probe(cb)
  local ok = pcall(vim.system, { 'curl', '-sS', '-m', '15', '-o', '/dev/null', '-w', '%{http_code}', 'https://api.github.com/' }, { text = true },
    vim.schedule_wrap(function(o)
      if o.code == 0 then cb('curl reaches GitHub (HTTP ' .. vim.trim(o.stdout or '') .. ')') else cb('curl cannot reach GitHub: ' .. vim.trim((o.stderr or '') ~= '' and o.stderr or ('exit code ' .. tostring(o.code)))) end
    end))
  if not ok then cb('curl could not be run') end
end

function M.chat_ask(prompt, history, context, ctxname)
  local chat, cerr = M.ensure_chat()
  if not chat then return { phase = 'error', error = cerr or 'Copilot Chat is not available.' } end
  if vim.fn.executable('curl') ~= 1 then
    M.state.chat = { phase = 'error', error = 'Copilot Chat needs curl. In Termux run: pkg install curl', messages = M.state.chat.messages or {} }
    return M.state.chat
  end
  local c = M.state.chat
  if c.phase == 'thinking' then return c end
  c.messages = c.messages or {}
  table.insert(c.messages, { role = 'user', text = prompt, file = (type(ctxname) == 'string' and ctxname ~= '') and ctxname or nil })
  c.phase, c.error, c.auth, c.log_pos, c.stream = 'thinking', nil, nil, chat_log_size(), ''
  c.asked_at = os.time()
  chat_save(c)
  local full = prompt
  if type(history) == 'string' and history ~= '' then full = history .. '\n\nUser: ' .. prompt end
  if type(context) == 'string' and context ~= '' then full = context .. '\n\n' .. full end
  local started = #c.messages
  local function fail(msg) vim.schedule(function() if M.state.chat == c then c.phase, c.error, c.auth = 'error', msg, nil end end) end

  local function go()
    M._stream = function(text)
      if M.state.chat == c and c.phase == 'thinking' and text ~= '' then c.stream = (c.stream or '') .. text end
    end
    local client = chat_client()
    require('plenary.async').run(function()
      local models = load_models(client)
      if next(models) == nil then
        local e = chat_log_error(c.log_pos)
        return vim.schedule(function()
          curl_probe(function(net)
            fail('Could not load the Copilot model list' .. (e and (': ' .. e) or '.') .. '\n' .. net)
          end)
        end)
      end
      local model = pick_model(models, M.state.chat_model or chat.config.model)
      vim.schedule(function()
        c.model = model
        local ok2, err = pcall(chat.ask, full, {
          headless = true,
          model = model,
          callback = function(response)
            if c.phase ~= 'thinking' then return end  -- stopped meanwhile
            local text = type(response) == 'table' and (response.content or response.message) or tostring(response or '')
            if (text == nil or text == '') and (c.stream or '') ~= '' then text = c.stream end
            table.insert(c.messages, { role = 'assistant', text = text or '' })
            c.phase, c.auth, c.stream = 'idle', nil, nil
            chat_save(c)
          end,
        })
        if not ok2 then c.phase, c.error = 'error', tostring(err) end
      end)
    end)
    -- If no reply ever arrives (offline) stop spinning and say so.
    vim.defer_fn(function()
      if M.state.chat == c and c.phase == 'thinking' and #c.messages == started then
        check_chat_error()
        if c.phase == 'thinking' then c.phase, c.error = 'error', 'No reply from Copilot Chat after 90 seconds. Check that you are online, then try again.' end
      end
    end, 90000)
  end

  if have_chat_token() then go() else chat_login(c, function() reset_chat_cache(); go() end, fail) end
  return c
end

-- Starting a new chat keeps the old one in the history.
function M.chat_clear() return M.chat_new() end

-- Stops the answer that is being written. Whatever has arrived so far is kept.
function M.chat_stop()
  local c = M.state.chat
  pcall(function() require('CopilotChat').stop() end)
  if c.phase == 'thinking' then
    local partial = c.stream or ''
    if partial ~= '' then table.insert(c.messages, { role = 'assistant', text = partial .. '\n\n_(stopped)_' }) end
    c.phase, c.stream, c.auth = 'idle', nil, nil
    chat_save(c)
  end
  return true
end

return M
