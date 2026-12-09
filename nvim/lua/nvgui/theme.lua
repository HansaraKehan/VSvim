-- Color schemes modeled on VS Code's built-in themes. Palette values are approximations of the originals.
local M = {}

local dark = {
  dark = true, bg = '#1F1F1F', fg = '#CCCCCC', dim = '#6E7681', line = '#262626', sel = '#264F78', widget = '#202020',
  border = '#2B2B2B', comment = '#6A9955', str = '#CE9178', num = '#B5CEA8', kw = '#569CD6', ctl = '#C586C0', fn = '#DCDCAA',
  var = '#9CDCFE', type = '#4EC9B0', const = '#4FC1FF', op = '#D4D4D4', esc = '#D7BA7D',
  err = '#F14C4C', warn = '#CCA700', info = '#3794FF', hint = '#B0B0B0', add = '#2EA043', mod = '#0078D4', del = '#F85149',
  pmenusel = '#04395E', pmenuselfg = '#FFFFFF', search = '#515C6A', status = '#181818', tab = '#181818',
  diffadd = '#1F3A25', diffchange = '#1D2F44', diffdelete = '#4B1818', diffbg = '#264F78', float = '#454545',
}
local light = {
  dark = false, bg = '#FFFFFF', fg = '#3B3B3B', dim = '#8E8E8E', line = '#F2F2F2', sel = '#ADD6FF', widget = '#F8F8F8',
  border = '#E5E5E5', comment = '#008000', str = '#A31515', num = '#098658', kw = '#0000FF', ctl = '#AF00DB', fn = '#795E26',
  var = '#001080', type = '#267F99', const = '#0070C1', op = '#000000', esc = '#EE0000',
  err = '#E51400', warn = '#BF8803', info = '#1A85FF', hint = '#6E7681', add = '#587C0C', mod = '#005FB8', del = '#AD0707',
  pmenusel = '#0060C0', pmenuselfg = '#FFFFFF', search = '#F5D6A8', status = '#F8F8F8', tab = '#F8F8F8',
  diffadd = '#DCEFD3', diffchange = '#DDE9F7', diffdelete = '#F8D7D7', diffbg = '#ADD6FF', float = '#C8C8C8',
}
local function extend(base, o) return vim.tbl_extend('force', base, o) end

M.palettes = {
  dark_modern = dark,
  dark_plus = extend(dark, { bg = '#1E1E1E', line = '#282828', widget = '#252526', border = '#3C3C3C', pmenusel = '#094771', status = '#007ACC', tab = '#2D2D2D', mod = '#007ACC' }),
  light_modern = light,
  light_plus = extend(light, { border = '#E7E7E7', widget = '#F3F3F3', status = '#007ACC', tab = '#ECECEC', mod = '#007ACC' }),
  hc = extend(dark, { bg = '#000000', fg = '#FFFFFF', line = '#101010', widget = '#0C141F', border = '#6FC3DF', dim = '#9A9A9A', sel = '#1B3A5C', status = '#000000', tab = '#000000', pmenusel = '#1B3A5C' }),
}

