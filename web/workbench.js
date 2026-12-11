// The workbench: docks (left, right, top, bottom) with up to four panes each, activity bars, panel tabs,
// splitters, drag and drop of views, and auto hide. The layout itself is a plain object (see layoutmodel.js).
import * as M from './layoutmodel.js';
import { VIEWS } from './views.js';
import { $, esc, ic, btn, el, popupMenu } from './util.js';
import { autoHide, sideDocks } from './apply.js';

const DOCK_NAMES = { left: 'Left Side Bar', right: 'Right Side Bar', top: 'Top Panel', bottom: 'Bottom Panel' };

export function createWorkbench(cb) {
  // cb: { get(key), run(commandId), onLayout(layout), setSetting(key, value), gear(event), initial }
  let L = M.normalize(cb.initial || M.defaultLayout(window.innerWidth < 600), Object.keys(VIEWS));
  const inst = {};
  const sides = () => sideDocks(cb.get);
  const title = (id) => (VIEWS[id] ? VIEWS[id].title : id);

  // ---- view instances ----
  function instance(id) {
    if (inst[id] || !VIEWS[id]) return inst[id];
    const root = el('div', 'vroot');
    const tools = el('span', 'vtools');
    const ctx = { el: root, tools, get: cb.get, run: cb.run, seq: 0, draw() {}, poll: 0 };
    const i = (inst[id] = { id, root, tools, ctx, shown: false, timer: 0 });
    VIEWS[id].create(ctx);
    return i;
  }
  function visibleViews() {
    const out = new Set();
    for (const d of M.DOCKS) if (L.docks[d].visible) L.docks[d].panes.forEach((p) => out.add(p.view));
    return out;
  }
  function syncViews() {
    const vis = visibleViews();
    for (const id of vis) {
      const i = instance(id);
      if (!i || i.shown) continue;
      i.shown = true;
      Promise.resolve(i.ctx.draw()).catch(() => {});
      if (i.ctx.poll) i.timer = setInterval(() => { Promise.resolve(i.ctx.draw()).catch(() => {}); }, i.ctx.poll);
    }
    for (const id of Object.keys(inst)) {
      if (vis.has(id) || !inst[id].shown) continue;
      inst[id].shown = false;
      clearInterval(inst[id].timer);
    }
  }

  // ---- layout changes ----
  function set(next, save) {
    L = M.normalize(next, Object.keys(VIEWS));
    render();
    if (save !== false) cb.onLayout(L);
  }

  // ---- dragging helpers ----
  function track(e, onMove, onEnd) {
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    const move = (ev) => onMove(ev.clientX - sx, ev.clientY - sy, ev);
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (onEnd) onEnd(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  // The largest size a dock may have: the editor keeps room for its tab row and a few lines.
  function limit(horizontal, wb) {
    return Math.max(100, Math.round((horizontal ? wb.width - 140 : wb.height - 190)));
  }
  function dockResizer(id) {
    const h = el('div', 'dsplit dsplit-' + id);
    h.onpointerdown = (e) => {
      const d = L.docks[id], dom = $('dock-' + id), wb = $('wb').getBoundingClientRect();
      const horizontal = id === 'left' || id === 'right';
      const sign = id === 'left' || id === 'top' ? 1 : -1;
      const max = limit(horizontal, wb), start = Math.min(d.size, max);
      let size = start;
      track(e, (dx, dy) => {
        size = Math.max(100, Math.min(max, start + sign * (horizontal ? dx : dy)));
        dom.style[horizontal ? 'width' : 'height'] = size + 'px';
      }, () => set(M.setDockSize(L, id, size, max)));
    };
    return h;
  }
  function paneSplitter(id, i) {
    const d = L.docks[id];
    const h = el('div', 'psplit psplit-' + d.dir);
    h.onpointerdown = (e) => {
      const box = $('dock-' + id).querySelector('.panes');
      const rect = box.getBoundingClientRect();
      const len = d.dir === 'column' ? rect.height : rect.width;
      const kids = box.querySelectorAll('.pane');
      const a = d.panes[i].frac, b = d.panes[i + 1].frac, MIN = 0.12;
      let delta = 0;
      track(e, (dx, dy) => {
        delta = Math.max(MIN - a, Math.min(b - MIN, (d.dir === 'column' ? dy : dx) / len));
        kids[i].style.flex = (a + delta) + ' 1 0%';
        kids[i + 1].style.flex = (b - delta) + ' 1 0%';
      }, () => set(M.resizeSplit(L, id, i, delta)));
    };
    return h;
  }

  // ---- drag and drop of views ----
  function zones() {
    const r = $('editor-area').getBoundingClientRect();
    const box = $('dropzones');
    box.innerHTML = '';
    const z = (dock, x, y, w, h) => {
      const n = el('div', 'dz', '<span>' + esc(DOCK_NAMES[dock]) + '</span>');
      n.dataset.dock = dock;
      Object.assign(n.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      box.append(n);
    };
    const tw = r.width * 0.22, th = r.height * 0.22;
    z('top', r.left, r.top, r.width, th);
    z('bottom', r.left, r.bottom - th, r.width, th);
    z('left', r.left, r.top + th, tw, r.height - 2 * th);
    z('right', r.right - tw, r.top + th, tw, r.height - 2 * th);
    box.classList.add('show');
  }
  function hit(x, y, view) {
    const n = document.elementFromPoint(x, y);
    if (!n) return null;
    const pane = n.closest('.pane');
    if (pane) {
      const dock = pane.dataset.dock, index = Number(pane.dataset.index), r = pane.getBoundingClientRect();
      const pos = L.docks[dock].dir === 'column' ? (y - r.top) / r.height : (x - r.left) / r.width;
      if (pos < 0.25) return { type: 'insert', dock, index, el: pane };
      if (pos > 0.75) return { type: 'insert', dock, index: index + 1, el: pane };
      return { type: 'swap', dock, index, el: pane };
    }
    const dz = n.closest('.dz');
    if (dz) return { type: 'dock', dock: dz.dataset.dock, el: dz };
    const ai = n.closest('.ai');
    if (ai && ai.dataset.view !== view) return { type: 'reorder', strip: ai.dataset.strip, before: ai.dataset.view, el: ai };
    return null;
  }
  function drop(view, t) {
    const at = M.find(L, view);
    if (t.type === 'dock') return set(M.moveView(L, view, t.dock));
    if (t.type === 'swap') {
      if (at) return set(M.swapPanes(L, at, { dock: t.dock, index: t.index }));
      let R = M.moveView(L, view, t.dock, t.index);
      return set(M.closePane(R, t.dock, t.index + 1));
    }
    if (t.type === 'insert') {
      let index = t.index;
      if (at && at.dock === t.dock && at.index < index) index -= 1;
      return set(M.moveView(L, view, t.dock, index));
    }
    if (t.type === 'reorder') {
      let R = L;
      const kind = t.strip;
      if (at && M.kindOf(at.dock) !== kind) R = M.moveView(R, view, kind === 'side' ? sides().primary : 'bottom');
      else if (!R.pins[kind].includes(view)) R = M.pin(R, kind, view, true);
      return set(M.reorderPin(R, kind, view, t.before));
    }
  }
  // Starts a press on something that is both clickable and draggable.
  function press(e, view, onClick, onMenu) {
    if (e.button > 0) return;
    let dragging = false, ghost = null, target = null, menuTimer = 0;
    if (onMenu) menuTimer = setTimeout(() => { menuTimer = 0; dragging = null; onMenu(e); }, 600);
    const mark = (t) => {
      document.querySelectorAll('.drop-on').forEach((n) => n.classList.remove('drop-on'));
      if (t && t.el) t.el.classList.add('drop-on');
    };
    track(e, (dx, dy, ev) => {
      if (dragging === null) return;
      if (!dragging && Math.hypot(dx, dy) < 9) return;
      if (!dragging) {
        dragging = true;
        clearTimeout(menuTimer);
        ghost = el('div', 'ghost', esc(title(view)));
        $('layer').append(ghost);
        zones();
      }
      ghost.style.left = ev.clientX + 12 + 'px';
      ghost.style.top = ev.clientY + 12 + 'px';
      target = hit(ev.clientX, ev.clientY, view);
      mark(target);
    }, () => {
      clearTimeout(menuTimer);
      if (ghost) ghost.remove();
      $('dropzones').classList.remove('show');
      $('dropzones').innerHTML = '';
      mark(null);
      if (dragging && target) drop(view, target);
      else if (dragging === false && onClick) onClick();
    });
  }

  // ---- menus ----
  function paneMenu(e, id, i) {
    const view = L.docks[id].panes[i].view;
    const rect = e.currentTarget.getBoundingClientRect();
    const moves = M.DOCKS.filter((d) => d !== id).map((d) => ({ label: 'Move to ' + DOCK_NAMES[d], run: () => set(M.moveView(L, view, d)) }));
    popupMenu([
      ...moves, '-',
      { label: 'Views Side by Side', checked: L.docks[id].dir === 'row', run: () => set(M.setDir(L, id, 'row')) },
      { label: 'Views Stacked', checked: L.docks[id].dir === 'column', run: () => set(M.setDir(L, id, 'column')) }, '-',
      { label: 'Add View Here...', disabled: L.docks[id].panes.length >= M.MAX_PANES, run: () => addViewPicker(id, rect) },
      { label: 'Close View', run: () => set(M.closePane(L, id, i)) },
      { label: 'Hide ' + DOCK_NAMES[id], run: () => set(M.setVisible(L, id, false)) },
    ], rect.left, rect.bottom);
  }
  function addViewPicker(id, rect) {
    const free = Object.keys(VIEWS).filter((v) => !M.find(L, v));
    popupMenu(free.length ? free.map((v) => ({ label: title(v), run: () => set(M.moveView(L, v, id)) })) : [{ label: 'Every view is already open', disabled: true }], rect.left, rect.bottom);
  }
  function pinMenu(e, strip) {
    const x = e.clientX || 20, y = e.clientY || 60;
    const kinds = Object.keys(VIEWS).filter((v) => VIEWS[v].kind === strip || L.pins[strip].includes(v));
    const items = kinds.map((v) => ({ label: title(v), checked: L.pins[strip].includes(v), run: () => set(M.pin(L, strip, v, !L.pins[strip].includes(v))) }));
    if (strip === 'side') {
      const loc = cb.get('workbench.activityBar.location');
      items.push('-', { label: 'Activity Bar Position', sub: [
        { label: 'Side (Vertical)', checked: loc === 'default', run: () => cb.setSetting('workbench.activityBar.location', 'default') },
        { label: 'Top', checked: loc === 'top', run: () => cb.setSetting('workbench.activityBar.location', 'top') },
        { label: 'Bottom', checked: loc === 'bottom', run: () => cb.setSetting('workbench.activityBar.location', 'bottom') },
        { label: 'Hidden', checked: loc === 'hidden', run: () => cb.setSetting('workbench.activityBar.location', 'hidden') },
      ] }, { label: 'Move Side Bar Right', run: () => cb.setSetting('workbench.sideBar.location', 'right') }, { label: 'Move Side Bar Left', run: () => cb.setSetting('workbench.sideBar.location', 'left') });
    }
    popupMenu(items, x, y);
  }

  // ---- activity bars ----
  function renderActivity() {
    const loc = cb.get('workbench.activityBar.location');
    const { primary } = sides();
    const ids = ['act-left', 'act-right', 'act-top', 'act-bottom'];
    const host = loc === 'hidden' ? null : loc === 'top' ? 'act-top' : loc === 'bottom' ? 'act-bottom' : primary === 'left' ? 'act-left' : 'act-right';
    for (const id of ids) { $(id).innerHTML = ''; $(id).hidden = id !== host; }
    if (!host) return;
    const bar = $(host), vertical = host === 'act-left' || host === 'act-right';
    const pd = L.docks[primary];
    const activePrimary = pd.visible ? M.activeView(L, primary) : null;
    const list = el('div', 'alist');
    for (const v of L.pins.side) {
      if (!VIEWS[v]) continue;
      const b = el('button', 'ai' + (v === activePrimary ? ' on' : ''), ic(VIEWS[v].icon));
      b.dataset.view = v;
      b.dataset.strip = 'side';
      b.title = title(v);
      b.setAttribute('aria-label', title(v));
      b.onpointerdown = (e) => press(e, v, () => set(M.toggleView(L, v, primary)), (ev) => pinMenu(ev, 'side'));
      if (v === 'scm' && cb.badge && cb.badge('scm')) b.append(el('b', 'badge', String(cb.badge('scm'))));
      list.append(b);
    }
    bar.append(list);
    const foot = el('div', 'afoot');
    const g = el('button', 'ai', ic('settings-gear'));
    g.title = 'Manage';
    g.onclick = (e) => cb.gear(e);
    const m = el('button', 'ai', ic('ellipsis'));
    m.title = 'Pin Views';
    m.onclick = (e) => pinMenu(e, 'side');
    foot.append(m, g);
    bar.append(foot);
    bar.className = 'actbar ' + (vertical ? 'v' : 'h');
  }

  // ---- docks ----
  function renderDock(id) {
    const d = L.docks[id], dom = $('dock-' + id), kind = M.kindOf(id);
    const ah = autoHide(cb.get);
    const key = id === sides().primary && kind === 'side' ? 'sideBar' : kind === 'side' ? 'secondarySideBar' : id;
    const auto = !!ah[key];
    const shown = d.visible && d.panes.length > 0;
    dom.hidden = !shown;
    dom.className = 'dock dock-' + id + ' ' + kind + (auto ? ' ah ah-' + id : '') + (L.maximized === id ? ' max' : '');
    const horizontal = id === 'left' || id === 'right';
    const cap = limit(horizontal, $('wb').getBoundingClientRect());
    dom.style.width = horizontal ? Math.min(d.size, cap) + 'px' : '';
    dom.style.height = horizontal ? '' : Math.min(d.size, cap) + 'px';
    dom.innerHTML = '';
    if (!shown) return;

    const wrap = el('div', 'panes ' + d.dir);
    d.panes.forEach((p, i) => {
      const pane = el('div', 'pane' + (i === d.active ? ' active' : ''));
      pane.dataset.dock = id;
      pane.dataset.index = String(i);
      pane.style.flex = p.frac + ' 1 0%';
      const inst = instance(p.view);
      const showHead = kind === 'side' || d.panes.length > 1;
      if (showHead) {
        const grip = el('span', 'grip', ic('gripper'));
        grip.title = 'Drag to move or swap';
        grip.onpointerdown = (e) => press(e, p.view, () => set(M.setActive(L, id, i), false));
        const h = el('div', 'ph');
        h.append(grip, el('span', 'pt', esc(title(p.view))));
        if (inst) h.append(inst.tools);
        const more = btn('ellipsis', 'More Actions...', (e) => paneMenu(e, id, i));
        const close = btn('close', 'Close View', () => set(M.closePane(L, id, i)));
        h.append(more, close);
        pane.append(h);
      }
      const body = el('div', 'pb');
      if (inst) body.append(inst.root);
      pane.append(body);
      pane.addEventListener('pointerdown', () => { if (L.docks[id].active !== i) { L = M.setActive(L, id, i); wrap.querySelectorAll('.pane').forEach((n, j) => n.classList.toggle('active', j === i)); } });
      if (i > 0) wrap.append(paneSplitter(id, i - 1));
      wrap.append(pane);
    });
    const tabs = kind === 'panel' ? panelTabs(id) : null;
    const grip = dockResizer(id);
    // The resize handle sits on the edge that faces the editor.
    if (id === 'right') dom.append(grip, wrap);
    else if (id === 'bottom') dom.append(grip, tabs, wrap);
    else if (id === 'top') dom.append(tabs, wrap, grip);
    else dom.append(wrap, grip);
    wrap.querySelectorAll('.pb').forEach((b) => { if (window.ResizeObserver) new ResizeObserver(() => resized(b)).observe(b); });
  }
  function resized(body) {
    const root = body.querySelector('.vroot');
    for (const i of Object.values(inst)) if (i.root === root && i.ctx.onResize) i.ctx.onResize();
  }
  function panelTabs(id) {
    const d = L.docks[id];
    const bar = el('div', 'ptabs');
    const active = M.activeView(L, id);
    const list = el('div', 'ptlist');
    for (const v of L.pins.panel) {
      if (!VIEWS[v]) continue;
      const b = el('button', 'ptab' + (v === active ? ' on' : ''), esc(title(v)));
      b.dataset.view = v;
      b.dataset.strip = 'panel';
      b.onpointerdown = (e) => press(e, v, () => set(M.showView(L, v, id)), (ev) => pinMenu(ev, 'panel'));
      list.append(b);
    }
    bar.append(list);
    const right = el('div', 'ptright');
    const a = active && instance(active);
    if (a && d.panes.length === 1) right.append(a.tools);
    right.append(
      btn(L.maximized === id ? 'chevron-down' : 'chevron-up', L.maximized === id ? 'Restore Panel Size' : 'Maximize Panel Size', () => set(M.maximize(L, id))),
      btn('ellipsis', 'Views and More Actions...', (e) => paneMenu(e, id, d.active)),
      btn('close', 'Hide Panel', () => set(M.setVisible(L, id, false))),
    );
    bar.append(right);
    return bar;
  }

  // ---- auto hide and chrome ----
  const reveal = {};
  function hot(edge, nodes) {
    const h = $('hot-' + edge);
    const show = () => { nodes.forEach((n) => n.classList.add('show')); clearTimeout(reveal[edge]); };
    const later = () => { clearTimeout(reveal[edge]); reveal[edge] = setTimeout(() => nodes.forEach((n) => n.classList.remove('show')), 2500); };
    h.onpointerenter = h.onpointerdown = () => { show(); later(); };
    nodes.forEach((n) => { n.onpointerenter = show; n.onpointerleave = later; n.onpointerdown = show; });
  }
  function chrome() {
    const ah = autoHide(cb.get);
    const loc = cb.get('workbench.activityBar.location');
    const { primary } = sides();
    const edges = { top: [], bottom: [], left: [], right: [] };
    const set1 = (node, on, edge) => { node.classList.toggle('ah', on); ['top', 'bottom', 'left', 'right'].forEach((e) => node.classList.remove('ah-' + e)); if (on) { node.classList.add('ah-' + edge); edges[edge].push(node); } else node.classList.remove('show'); };
    set1($('titlebar'), ah.menuBar, 'top');
    set1($('tabs-row'), ah.tabs, 'top');
    set1($('status'), ah.statusBar, 'bottom');
    const actHost = loc === 'top' ? 'act-top' : loc === 'bottom' ? 'act-bottom' : primary === 'left' ? 'act-left' : 'act-right';
    for (const id of ['act-left', 'act-right', 'act-top', 'act-bottom']) set1($(id), ah.activityBar && id === actHost, id === 'act-left' ? 'left' : id === 'act-right' ? 'right' : id === 'act-top' ? 'top' : 'bottom');
    for (const d of M.DOCKS) {
      const dom = $('dock-' + d);
      if (dom.classList.contains('ah')) edges[d].push(dom);
    }
    for (const e of ['top', 'bottom', 'left', 'right']) { $('hot-' + e).hidden = !edges[e].length; if (edges[e].length) hot(e, edges[e]); }
    $('title').hidden = false;
  }

  function render() {
    renderActivity();
    for (const d of M.DOCKS) renderDock(d);
    chrome();
    syncViews();
    const vis = L.maximized;
    $('center').classList.toggle('maxed', !!vis);
  }

  const api = {
    layout: () => L,
    set,
    render,
    // Commands
    toggleView: (v) => set(M.toggleView(L, v, VIEWS[v] && VIEWS[v].kind === 'panel' ? 'bottom' : sides().primary)),
    showView: (v) => { set(M.showView(L, v, VIEWS[v] && VIEWS[v].kind === 'panel' ? 'bottom' : sides().primary)); const i = inst[v]; if (i && i.ctx.focus) i.ctx.focus(); },
    toggleDock: (d) => set(M.toggleDock(L, d)),
    setDir: (d, dir) => set(M.setDir(L, d, dir)),
    maximize: (d) => set(M.maximize(L, d)),
    reset: () => set(M.defaultLayout(window.innerWidth < 600)),
    instance,
    refresh: (v) => { if (inst[v]) { Promise.resolve(inst[v].ctx.draw()).catch(() => {}); } },
    settingsChanged: () => { for (const i of Object.values(inst)) if (i.ctx.onSettings) i.ctx.onSettings(); render(); },
    stop: () => { for (const i of Object.values(inst)) clearInterval(i.timer); },
  };
  return api;
}
