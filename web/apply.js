// Turns settings into what the editor and the interface need. Pure functions, so they can be tested.
import { themeFor } from './themes.js';

// Options object for require('nvgui').configure in Neovim.
export function nvimOptions(get) {
  return {
    tabstop: get('editor.tabSize'),
    expandtab: !!get('editor.insertSpaces'),
    wrap: get('editor.wordWrap') !== 'off',
    lineNumbers: get('editor.lineNumbers'),
    whitespace: get('editor.renderWhitespace'),
    rulers: get('editor.rulers') || [],
    scrolloff: get('editor.cursorSurroundingLines'),
    lineHighlight: get('editor.renderLineHighlight'),
    matchBrackets: get('editor.matchBrackets'),
    quickSuggestions: !!get('editor.quickSuggestions'),
    hover: !!get('editor.hover.enabled'),
    hoverDelay: get('nvgui.diagnostics.hoverDelay'),
    errorLens: !!get('nvgui.diagnostics.errorLens'),
    formatOnSave: !!get('editor.formatOnSave'),
    trimWhitespace: !!get('files.trimTrailingWhitespace'),
    finalNewline: !!get('files.insertFinalNewline'),
    eol: get('files.eol'),
    autoSave: get('files.autoSave'),
    autoSaveDelay: get('files.autoSaveDelay'),
    editorMode: get('nvgui.editorMode'),
  };
}

// Editor grid options: font, line height, cursor.
export function gridOptions(get) {
  const lh = Number(get('editor.lineHeight')) || 0;
  return {
    fontPx: get('editor.fontSize'),
    family: get('editor.fontFamily'),
    lineHeight: lh,
    cursorStyle: get('editor.cursorStyle'),
    cursorBlinking: get('editor.cursorBlinking'),
    vscodeMode: get('nvgui.editorMode') === 'vscode',
    ...textStyle(get('editor.fontWeight'), get('nvgui.textThickness')),
  };
}

// Text thickness presets: a font weight plus an outline width (in pixels) drawn around each letter.
const THICKNESS = { Regular: [null, 0], Medium: [null, 0.3], 'Semi-bold': [null, 0.6], Bold: ['bold', 0], 'Extra bold': ['bold', 0.5] };
export function textStyle(fontWeight, thickness) {
  const [w, stroke] = THICKNESS[thickness] || THICKNESS.Regular;
  return { weight: w || fontWeight || 'normal', stroke };
}

// Menu bar display: how it is shown for a given window width.
export function menuBarMode(setting, narrow) {
  if (setting === 'hidden') return 'hidden';
  if (setting === 'compact' || (narrow && setting !== 'toggle')) return 'compact';
  return setting === 'toggle' ? 'toggle' : 'inline';
}

// Which components are auto hidden (revealed when you point at their edge).
export function autoHide(get) {
  return {
    menuBar: !!get('nvgui.autoHide.menuBar') || get('window.menuBarVisibility') === 'toggle',
    tabs: !!get('nvgui.autoHide.tabs'),
    activityBar: !!get('nvgui.autoHide.activityBar'),
    left: false, right: false,
    sideBar: !!get('nvgui.autoHide.sideBar'),
    secondarySideBar: !!get('nvgui.autoHide.secondarySideBar'),
    bottom: !!get('nvgui.autoHide.panel'),
    top: !!get('nvgui.autoHide.topPanel'),
    statusBar: !!get('nvgui.autoHide.statusBar'),
  };
}

// Which dock is the primary side bar, and which is the secondary one.
export function sideDocks(get) {
  const primary = get('workbench.sideBar.location') === 'right' ? 'right' : 'left';
  return { primary, secondary: primary === 'left' ? 'right' : 'left' };
}

export const nvimTheme = (name) => themeFor(name).nvim;

// Grid cursor shape for the vscode editing mode, from editor.cursorStyle.
export function cursorShape(style) {
  const m = { line: ['vertical', 18], 'line-thin': ['vertical', 8], block: ['block', 100], 'block-outline': ['block', 100], underline: ['horizontal', 18], 'underline-thin': ['horizontal', 8] };
  return m[style] || m.line;
}
