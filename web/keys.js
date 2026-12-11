// Keyboard shortcuts with VS Code's default bindings, chords such as "ctrl+k ctrl+s", and keybindings.json overrides.
// A third value of 'edit' marks editing shortcuts, which are switched off in vim editing mode.
export const DEFAULT_KEYS = [
  ['f1', 'workbench.action.showCommands'], ['ctrl+shift+p', 'workbench.action.showCommands'],
  ['ctrl+p', 'workbench.action.quickOpen'], ['ctrl+g', 'workbench.action.gotoLine'],
  ['ctrl+shift+o', 'workbench.action.gotoSymbol'], ['ctrl+t', 'workbench.action.showAllSymbols'],
  ['ctrl+b', 'workbench.action.toggleSidebarVisibility'], ['ctrl+alt+b', 'workbench.action.toggleAuxiliaryBar'],
  ['ctrl+j', 'workbench.action.togglePanel'], ['ctrl+`', 'workbench.action.terminal.toggleTerminal'],
  ['ctrl+shift+`', 'workbench.action.terminal.new'], ['ctrl+k z', 'workbench.action.toggleZenMode'],
  ['ctrl+shift+e', 'workbench.view.explorer'], ['ctrl+shift+f', 'workbench.view.search'], ['ctrl+shift+g', 'workbench.view.scm'],
  ['ctrl+shift+d', 'workbench.view.debug'], ['ctrl+shift+x', 'workbench.view.extensions'],
  ['ctrl+shift+m', 'workbench.actions.view.problems'], ['ctrl+shift+u', 'workbench.action.output.toggleOutput'],
  ['ctrl+shift+y', 'workbench.debug.action.toggleRepl'],
  ['ctrl+s', 'workbench.action.files.save'], ['ctrl+shift+s', 'workbench.action.files.saveAs'], ['ctrl+k s', 'workbench.action.files.saveAll'], ['ctrl+k ctrl+o', 'workbench.action.files.openFolder'],
  ['ctrl+n', 'workbench.action.files.newUntitledFile'], ['ctrl+o', 'workbench.action.files.openFile'],
  ['ctrl+w', 'workbench.action.closeActiveEditor'], ['ctrl+f4', 'workbench.action.closeActiveEditor'],
  ['ctrl+pagedown', 'workbench.action.nextEditor'], ['ctrl+pageup', 'workbench.action.previousEditor'],
  ['ctrl+tab', 'workbench.action.nextEditor'], ['ctrl+shift+tab', 'workbench.action.previousEditor'],
  ['ctrl+\\', 'workbench.action.splitEditor'], ['ctrl+,', 'workbench.action.openSettings'], ['ctrl+k ctrl+s', 'workbench.action.openGlobalKeybindings'],
  ['alt+left', 'workbench.action.navigateBack'], ['alt+right', 'workbench.action.navigateForward'],
  ['ctrl+=', 'workbench.action.zoomIn'], ['ctrl+shift+=', 'workbench.action.zoomIn'], ['ctrl+-', 'workbench.action.zoomOut'], ['ctrl+numpad0', 'workbench.action.zoomReset'],
  ['f5', 'workbench.action.debug.start'], ['ctrl+f5', 'workbench.action.debug.run'], ['shift+f5', 'workbench.action.debug.stop'],
  ['ctrl+shift+f5', 'workbench.action.debug.restart'], ['f9', 'editor.debug.action.toggleBreakpoint'],
  ['f10', 'workbench.action.debug.stepOver'], ['f11', 'workbench.action.debug.stepInto'], ['shift+f11', 'workbench.action.debug.stepOut'],
  ['f12', 'editor.action.revealDefinition'], ['shift+f12', 'editor.action.goToReferences'], ['ctrl+f12', 'editor.action.goToImplementation'],
  ['f2', 'editor.action.rename'], ['ctrl+.', 'editor.action.quickFix'], ['shift+alt+f', 'editor.action.formatDocument'],
  ['ctrl+k ctrl+i', 'editor.action.showHover'], ['f8', 'editor.action.marker.next'], ['shift+f8', 'editor.action.marker.prev'],
  ['alt+z', 'editor.action.toggleWordWrap'],
  ['ctrl+z', 'undo', 'edit'], ['ctrl+y', 'redo', 'edit'], ['ctrl+shift+z', 'redo', 'edit'],
  ['ctrl+x', 'editor.action.clipboardCutAction', 'edit'], ['ctrl+c', 'editor.action.clipboardCopyAction', 'edit'],
  ['ctrl+v', 'editor.action.clipboardPasteAction', 'edit'], ['ctrl+a', 'editor.action.selectAll', 'edit'],
  ['ctrl+f', 'actions.find', 'edit'], ['ctrl+h', 'editor.action.startFindReplace', 'edit'], ['ctrl+/', 'editor.action.commentLine', 'edit'],
  ['alt+up', 'editor.action.moveLinesUpAction', 'edit'], ['alt+down', 'editor.action.moveLinesDownAction', 'edit'],
  ['shift+alt+up', 'editor.action.copyLinesUpAction', 'edit'], ['shift+alt+down', 'editor.action.copyLinesDownAction', 'edit'],
  ['ctrl+shift+k', 'editor.action.deleteLines', 'edit'], ['ctrl+enter', 'editor.action.insertLineAfter', 'edit'],
  ['ctrl+shift+enter', 'editor.action.insertLineBefore', 'edit'], ['ctrl+space', 'editor.action.triggerSuggest', 'edit'],
];

