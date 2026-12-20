// Handlers for commands that are not just a Neovim command (see js: in commands-data.js).
import * as M from './layoutmodel.js';
import { call, cmd, lua, keys, api } from './rpc.js';
import { dialog, toast, fail } from './util.js';
import { S } from './state.js';
import { ACTIONS } from './actions.js';
import { runSpec } from './exec.js';
import { sideDocks } from './apply.js';
import { VIEWS } from './views.js';
import { pickFolder } from './folderpicker.js';

// Runs the current file in the Terminal panel. Missing compilers or interpreters are installed after asking.
async function runCurrentFile(c) {
  try {
    const [file, ft] = await lua("local f = vim.fn.expand('%:p'); if f ~= '' and vim.bo.buftype == '' then vim.cmd('silent! write') end; return { f, vim.bo.filetype, vim.bo.buftype }");
    if (!file || (await lua("return vim.bo.buftype")) !== '') { toast('Open a file to run first'); return; }
    if (ft === 'lua') { await call('nvim_command', ['luafile ' + file.replace(/ /g, '\\ ')]); return; }
    let plan = await api('/api/run/plan', { file });
    if (plan.error) { toast(plan.error); return; }
    if (plan.needs && plan.needs.length) {
      const names = plan.needs.map((n) => n.title).join(', ');
      const ok = await dialog({ title: 'Install ' + names + '?', text: 'Running this file needs ' + names + ', which is not installed. Download and install it now? Termux does the download, it can take a few minutes.', ok: 'Install' });
      if (!ok) return;
      for (const n of plan.needs) {
        await api('/api/tools/install', { id: n.id });
        toast('Installing ' + n.title + '…');
        const end = Date.now() + 20 * 60 * 1000;
        for (;;) {
          await new Promise((r) => setTimeout(r, 2000));
          const t = ((await api('/api/tools')).tools || []).find((x) => x.id === n.id);
          if (t && t.installed) break;
          if (!t || t.state === 'failed' || Date.now() > end) {
            await dialog({ title: 'Could not install ' + n.title, text: ((t && t.tail) || []).slice(-6).join('\n') || 'The install failed. Open the Extensions view for details.', buttons: [{ label: 'Close', value: true, primary: true }] });
            return;
          }
        }
      }
      plan = await api('/api/run/plan', { file });
      if (!plan.cmd) { toast(plan.error || 'Still cannot run this file'); return; }
    }
    await runInPanel(c, plan.cmd, {});
  } catch (e) { fail(e); }
}

// Shows the Terminal panel and types a command there. Used by Run File and for everything Neovim would
// otherwise open in an editor window (see nvim/lua/nvgui/termredirect.lua).
export async function runInPanel(c, cmd, o) {
  c.wb.showView('terminal');
  const i = c.wb.instance('terminal');
  if (i && i.ctx.runInTerminal) await i.ctx.runInTerminal(cmd, o || {}); else toast('The terminal is not available');
}

async function writeClip(text) {
  // The Android app copies through the system clipboard directly. Browsers block that API in a web view.
  try { if (window.Native && window.Native.copy) { window.Native.copy(text); return true; } } catch (e) { /* fall back below */ }
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall back below */ }
  try {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  } catch (e) { return false; }
}
async function readClip() {
  try { if (window.Native && window.Native.getClipboard) return String(window.Native.getClipboard() || ''); } catch (e) { /* fall back below */ }
  try { return await navigator.clipboard.readText(); } catch (e) { return null; }
}

