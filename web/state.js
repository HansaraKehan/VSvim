// State shared between the views, the status bar and the workbench, with a tiny event bus.
export const S = {
  st: { line: 1, col: 1, err: 0, warn: 0, ft: '', mod: 0, dbg: 0, lsp: 0 },
  scm: { branch: '', count: 0, off: false, data: null },
  env: null,
  rootAbs: '',
  mode: 'Connecting',
  tabs: { cur: null, bufs: [] },
  rootName: '',
};
const subs = {};
export const bus = {
  on(ev, fn) { (subs[ev] = subs[ev] || []).push(fn); },
  emit(ev, data) { (subs[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { /* keep going */ } }); },
};
