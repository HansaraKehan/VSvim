// Pure layout model: four docks (left, right, top, bottom), each holding up to four panes, plus pinned views.
// No DOM in here so it can be tested. Every function returns a new layout and leaves the old one untouched.
export const MAX_PANES = 4;
export const DOCKS = ['left', 'right', 'top', 'bottom'];
export const VIEW_KIND = {
  explorer: 'side', search: 'side', scm: 'side', debug: 'side', extensions: 'side', copilot: 'side', commands: 'side',
  problems: 'panel', output: 'panel', 'debug-console': 'panel', terminal: 'panel',
  preview: 'panel', table: 'panel', rest: 'panel', graph: 'panel',
};
export const kindOf = (dock) => (dock === 'left' || dock === 'right' ? 'side' : 'panel');
const clone = (L) => JSON.parse(JSON.stringify(L));

export function defaultLayout(narrow) {
  return normalize({
    docks: {
      left: { visible: true, size: narrow ? 220 : 300, dir: 'column', active: 0, panes: [{ view: 'explorer', frac: 1 }] },
      right: { visible: false, size: narrow ? 220 : 300, dir: 'column', active: 0, panes: [] },
      top: { visible: false, size: 180, dir: 'row', active: 0, panes: [] },
      bottom: { visible: false, size: 220, dir: 'row', active: 0, panes: [{ view: 'problems', frac: 1 }] },
    },
    pins: {
      side: ['explorer', 'search', 'scm', 'debug', 'extensions', 'copilot', 'commands'],
      panel: ['problems', 'output', 'debug-console', 'terminal', 'preview', 'table', 'rest', 'graph'],
    },
    maximized: null,
  });
}

// Repairs a layout loaded from storage: unknown views dropped, duplicates removed, sizes clamped.
export function normalize(input, known) {
  const L = clone(input || {});
  const ok = (v) => (known ? known.includes(v) : v in VIEW_KIND);
  L.docks = L.docks || {};
  const seen = new Set();
  for (const id of DOCKS) {
    const d = (L.docks[id] = Object.assign({ visible: false, size: 240, dir: kindOf(id) === 'side' ? 'column' : 'row', active: 0, panes: [] }, L.docks[id]));
    d.panes = (d.panes || []).filter((p) => p && ok(p.view) && !seen.has(p.view) && seen.add(p.view)).slice(0, MAX_PANES);
    d.size = Math.max(100, Math.min(2000, Number(d.size) || 240));
    d.dir = d.dir === 'row' ? 'row' : 'column';
    const total = d.panes.reduce((s, p) => s + (p.frac > 0 ? p.frac : 0), 0);
    d.panes.forEach((p) => { p.frac = total > 0 && p.frac > 0 ? p.frac / total : 1 / d.panes.length; });
    d.active = Math.max(0, Math.min(d.panes.length - 1, d.active | 0));
    if (!d.panes.length) d.visible = false;
  }
  L.pins = L.pins || {};
  for (const s of ['side', 'panel']) {
    const list = Array.isArray(L.pins[s]) ? L.pins[s] : [];
    L.pins[s] = list.filter((v, i) => ok(v) && list.indexOf(v) === i);
  }
  if ((L.v | 0) < 2) {
    L.v = 2;
    if (ok('copilot') && !L.pins.side.includes('copilot')) { const at = L.pins.side.indexOf('commands'); L.pins.side.splice(at < 0 ? L.pins.side.length : at, 0, 'copilot'); }
  }
  if (L.v < 3) { // layouts saved before these panels existed
    L.v = 3;
    for (const v of ['preview', 'table', 'rest', 'graph']) if (ok(v) && !L.pins.panel.includes(v)) L.pins.panel.push(v);
  }
  if (L.maximized && !(L.docks[L.maximized] && L.docks[L.maximized].visible)) L.maximized = null;
  return L;
}

export function find(L, view) {
  for (const d of DOCKS) {
    const i = L.docks[d].panes.findIndex((p) => p.view === view);
    if (i >= 0) return { dock: d, index: i };
  }
  return null;
}

export const activeView = (L, dock) => {
  const d = L.docks[dock];
  return d && d.panes.length ? d.panes[Math.min(d.active, d.panes.length - 1)].view : null;
};

const equalize = (d) => d.panes.forEach((p) => { p.frac = 1 / d.panes.length; });
function tidy(d) {
  if (!d.panes.length) { d.visible = false; d.active = 0; return; }
  d.active = Math.min(d.active, d.panes.length - 1);
  const total = d.panes.reduce((s, p) => s + p.frac, 0);
  d.panes.forEach((p) => { p.frac /= total; });
}
function removeView(R, view) {
  const at = find(R, view);
  if (!at) return;
  R.docks[at.dock].panes.splice(at.index, 1);
  tidy(R.docks[at.dock]);
  if (R.maximized && !R.docks[R.maximized].visible) R.maximized = null;
}
// Moving a view between a side bar and a panel also moves its pin between the activity bar and the panel tabs.
function pinFor(R, view, dock) {
  const strip = kindOf(dock);
  for (const s of ['side', 'panel']) {
    const i = R.pins[s].indexOf(view);
    if (i >= 0 && s !== strip) R.pins[s].splice(i, 1);
  }
  if (!R.pins[strip].includes(view)) R.pins[strip].push(view);
}