// c: { wb, settings, openPalette, openSettings, openJson, openKeybindings, version }
export function createHandlers(c) {
  const sides = () => sideDocks(c.settings.get);
  const vim = () => c.settings.get('nvgui.editorMode') === 'vim';
  const dockOf = (which) => (which === 'primary' ? sides().primary : which === 'secondary' ? sides().secondary : which);

  return {
    palette: (arg) => c.openPalette(arg),
    toggleDock(which) {
      const dock = dockOf(which), L = c.wb.layout();
      if (!L.docks[dock].panes.length) {
        const view = M.kindOf(dock) === 'side' ? 'explorer' : 'problems';
        return c.wb.set(M.showView(M.find(L, view) ? M.moveView(L, view, dock) : L, view, dock));
      }
      c.wb.toggleDock(dock);
    },
    toggleSetting: (key) => c.settings.set(key, !c.settings.get(key)),
    toggleActivityBar: () => c.settings.set('workbench.activityBar.location', c.settings.get('workbench.activityBar.location') === 'hidden' ? 'default' : 'hidden'),
    toggleMenuBar: () => c.settings.set('window.menuBarVisibility', c.settings.get('window.menuBarVisibility') === 'hidden' ? 'classic' : 'hidden'),
    setSetting: (arg) => c.settings.set(arg[0], arg[1]),
    maximizePanel: () => c.wb.maximize('bottom'),
    resetLayout: () => c.wb.reset(),
    zenMode: () => document.body.classList.toggle('zen'),
    fullScreen() {
      try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { toast('Full screen is not available here'); }
    },
    dockDir(dir) { let L = c.wb.layout(); for (const d of M.DOCKS) L = M.setDir(L, d, dir); c.wb.set(L); },
    view(id) {
      if (VIEWS[id] && VIEWS[id].kind === 'panel') c.wb.toggleView(id); else c.wb.showView(id);
    },
    newTerminal() {
      const i = c.wb.instance('terminal');
      const had = i && i.ctx.sessions ? i.ctx.sessions() : 0;
      c.wb.showView('terminal');
      if (had > 0 && i.ctx.newSession) i.ctx.newSession();
    },
    async newFile() {
      const n = await dialog({ title: 'New File', placeholder: 'folder/name.ext', input: true, ok: 'Create' });
      if (n && n.trim()) cmd('edit', (S.rootAbs || '.') + '/' + n.trim()).catch(fail);
    },
    async openFolder() {
      const p = await pickFolder(S.rootAbs || '');
      if (!p) return;
      await call('nvim_command', ['silent! wall']).catch(() => {});
      try { await api('/api/root', { path: p }); } catch (e) { return fail(e); }
      // Remember it for the next start of the backend, then reload so the explorer and editor use the new folder.
      c.settings.set('nvgui.backend.projectFolder', p);
      if (window.Native && window.Native.setBackendConfig) window.Native.setBackendConfig(!!c.settings.get('nvgui.backend.autoStart'), Math.round(c.settings.get('nvgui.backend.idleMinutes')), p);
      toast('Opening ' + p);
      setTimeout(() => location.reload(), 500);
    },
    async saveAs() {
      const n = await dialog({ title: 'Save As', placeholder: 'path/name.ext', input: true, ok: 'Save', value: '' });
      if (!n || !n.trim()) return;
      const p = n.trim().startsWith('/') ? n.trim() : (S.rootAbs || '.') + '/' + n.trim();
      call('nvim_cmd', [{ cmd: 'saveas', args: [p] }, {}]).catch(fail);
    },
    toggleAutoSave: () => c.settings.set('files.autoSave', c.settings.get('files.autoSave') === 'off' ? 'afterDelay' : 'off'),
    async closeEditor() {
      if (S.st.mod) {
        const r = await dialog({ title: 'Do you want to save the changes?', text: 'Your changes will be lost if you do not save them.', buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't Save", value: 'no' }, { label: 'Save', value: 'yes', primary: true }] });
        if (r === 'yes') await call('nvim_command', ['write']).catch(fail);
        else if (r === 'no') return call('nvim_command', ['bdelete!']).catch(fail);
        else return;
      }
      call('nvim_command', ['bdelete']).catch(fail);
    },
    quit() { if (window.Native && window.Native.quit) window.Native.quit(); else toast('Close this tab or the app to exit'); },
    openSettings: () => c.openSettings(),
    openJson: (kind) => c.openJson(kind),
    openKeybindings: () => c.openKeybindings(),
    zoom(delta) {
      const k = 'editor.fontSize';
      if (delta === 0) c.settings.reset(k); else c.settings.set(k, c.settings.get(k) + delta);
    },
    async clipboard(kind) {
      if (kind === 'paste') {
        let t = await readClip();
        if (t === null) t = await dialog({ title: 'Paste', text: 'This browser does not allow reading the clipboard. Paste your text here.', input: true, ok: 'Paste' });
        if (t) call('nvim_paste', [t, true, -1]).catch(fail);
        return;
      }
      let r;
      try { r = await lua("return require('nvgui').selection()"); } catch (e) { return fail(e); }
      if (!(await writeClip(r[0]))) toast('Could not copy to the clipboard');
      if (kind === 'cut') keys(r[1] ? (r[2] === 's' || r[2] === 'S' || r[2] === '\x13' ? '<BS>' : 'd') : '<C-o>dd');
    },
    selectAll: () => keys(vim() ? 'ggVG' : '<C-o>gg<C-o>VG<C-g>'),
    find: (replace) => keys(vim() ? (replace ? ':%s/' : '/') : (replace ? '<C-o>:%s/' : '<C-o>/')),
    runFile: () => runCurrentFile(c),
    openTerminal: () => runInPanel(c, '', {}),
    runInPanel: (cmd) => runInPanel(c, String(cmd || ''), { raw: true }),
    runClaude: () => runInPanel(c, 'claude', { raw: true }),
    about() {
      const e = S.env;
      dialog({ title: 'About', text: 'Nvim GUI ' + (c.version || '') + (e ? '\nConnected to ' + e.label + (e.nvim ? '\n' + e.nvim : '') + (e.node ? '\nNode ' + e.node : '') : ''), buttons: [{ label: 'OK', value: true, primary: true }] });
    },
    restartEditor: () => c.restartEditor(),
    showGuide() {
      if (window.Native && window.Native.showGuide) window.Native.showGuide();
      else toast('The connection guide is part of the Android app');
    },
    async stopBackend() {
      const ok = await dialog({ title: 'Stop Backend', text: 'The editor backend will save your open files and stop. The app starts it again next time it opens.', ok: 'Stop' });
      if (!ok) return;
      try { await api('/api/shutdown', {}); toast('Backend stopped'); } catch (e) { fail(e); }
    },
  };
}