-- opts.syntax (optional) replaces the code colors: comment, str, num, kw, ctl, fn, var, type, const, op, esc.
function M.apply(name, opts)
  local c = vim.tbl_extend('force', {}, M.palettes[name] or M.palettes.dark_modern)
  if opts and type(opts.syntax) == 'table' then
    for k, v in pairs(opts.syntax) do c[k] = v end
  end
  vim.cmd('highlight clear')
  if vim.fn.exists('syntax_on') == 1 then vim.cmd('syntax reset') end
  vim.g.colors_name = 'vscode-' .. (name or 'dark_modern')
  vim.o.background = c.dark and 'dark' or 'light'
  local function hl(g, o) vim.api.nvim_set_hl(0, g, o) end

  hl('Normal', { fg = c.fg, bg = c.bg })
  hl('NormalNC', { fg = c.fg, bg = c.bg })
  hl('NormalFloat', { fg = c.fg, bg = c.widget })
  hl('FloatBorder', { fg = c.float, bg = c.widget })
  hl('SignColumn', { bg = c.bg })
  hl('LineNr', { fg = c.dim })
  hl('CursorLineNr', { fg = c.fg })
  hl('CursorLine', { bg = c.line })
  hl('ColorColumn', { bg = c.line })
  hl('Visual', { bg = c.sel })
  hl('Search', { bg = c.search })
  hl('IncSearch', { bg = '#9E6A03', fg = '#FFFFFF' })
  hl('CurSearch', { bg = '#9E6A03', fg = '#FFFFFF' })
  hl('MatchParen', { bg = c.dark and '#3A3D41' or '#C8C8C8', bold = true })
  hl('WinSeparator', { fg = c.border })
  hl('VertSplit', { fg = c.border })
  hl('Folded', { fg = c.dim, bg = c.line })
  hl('NonText', { fg = c.dark and '#404040' or '#D3D3D3' })
  hl('Whitespace', { fg = c.dark and '#404040' or '#D3D3D3' })
  hl('EndOfBuffer', { fg = c.bg })
  hl('Directory', { fg = c.const })
  hl('Title', { fg = c.kw, bold = true })
  hl('Pmenu', { fg = c.fg, bg = c.widget })
  hl('PmenuSel', { fg = c.pmenuselfg, bg = c.pmenusel })
  hl('PmenuSbar', { bg = c.border })
  hl('PmenuThumb', { bg = c.dim })
  hl('StatusLine', { fg = c.fg, bg = c.status })
  hl('StatusLineNC', { fg = c.dim, bg = c.status })
  hl('TabLine', { fg = c.dim, bg = c.tab })
  hl('TabLineSel', { fg = c.fg, bg = c.bg })
  hl('TabLineFill', { bg = c.tab })
  hl('ErrorMsg', { fg = c.err })
  hl('WarningMsg', { fg = c.warn })
  hl('MoreMsg', { fg = c.type })
  hl('Question', { fg = c.type })

  hl('Comment', { fg = c.comment, italic = true })
  hl('String', { fg = c.str })
  hl('Character', { fg = c.str })
  hl('Number', { fg = c.num })
  hl('Float', { fg = c.num })
  hl('Boolean', { fg = c.kw })
  hl('Constant', { fg = c.const })
  hl('Identifier', { fg = c.var })
  hl('Function', { fg = c.fn })
  hl('Statement', { fg = c.ctl })
  hl('Conditional', { fg = c.ctl })
  hl('Repeat', { fg = c.ctl })
  hl('Label', { fg = c.ctl })
  hl('Exception', { fg = c.ctl })
  hl('Keyword', { fg = c.kw })
  hl('Operator', { fg = c.op })
  hl('PreProc', { fg = c.ctl })
  hl('Include', { fg = c.ctl })
  hl('Define', { fg = c.ctl })
  hl('Macro', { fg = c.kw })
  hl('Type', { fg = c.type })
  hl('StorageClass', { fg = c.kw })
  hl('Structure', { fg = c.type })
  hl('Typedef', { fg = c.type })
  hl('Special', { fg = c.esc })
  hl('SpecialChar', { fg = c.esc })
  hl('Delimiter', { fg = c.op })
  hl('Todo', { fg = '#FFFFFF', bg = c.mod, bold = true })
  hl('Error', { fg = c.err })

  hl('@variable', { fg = c.var })
  hl('@variable.builtin', { fg = c.kw })
  hl('@variable.parameter', { fg = c.var })
  hl('@property', { fg = c.var })
  hl('@constant', { fg = c.const })
  hl('@constant.builtin', { fg = c.kw })
  hl('@function.call', { fg = c.fn })
  hl('@function.method', { fg = c.fn })
  hl('@keyword.return', { fg = c.ctl })
  hl('@keyword.conditional', { fg = c.ctl })
  hl('@keyword.repeat', { fg = c.ctl })
  hl('@keyword.import', { fg = c.ctl })
  hl('@type.builtin', { fg = c.kw })
  hl('@string.escape', { fg = c.esc })
  hl('@tag', { fg = c.kw })
  hl('@tag.attribute', { fg = c.var })
  hl('@punctuation', { fg = c.op })
  hl('@operator', { fg = c.op })

  hl('DiagnosticError', { fg = c.err })
  hl('DiagnosticWarn', { fg = c.warn })
  hl('DiagnosticInfo', { fg = c.info })
  hl('DiagnosticHint', { fg = c.hint })
  hl('DiagnosticVirtualTextError', { fg = c.err, bg = c.dark and '#3A1D1D' or '#FDEBEB' })
  hl('DiagnosticVirtualTextWarn', { fg = c.warn, bg = c.dark and '#352F14' or '#FBF3DA' })
  hl('DiagnosticVirtualTextInfo', { fg = c.info, bg = c.dark and '#12283D' or '#E4F0FD' })
  hl('DiagnosticUnderlineError', { undercurl = true, sp = c.err })
  hl('DiagnosticUnderlineWarn', { undercurl = true, sp = c.warn })
  hl('DiagnosticUnderlineInfo', { undercurl = true, sp = c.info })
  hl('DiagnosticUnderlineHint', { undercurl = true, sp = c.hint })
  hl('DiffAdd', { bg = c.diffadd })
  hl('DiffChange', { bg = c.diffchange })
  hl('DiffDelete', { bg = c.diffdelete })
  hl('DiffText', { bg = c.diffbg })
  hl('GitSignsAdd', { fg = c.add })
  hl('GitSignsChange', { fg = c.mod })
  hl('GitSignsDelete', { fg = c.del })
  hl('Added', { fg = c.add })
  hl('Changed', { fg = c.mod })
  hl('Removed', { fg = c.del })
end

return M
