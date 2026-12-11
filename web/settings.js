// Settings registry and store. Keys and values follow VS Code's settings.json so existing files can be pasted in.
// Settings that are not wired up yet are still stored (applied: false) and shown as such.
const D = (key, type, def, cat, sub, desc, o) => Object.assign({ key, type, default: def, cat, sub, desc, applied: true }, o || {});
const N = { applied: false };
const TE = 'Text Editor', WB = 'Workbench', WI = 'Window', FE = 'Features', GU = 'Nvim GUI';

export const DEFS = [
  D('editor.fontSize', 'number', 14, TE, 'Font', 'Controls the font size in pixels.', { min: 6, max: 40 }),
  D('editor.fontFamily', 'string', 'Consolas, "Courier New", monospace', TE, 'Font', 'Controls the font family.'),
  D('editor.lineHeight', 'number', 0, TE, 'Font', 'Controls the line height. 0 computes it from the font size; values below 8 are a multiplier, larger values are pixels.', { min: 0, max: 100 }),
  D('editor.fontWeight', 'enum', 'normal', TE, 'Font', 'Controls the font weight. Many phone fonts only have normal and bold; use Text Thickness for in-between steps.', { enum: ['normal', '100', '200', '300', '400', '500', '600', '700', '800', '900', 'bold'] }),
  D('nvgui.textThickness', 'enum', 'Regular', TE, 'Font', 'Makes editor text thicker so it is easier to read on a small screen. Works with any font.', { enum: ['Regular', 'Medium', 'Semi-bold', 'Bold', 'Extra bold'] }),
  D('nvgui.syntaxPalette', 'enum', 'Default', TE, 'Syntax colors', 'Color palette for the code text. Default keeps the colors of the color theme.', { enum: ['Default', 'Vivid', 'Soft', 'Monokai', 'One Dark', 'Dracula', 'Solarized Dark'] }),
  D('nvgui.syntaxSaturation', 'number', 0, TE, 'Syntax colors', 'Makes the code colors stronger (positive) or softer (negative), in percent. Try 25 for a little more color on a phone screen.', { min: -80, max: 100 }),
  D('editor.fontLigatures', 'boolean', false, TE, 'Font', 'Enables font ligatures.', N),
  D('editor.cursorStyle', 'enum', 'line', TE, 'Cursor', 'Controls the cursor style.', { enum: ['line', 'block', 'underline', 'line-thin', 'block-outline', 'underline-thin'] }),
  D('editor.cursorBlinking', 'enum', 'blink', TE, 'Cursor', 'Controls the cursor animation style.', { enum: ['blink', 'smooth', 'phase', 'expand', 'solid'] }),
  D('editor.cursorWidth', 'number', 0, TE, 'Cursor', 'Controls the width of the cursor when cursorStyle is line.', N),
  D('editor.cursorSurroundingLines', 'number', 0, TE, 'Cursor', 'Minimal number of lines kept above and below the cursor.', { min: 0, max: 50 }),
  D('editor.tabSize', 'number', 4, TE, 'Indentation', 'The number of spaces a tab is equal to.', { min: 1, max: 16 }),
  D('editor.insertSpaces', 'boolean', true, TE, 'Indentation', 'Insert spaces when pressing Tab.'),
  D('editor.detectIndentation', 'boolean', true, TE, 'Indentation', 'Detect tabSize and insertSpaces from the file contents.', N),
  D('editor.autoIndent', 'enum', 'full', TE, 'Indentation', 'Controls automatic indentation.', { enum: ['none', 'keep', 'brackets', 'advanced', 'full'], applied: false }),
  D('editor.formatOnSave', 'boolean', false, TE, 'Formatting', 'Format a file on save using the language server.'),
  D('editor.formatOnPaste', 'boolean', false, TE, 'Formatting', 'Format pasted content.', N),
  D('editor.wordWrap', 'enum', 'off', TE, 'Display', 'Controls how lines should wrap.', { enum: ['off', 'on', 'wordWrapColumn', 'bounded'] }),
  D('editor.wordWrapColumn', 'number', 80, TE, 'Display', 'Controls the wrapping column.', N),
  D('editor.lineNumbers', 'enum', 'on', TE, 'Display', 'Controls the display of line numbers.', { enum: ['on', 'off', 'relative', 'interval'] }),
  D('editor.renderWhitespace', 'enum', 'selection', TE, 'Display', 'Controls how whitespace is rendered.', { enum: ['none', 'boundary', 'selection', 'trailing', 'all'] }),
  D('editor.renderLineHighlight', 'enum', 'line', TE, 'Display', 'Controls how the current line is highlighted.', { enum: ['none', 'gutter', 'line', 'all'] }),
  D('editor.rulers', 'array', [], TE, 'Display', 'Vertical rulers drawn after a number of columns, for example 80, 120.'),
  D('editor.matchBrackets', 'enum', 'always', TE, 'Display', 'Highlight matching brackets.', { enum: ['always', 'near', 'never'] }),
  D('nvgui.overviewRuler', 'boolean', true, TE, 'Display', 'Show the position bar on the right edge of the editor. It shows where you are in the file, marks errors and warnings, and can be dragged to jump.'),
  D('editor.minimap.enabled', 'boolean', true, TE, 'Display', 'Controls whether the minimap is shown.', N),
  D('editor.scrollBeyondLastLine', 'boolean', true, TE, 'Display', 'Controls whether the editor scrolls beyond the last line.', N),
  D('editor.smoothScrolling', 'boolean', false, TE, 'Display', 'Animate scrolling.', N),
  D('editor.guides.indentation', 'boolean', true, TE, 'Display', 'Controls whether indentation guides are shown.', N),
  D('editor.bracketPairColorization.enabled', 'boolean', true, TE, 'Display', 'Colorize matching bracket pairs.', N),
  D('editor.stickyScroll.enabled', 'boolean', false, TE, 'Display', 'Show the current scopes at the top while scrolling.', N),
  D('editor.quickSuggestions', 'boolean', true, TE, 'Suggestions', 'Show suggestions while typing.'),
  D('editor.suggestOnTriggerCharacters', 'boolean', true, TE, 'Suggestions', 'Show suggestions when a trigger character is typed.', N),
  D('editor.acceptSuggestionOnEnter', 'enum', 'on', TE, 'Suggestions', 'Accept suggestions with Enter.', { enum: ['on', 'smart', 'off'], applied: false }),
  D('editor.hover.enabled', 'boolean', true, TE, 'Suggestions', 'Show hover information, including error messages.'),
  D('editor.parameterHints.enabled', 'boolean', true, TE, 'Suggestions', 'Show parameter hints while typing.', N),
  D('editor.mouseWheelZoom', 'boolean', false, TE, 'Mouse', 'Zoom the editor font with Ctrl and the mouse wheel.'),

  D('files.autoSave', 'enum', 'off', TE, 'Files', 'Controls auto save of modified files.', { enum: ['off', 'afterDelay', 'onFocusChange', 'onWindowChange'] }),
  D('files.autoSaveDelay', 'number', 1000, TE, 'Files', 'Delay in milliseconds before auto save when set to afterDelay.', { min: 100, max: 60000 }),
  D('files.trimTrailingWhitespace', 'boolean', false, TE, 'Files', 'Trim trailing whitespace on save.'),
  D('files.insertFinalNewline', 'boolean', false, TE, 'Files', 'Insert a final newline at the end of the file when saving.'),
  D('files.eol', 'enum', 'auto', TE, 'Files', 'The default end of line character.', { enum: ['auto', '\n', '\r\n'] }),
  D('files.encoding', 'string', 'utf8', TE, 'Files', 'The default character set encoding.', N),

  D('workbench.colorTheme', 'enum', 'Default Dark Modern', WB, 'Appearance', 'Specifies the color theme used in the workbench.', { enum: ['Default Dark Modern', 'Default Light Modern', 'Default Dark+', 'Default Light+', 'Default High Contrast'] }),
  D('workbench.sideBar.location', 'enum', 'left', WB, 'Appearance', 'Controls the location of the primary side bar and activity bar.', { enum: ['left', 'right'] }),
  D('workbench.activityBar.location', 'enum', 'default', WB, 'Appearance', 'Controls the location of the activity bar: beside the side bar, above or below the workbench, or hidden.', { enum: ['default', 'top', 'bottom', 'hidden'] }),
  D('workbench.statusBar.visible', 'boolean', true, WB, 'Appearance', 'Controls the visibility of the status bar.'),
  D('workbench.layoutControl.enabled', 'boolean', true, WB, 'Appearance', 'Show layout buttons in the title bar.'),
  D('workbench.editor.showTabs', 'enum', 'multiple', WB, 'Editor Management', 'Controls whether opened editors show as tabs.', { enum: ['multiple', 'single', 'none'] }),
  D('workbench.editor.highlightModifiedTabs', 'boolean', false, WB, 'Editor Management', 'Highlight tabs with unsaved changes.', N),
  D('breadcrumbs.enabled', 'boolean', true, WB, 'Appearance', 'Show the file path above the editor.'),
  D('workbench.startupEditor', 'enum', 'welcomePage', WB, 'Appearance', 'Controls which editor is shown at startup.', { enum: ['none', 'welcomePage', 'newUntitledFile'], applied: false }),

  D('window.menuBarVisibility', 'enum', 'classic', WI, 'Window', 'Control the visibility of the menu bar. compact folds it into one menu button.', { enum: ['classic', 'visible', 'toggle', 'hidden', 'compact'] }),
  D('window.commandCenter', 'boolean', true, WI, 'Window', 'Show the command center (the search box) in the title bar.'),
  D('window.zoomLevel', 'number', 0, WI, 'Window', 'Zoom level of the window. Use Zoom In and Zoom Out to change the editor text size.', N),

  D('search.smartCase', 'boolean', false, FE, 'Search', 'Search case-insensitively if the pattern is all lowercase.'),
  D('search.useIgnoreFiles', 'boolean', true, FE, 'Search', 'Respect .gitignore files when searching.'),
  D('git.enabled', 'boolean', true, FE, 'Git', 'Whether git is enabled.'),
  D('git.confirmSync', 'boolean', true, FE, 'Git', 'Confirm before synchronizing git repositories.'),
  D('git.untrackedChanges', 'enum', 'mixed', FE, 'Git', 'Controls how untracked changes behave.', { enum: ['mixed', 'separate', 'hidden'] }),
  D('terminal.integrated.fontSize', 'number', 14, FE, 'Terminal', 'Controls the font size of the terminal.', { min: 6, max: 40 }),
  D('terminal.integrated.fontWeight', 'enum', 'normal', FE, 'Terminal', 'Controls the font weight of the terminal text.', { enum: ['normal', '500', '600', 'bold'] }),
  D('terminal.integrated.fontFamily', 'string', '', FE, 'Terminal', 'Controls the font family of the terminal. Empty uses the editor font.'),
  D('terminal.integrated.cursorStyle', 'enum', 'block', FE, 'Terminal', 'Controls the style of the terminal cursor.', { enum: ['block', 'line', 'underline'] }),
  D('terminal.integrated.cursorBlinking', 'boolean', false, FE, 'Terminal', 'Controls whether the terminal cursor blinks.'),
  D('terminal.integrated.scrollback', 'number', 1000, FE, 'Terminal', 'Controls the maximum number of lines the terminal keeps in its buffer.', { min: 100, max: 100000 }),
  D('terminal.integrated.defaultProfile.linux', 'string', '', FE, 'Terminal', 'Path of the shell to start. Empty uses the default shell.'),
  D('explorer.confirmDelete', 'boolean', true, FE, 'Explorer', 'Confirm before deleting files.', N),
  D('explorer.sortOrder', 'enum', 'default', FE, 'Explorer', 'Controls the sort order of files and folders.', { enum: ['default', 'mixed', 'filesFirst', 'type', 'modified'], applied: false }),

  D('nvgui.editorMode', 'enum', 'vscode', GU, 'Editing', 'vscode edits like VS Code (no modes, Shift+arrows select). vim keeps Neovim modal editing.', { enum: ['vscode', 'vim'] }),
  D('nvgui.backend.autoStart', 'boolean', true, GU, 'Backend', 'Start the editor backend in Termux by itself when the app opens.'),
  D('nvgui.backend.idleMinutes', 'number', 15, GU, 'Backend', 'Stop the backend after this many minutes without the app connected. 0 keeps it running. Unsaved text is saved first.', { min: 0, max: 1440 }),
  D('nvgui.backend.projectFolder', 'string', '', GU, 'Backend', 'Folder the editor opens. Empty uses the Termux home folder. Takes effect the next time the backend starts.'),
  D('nvgui.android.hideStatusBar', 'boolean', false, GU, 'Android', 'Hide the Android status bar (immersive mode).'),
  D('nvgui.extraKeys.visible', 'boolean', true, GU, 'Touch', 'Show the row of extra keys above the status bar.'),
  D('nvgui.diagnostics.errorLens', 'boolean', false, GU, 'Problems', 'Show error messages at the end of the line, as Error Lens does.'),
  D('nvgui.diagnostics.hoverDelay', 'number', 400, GU, 'Problems', 'Milliseconds before the error message under the cursor opens.', { min: 100, max: 5000 }),
  D('nvgui.autoHide.menuBar', 'boolean', false, GU, 'Auto hide', 'Hide the menu bar until you point at the top edge.'),
  D('nvgui.autoHide.tabs', 'boolean', false, GU, 'Auto hide', 'Hide the editor tabs until you point at the top of the editor.'),
  D('nvgui.autoHide.activityBar', 'boolean', false, GU, 'Auto hide', 'Hide the activity bar until you point at its edge.'),
  D('nvgui.autoHide.sideBar', 'boolean', false, GU, 'Auto hide', 'Hide the primary side bar until you point at its edge.'),
  D('nvgui.autoHide.secondarySideBar', 'boolean', false, GU, 'Auto hide', 'Hide the secondary side bar until you point at its edge.'),
  D('nvgui.autoHide.panel', 'boolean', false, GU, 'Auto hide', 'Hide the bottom panel until you point at its edge.'),
  D('nvgui.autoHide.topPanel', 'boolean', false, GU, 'Auto hide', 'Hide the top panel until you point at its edge.'),
  D('nvgui.autoHide.statusBar', 'boolean', false, GU, 'Auto hide', 'Hide the status bar until you point at the bottom edge.'),
];

