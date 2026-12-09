-- Starts language servers that are installed. Works on Neovim 0.10+ without extra plugins.
local M = {}

local servers = {
  { name = 'pyright', cmd = { 'pyright-langserver', '--stdio' }, ft = { 'python' }, root = { 'pyproject.toml', 'setup.py', 'requirements.txt', '.git' } },
  { name = 'ts_ls', cmd = { 'typescript-language-server', '--stdio' }, ft = { 'javascript', 'javascriptreact', 'typescript', 'typescriptreact' }, root = { 'package.json', 'tsconfig.json', '.git' } },
  { name = 'clangd', cmd = { 'clangd' }, ft = { 'c', 'cpp', 'objc', 'objcpp' }, root = { 'compile_commands.json', '.clangd', '.git' } },
  { name = 'lua_ls', cmd = { 'lua-language-server' }, ft = { 'lua' }, root = { '.luarc.json', '.git' } },
  { name = 'rust_analyzer', cmd = { 'rust-analyzer' }, ft = { 'rust' }, root = { 'Cargo.toml', '.git' } },
  { name = 'bashls', cmd = { 'bash-language-server', 'start' }, ft = { 'sh', 'bash' }, root = { '.git' } },
  { name = 'html', cmd = { 'vscode-html-language-server', '--stdio' }, ft = { 'html' }, root = { 'package.json', '.git' } },
  { name = 'cssls', cmd = { 'vscode-css-language-server', '--stdio' }, ft = { 'css', 'scss', 'less' }, root = { 'package.json', '.git' } },
  { name = 'jsonls', cmd = { 'vscode-json-language-server', '--stdio' }, ft = { 'json', 'jsonc' }, root = { 'package.json', '.git' } },
  { name = 'gopls', cmd = { 'gopls' }, ft = { 'go', 'gomod' }, root = { 'go.mod', '.git' } },
}

local function root_of(buf, markers)
  local name = vim.api.nvim_buf_get_name(buf)
  if name == '' then return vim.fn.getcwd() end
  local found = vim.fs.find(markers, { upward = true, path = vim.fs.dirname(name) })[1]
  return found and vim.fs.dirname(found) or vim.fn.getcwd()
end

function M.setup()
  vim.diagnostic.config({
    virtual_text = { prefix = '●', spacing = 2 },
    signs = true,
    underline = true,
    update_in_insert = false,
    severity_sort = true,
    float = { border = 'rounded' },
  })
  pcall(function() vim.opt.completeopt = { 'menu', 'menuone', 'noselect' } end)

  local group = vim.api.nvim_create_augroup('nvgui_lsp', { clear = true })
  for _, s in ipairs(servers) do
    vim.api.nvim_create_autocmd('FileType', {
      group = group,
      pattern = s.ft,
      callback = function(args)
        if vim.fn.executable(s.cmd[1]) ~= 1 then return end
        if vim.bo[args.buf].buftype ~= '' then return end
        vim.lsp.start({ name = s.name, cmd = s.cmd, root_dir = root_of(args.buf, s.root) }, { bufnr = args.buf })
      end,
    })
  end

  vim.api.nvim_create_autocmd('LspAttach', {
    group = group,
    callback = function(args)
      local id, buf = args.data.client_id, args.buf
      if vim.g.nvgui_autocomplete == false then return end
      if vim.lsp.completion and vim.lsp.completion.enable then
        pcall(vim.lsp.completion.enable, true, id, buf, { autotrigger = true })
      else
        vim.bo[buf].omnifunc = 'v:lua.vim.lsp.omnifunc'
      end
    end,
  })
end

return M