// Shows a view: reveals it where it already is, otherwise replaces the active pane of `dock` (or fills an empty dock).
export function showView(L, view, dock) {
  const R = clone(L);
  const at = find(R, view);
  if (at) { R.docks[at.dock].visible = true; R.docks[at.dock].active = at.index; return R; }
  const d = R.docks[dock || (VIEW_KIND[view] === 'panel' ? 'bottom' : 'left')];
  if (!d.panes.length) { d.panes.push({ view, frac: 1 }); d.active = 0; }
  else d.panes[Math.min(d.active, d.panes.length - 1)].view = view;
  d.visible = true;
  return R;
}

// Clicking an icon: hide the dock if that view is already showing there, otherwise show it.
export function toggleView(L, view, dock) {
  const at = find(L, view);
  if (at && L.docks[at.dock].visible && L.docks[at.dock].active === at.index) return setVisible(L, at.dock, false);
  return showView(L, view, dock);
}

export function setVisible(L, dock, on) {
  const R = clone(L);
  const d = R.docks[dock];
  d.visible = !!on && d.panes.length > 0;
  if (!d.visible && R.maximized === dock) R.maximized = null;
  return R;
}
export const toggleDock = (L, dock) => setVisible(L, dock, !L.docks[dock].visible);

// Puts a view into a dock as a new pane at `index` (end by default). A full dock replaces its last pane.
export function moveView(L, view, toDock, index) {
  const R = clone(L);
  removeView(R, view);
  const d = R.docks[toDock];
  let at;
  if (d.panes.length >= MAX_PANES) { at = MAX_PANES - 1; d.panes[at] = { view, frac: 1 }; }
  else { at = index == null ? d.panes.length : Math.max(0, Math.min(index, d.panes.length)); d.panes.splice(at, 0, { view, frac: 1 }); }
  equalize(d);
  d.visible = true;
  d.active = at;
  pinFor(R, view, toDock);
  return R;
}

export function swapPanes(L, a, b) {
  const R = clone(L);
  const pa = R.docks[a.dock].panes[a.index], pb = R.docks[b.dock].panes[b.index];
  if (!pa || !pb || pa === pb) return R;
  const t = pa.view;
  pa.view = pb.view;
  pb.view = t;
  if (a.dock !== b.dock) { pinFor(R, pa.view, a.dock); pinFor(R, pb.view, b.dock); }
  return R;
}

export function closePane(L, dock, index) {
  const R = clone(L);
  R.docks[dock].panes.splice(index, 1);
  tidy(R.docks[dock]);
  if (R.maximized && !R.docks[R.maximized].visible) R.maximized = null;
  return R;
}

export function setDockSize(L, dock, size, max) {
  const R = clone(L);
  R.docks[dock].size = Math.max(100, Math.min(max || 2000, Math.round(size)));
  return R;
}

// Drags the splitter after pane `i`; delta is a fraction of the dock length.
export function resizeSplit(L, dock, i, delta) {
  const R = clone(L);
  const d = R.docks[dock];
  const a = d.panes[i], b = d.panes[i + 1];
  if (!a || !b) return R;
  const MIN = 0.12, sum = a.frac + b.frac;
  const t = Math.max(MIN, Math.min(sum - MIN, a.frac + delta));
  a.frac = t;
  b.frac = sum - t;
  return R;
}

export function setDir(L, dock, dir) {
  const R = clone(L);
  R.docks[dock].dir = dir === 'row' ? 'row' : 'column';
  return R;
}
export function setActive(L, dock, index) {
  const R = clone(L);
  R.docks[dock].active = Math.max(0, Math.min(R.docks[dock].panes.length - 1, index));
  return R;
}
export function maximize(L, dock) {
  const R = clone(L);
  R.maximized = R.maximized === dock ? null : (R.docks[dock].visible ? dock : null);
  return R;
}

export function pin(L, strip, view, on) {
  const R = clone(L);
  const i = R.pins[strip].indexOf(view);
  if (on && i < 0) R.pins[strip].push(view);
  if (!on && i >= 0) R.pins[strip].splice(i, 1);
  return R;
}
export function reorderPin(L, strip, view, beforeView) {
  const R = clone(L);
  const list = R.pins[strip];
  const i = list.indexOf(view);
  if (i < 0 || view === beforeView) return R;
  list.splice(i, 1);
  const j = beforeView ? list.indexOf(beforeView) : -1;
  if (j < 0) list.push(view); else list.splice(j, 0, view);
  return R;
}