// JSON with comments and trailing commas, as VS Code allows in settings.json.
export function parseJsonc(text) {
  let out = '', i = 0, inStr = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') { out += n || ''; i += 2; continue; }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++; i += 2; continue; }
    out += c;
    i++;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1').trim() || '{}');
}

export function coerce(def, v) {
  if (!def) return v;
  if (def.type === 'boolean') return v === true || v === 'true';
  if (def.type === 'number') {
    let n = Number(v);
    if (!Number.isFinite(n)) return undefined;
    if (def.min != null) n = Math.max(def.min, n);
    if (def.max != null) n = Math.min(def.max, n);
    return n;
  }
  if (def.type === 'enum') return def.enum.includes(v) ? v : undefined;
  if (def.type === 'array') {
    if (Array.isArray(v)) return v;
    return String(v).split(/[\s,]+/).filter(Boolean).map((x) => (Number.isFinite(Number(x)) ? Number(x) : x));
  }
  return String(v);
}

export function createSettings() {
  let over = {}, extra = {}, saver = null, timer = 0;
  const subs = [];
  const byKey = new Map(DEFS.map((d) => [d.key, d]));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const api = {
    defs: DEFS,
    def: (k) => byKey.get(k),
    get(k) {
      if (k in over) return over[k];
      const d = byKey.get(k);
      return d ? d.default : extra[k];
    },
    isModified: (k) => k in over,
    set(k, v) {
      const d = byKey.get(k);
      const val = coerce(d, v);
      if (val === undefined) return false;
      const before = api.get(k);
      if (d && same(val, d.default)) delete over[k]; else if (d) over[k] = val; else extra[k] = val;
      if (!same(before, api.get(k))) { fire([k]); save(); }
      return true;
    },
    reset(k) { delete over[k]; delete extra[k]; fire([k]); save(); },
    // Replaces everything from settings.json text; listeners get the keys whose value changed.
    load(text) {
      const data = parseJsonc(text);
      const before = {};
      const keys = new Set([...Object.keys(over), ...Object.keys(extra), ...Object.keys(data)]);
      keys.forEach((k) => { before[k] = api.get(k); });
      over = {}; extra = {};
      for (const [k, v] of Object.entries(data)) {
        const d = byKey.get(k);
        if (!d) { extra[k] = v; continue; }
        const val = coerce(d, v);
        if (val !== undefined && !same(val, d.default)) over[k] = val;
      }
      const changed = [...keys].filter((k) => !same(before[k], api.get(k)));
      if (changed.length) fire(changed);
      return changed;
    },
    text() { return JSON.stringify(Object.assign({}, extra, over), null, 2) + '\n'; },
    onChange(fn) { subs.push(fn); },
    attach(fn) { saver = fn; },
  };
  function fire(keys) { subs.forEach((fn) => { try { fn(keys, api); } catch (e) { /* a listener must not break settings */ } }); }
  function save() {
    if (!saver) return;
    clearTimeout(timer);
    timer = setTimeout(() => saver(api.text()), 400);
  }
  return api;
}