const CODES = {
  Backquote: '`', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Space: 'space', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  PageUp: 'pageup', PageDown: 'pagedown', Home: 'home', End: 'end', Enter: 'enter', NumpadEnter: 'enter', Tab: 'tab',
  Escape: 'escape', Backspace: 'backspace', Delete: 'delete', Insert: 'insert',
};
for (let i = 0; i <= 9; i++) CODES['Numpad' + i] = 'numpad' + i;
const ALIASES = { esc: 'escape', pgup: 'pageup', pgdn: 'pagedown', return: 'enter', del: 'delete', ins: 'insert', cmd: 'meta', win: 'meta', super: 'meta', option: 'alt', control: 'ctrl' };
const MODS = ['ctrl', 'shift', 'alt', 'meta'];

// Canonical chord string for a keyboard event (modifiers in the order ctrl, shift, alt, meta).
export function chordFromEvent(e) {
  const c = e.code || '';
  let k = null;
  if (/^Key[A-Z]$/.test(c)) k = c.slice(3).toLowerCase();
  else if (/^Digit\d$/.test(c)) k = c.slice(5);
  else if (/^F\d+$/.test(c)) k = c.toLowerCase();
  else if (CODES[c]) k = CODES[c];
  else if (e.key && e.key.length === 1) k = e.key === ' ' ? 'space' : e.key.toLowerCase();
  else if (e.key && /^F\d+$/.test(e.key)) k = e.key.toLowerCase();
  if (!k) return null;
  return (e.ctrlKey ? 'ctrl+' : '') + (e.shiftKey ? 'shift+' : '') + (e.altKey ? 'alt+' : '') + (e.metaKey ? 'meta+' : '') + k;
}

// "Shift+Ctrl+P" -> "ctrl+shift+p"; works on each chord of a sequence.
export function normalizeKey(str) {
  return String(str).trim().toLowerCase().split(/\s+/).map((chord) => {
    const parts = chord.split(/\+(?!$)/).map((p) => ALIASES[p] || p);
    const key = parts.filter((p) => !MODS.includes(p)).pop() || '';
    return MODS.filter((m) => parts.includes(m)).concat(key).join('+');
  }).join(' ');
}

export function label(str) {
  const nice = { pageup: 'PageUp', pagedown: 'PageDown', up: 'UpArrow', down: 'DownArrow', left: 'LeftArrow', right: 'RightArrow', escape: 'Escape', enter: 'Enter', space: 'Space', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', home: 'Home', end: 'End', insert: 'Insert' };
  return str.split(' ').map((c) => c.split(/\+(?!$)/).map((p) => nice[p] || (p.length === 1 ? p.toUpperCase() : /^f\d+$/.test(p) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1))).join('+')).join(' ');
}

// user: keybindings.json entries [{ key, command }]; "-command" removes a default binding.
export function buildTable(user, vim) {
  const table = new Map();
  for (const [k, cmd, tag] of DEFAULT_KEYS) {
    if (vim && tag === 'edit') continue;
    table.set(normalizeKey(k), cmd);
  }
  for (const u of Array.isArray(user) ? user : []) {
    if (!u || !u.key || !u.command) continue;
    const key = normalizeKey(u.key);
    if (String(u.command).startsWith('-')) {
      if (table.get(key) === u.command.slice(1)) table.delete(key);
    } else table.set(key, u.command);
  }
  return table;
}

export function createKeymap() {
  let table = new Map(), prefixes = new Set(), pending = null, timer = 0;
  const api = {
    rebuild(user, vim) {
      table = buildTable(user, vim);
      prefixes = new Set([...table.keys()].filter((k) => k.includes(' ')).map((k) => k.split(' ')[0]));
      pending = null;
    },
    // Returns { command } when a binding fires, { waiting: true } after the first chord of a sequence, or null.
    press(chord) {
      clearTimeout(timer);
      if (pending) {
        const seq = pending + ' ' + chord;
        pending = null;
        return table.has(seq) ? { command: table.get(seq) } : null;
      }
      if (prefixes.has(chord)) {
        pending = chord;
        timer = setTimeout(() => { pending = null; }, 2000);
        return { waiting: true };
      }
      return table.has(chord) ? { command: table.get(chord) } : null;
    },
    keyFor: (command) => { for (const [k, c] of table) if (c === command) return k; return null; },
    all: () => [...table.entries()],
  };
  api.rebuild([], false);
  return api;
}
