// The menu bar, mirroring VS Code. An item with command: null is shown greyed out (not available here yet).
const S = '-';
const i = (label, command, extra) => Object.assign({ label, command }, extra || {});

export const MENUS = [
  { id: 'file', label: 'File', items: [
    i('New Text File', 'workbench.action.files.newUntitledFile'), i('New File...', 'explorer.newFile'), i('New Window', null), S,
    i('Open File...', 'workbench.action.files.openFile'), i('Open Folder...', 'workbench.action.files.openFolder'), i('Open Workspace from File...', null), i('Open Recent', null), S,
    i('Save', 'workbench.action.files.save'), i('Save As...', 'workbench.action.files.saveAs'), i('Save All', 'workbench.action.files.saveAll'), S,
    i('Auto Save', 'workbench.action.toggleAutoSave'), i('Revert File', 'workbench.action.files.revert'), S,
    i('Close Editor', 'workbench.action.closeActiveEditor'), i('Close Folder', null), i('Close Window', null), S,
    i('Stop Backend', 'nvgui.stopBackend'), i('Exit', 'workbench.action.quit'),
  ] },
  { id: 'edit', label: 'Edit', items: [
    i('Undo', 'undo'), i('Redo', 'redo'), S,
    i('Cut', 'editor.action.clipboardCutAction'), i('Copy', 'editor.action.clipboardCopyAction'), i('Paste', 'editor.action.clipboardPasteAction'), S,
    i('Find', 'actions.find'), i('Replace', 'editor.action.startFindReplace'), S,
    i('Find in Files', 'workbench.action.findInFiles'), i('Replace in Files', null), S,
    i('Toggle Line Comment', 'editor.action.commentLine'), i('Toggle Block Comment', null), i('Emmet: Expand Abbreviation', null),
  ] },
  { id: 'selection', label: 'Selection', items: [
    i('Select All', 'editor.action.selectAll'), i('Expand Selection', null), i('Shrink Selection', null), S,
    i('Copy Line Up', 'editor.action.copyLinesUpAction'), i('Copy Line Down', 'editor.action.copyLinesDownAction'),
    i('Move Line Up', 'editor.action.moveLinesUpAction'), i('Move Line Down', 'editor.action.moveLinesDownAction'), i('Duplicate Selection', null), S,
    i('Add Cursor Above', null), i('Add Cursor Below', null), i('Select All Occurrences', null),
  ] },
  { id: 'view', label: 'View', items: [
    i('Command Palette...', 'workbench.action.showCommands'), i('Open View...', 'workbench.action.openView'), S,
    { label: 'Appearance', submenu: [
      i('Full Screen', 'workbench.action.toggleFullScreen'), i('Zen Mode', 'workbench.action.toggleZenMode'), S,
      i('Menu Bar', 'workbench.action.toggleMenuBar'), i('Primary Side Bar', 'workbench.action.toggleSidebarVisibility'),
      i('Secondary Side Bar', 'workbench.action.toggleAuxiliaryBar'), i('Status Bar', 'workbench.action.toggleStatusbarVisibility'),
      i('Activity Bar', 'workbench.action.toggleActivityBarVisibility'), i('Panel', 'workbench.action.togglePanel'), i('Top Panel', 'workbench.action.toggleTopPanel'), S,
      i('Move Primary Side Bar Right', 'workbench.action.moveSideBarRight'), i('Move Primary Side Bar Left', 'workbench.action.moveSideBarLeft'),
      i('Activity Bar: Side (Vertical)', 'workbench.action.activityBarSide'), i('Activity Bar: Top', 'workbench.action.activityBarTop'),
      i('Activity Bar: Bottom', 'workbench.action.activityBarBottom'), S,
      i('Views Side by Side', 'workbench.action.splitDockHorizontal'), i('Views Stacked', 'workbench.action.splitDockVertical'),
      i('Maximize Panel', 'workbench.action.toggleMaximizedPanel'), i('Reset View Locations', 'workbench.action.resetViewLocations'), S,
      i('Zoom In', 'workbench.action.zoomIn'), i('Zoom Out', 'workbench.action.zoomOut'), i('Reset Zoom', 'workbench.action.zoomReset'),
    ] },
    { label: 'Editor Layout', submenu: [
      i('Split Right', 'workbench.action.splitEditor'), i('Split Down', 'workbench.action.splitEditorDown'), i('Close Group', 'workbench.action.closeEditorGroup'),
    ] }, S,
    i('Explorer', 'workbench.view.explorer'), i('Search', 'workbench.view.search'), i('Source Control', 'workbench.view.scm'),
    i('Run', 'workbench.view.debug'), i('Extensions', 'workbench.view.extensions'), i('Copilot', 'workbench.view.copilot'), S,
    i('Preview', 'workbench.view.preview'), i('Data', 'workbench.view.table'), i('API', 'workbench.view.rest'), i('Git Graph', 'workbench.view.graph'), S,
    i('Problems', 'workbench.actions.view.problems'), i('Output', 'workbench.action.output.toggleOutput'),
    i('Debug Console', 'workbench.debug.action.toggleRepl'), i('Terminal', 'workbench.action.terminal.toggleTerminal'), S,
    i('Word Wrap', 'editor.action.toggleWordWrap'), i('Line Numbers', 'editor.action.toggleLineNumbers'),
  ] },
  { id: 'go', label: 'Go', items: [
    i('Back', 'workbench.action.navigateBack'), i('Forward', 'workbench.action.navigateForward'), i('Last Edit Location', null), S,
    { label: 'Switch Editor', submenu: [i('Next Editor', 'workbench.action.nextEditor'), i('Previous Editor', 'workbench.action.previousEditor')] }, S,
    i('Go to File...', 'workbench.action.quickOpen'), i('Go to Symbol in Workspace...', 'workbench.action.showAllSymbols'),
    i('Go to Symbol in Editor...', 'workbench.action.gotoSymbol'), i('Go to Definition', 'editor.action.revealDefinition'),
    i('Go to Declaration', 'editor.action.revealDeclaration'), i('Go to Type Definition', 'editor.action.goToTypeDefinition'),
    i('Go to Implementations', 'editor.action.goToImplementation'), i('Go to References', 'editor.action.goToReferences'), S,
    i('Go to Line/Column...', 'workbench.action.gotoLine'), i('Go to Bracket', 'editor.action.jumpToBracket'), S,
    i('Next Problem', 'editor.action.marker.next'), i('Previous Problem', 'editor.action.marker.prev'), i('Next Change', null), i('Previous Change', null),
  ] },
  { id: 'run', label: 'Run', items: [
    i('Start Debugging', 'workbench.action.debug.start'), i('Run Without Debugging', 'workbench.action.debug.run'),
    i('Stop Debugging', 'workbench.action.debug.stop'), i('Restart Debugging', 'workbench.action.debug.restart'), S,
    i('Open Configurations', null), i('Add Configuration...', null), S,
    i('Step Over', 'workbench.action.debug.stepOver'), i('Step Into', 'workbench.action.debug.stepInto'), i('Step Out', 'workbench.action.debug.stepOut'),
    i('Continue', 'workbench.action.debug.continue'), S,
    i('Toggle Breakpoint', 'editor.debug.action.toggleBreakpoint'), i('New Breakpoint', null), i('Enable All Breakpoints', null),
    i('Remove All Breakpoints', 'workbench.debug.viewlet.action.removeAllBreakpoints'), S,
    i('Install Additional Debuggers...', 'workbench.view.extensions'),
  ] },
  { id: 'terminal', label: 'Terminal', items: [
    i('New Terminal', 'workbench.action.terminal.new'), i('Split Terminal', 'workbench.action.terminal.split'), S,
    i('Run Task...', null), i('Run Build Task...', null), i('Run Active File', 'workbench.action.runActiveFile'), i('Run Selected Text', null), S,
    i('Configure Tasks...', null),
  ] },
  { id: 'help', label: 'Help', items: [
    i('Show All Commands', 'workbench.action.showCommands'), i('Keyboard Shortcuts Reference', 'workbench.action.showShortcutReference'), S,
    i('Welcome', 'workbench.action.showWelcomePage'), i('Documentation', null), i('Report Issue', null), S,
    i('Toggle Developer Tools', null), S, i('About', 'workbench.action.showAboutDialog'),
  ] },
];

export function walk(items, fn) {
  for (const it of items) { if (it === S) continue; if (it.submenu) walk(it.submenu, fn); else fn(it); }
}
