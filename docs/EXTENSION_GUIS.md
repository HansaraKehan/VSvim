# Community GUIs for Neovim plugins (design)

Status: **planned**. Version 0.4.0 prepares the ground: every view is registered through `registerView` in `web/views.js`, so views can already be added without changing the workbench. The loader, the manifest and the picker below come in a later release.

## What it is

A *GUI pack* is a small web page that gives a Neovim plugin a proper interface: buttons, forms, tables, previews. Anyone can write one. When you install a plugin (for example nvim-dap), the app shows the GUI packs written for it and you choose the one you like. You can switch at any time, and the plugin keeps working without a pack because Neovim itself never changes.

## Nothing is hosted by the project

There is no store and no server to run:

- A pack is a normal **GitHub repository** that carries the topic `nvgui-gui`.
- The app finds packs with GitHub's public search (`topic:nvgui-gui`), reads each repository's `nvgui-gui.json`, and shows them in the Extensions view.
- Installing means `git clone --depth 1` into `~/.nvgui/guis/<name>`. Updating is `git pull`.
- Authors publish by creating a repository and adding the topic. Stars, issues and releases on GitHub are the reviews and the support channel.
- Anything can also be installed from a pasted repository address, which works without internet search and for private repositories.

## Manifest: `nvgui-gui.json`

```json
{
  "id": "example.debug-panel",
  "name": "Debug panel with timeline",
  "version": "1.0.0",
  "description": "Variables as a collapsible tree, call stack and a timeline of steps.",
  "for": ["mfussenegger/nvim-dap"],
  "views": [
    { "id": "example.debug", "title": "Debug", "icon": "debug-alt", "kind": "side", "entry": "debug.html" }
  ],
  "permissions": ["nvim.lua", "nvim.events"]
}
```

- `for` lists the plugins (as `owner/repo`) the pack is written for. The app matches it against what is installed.
- `views` become normal views: they can be pinned, dragged to any side, swapped and resized like the built-in ones.
- `permissions` are shown before install. A pack can only use what it declares.

## How a pack runs

Each view loads in a **sandboxed iframe** (no access to the app's page, storage or network by default) and talks to the app over `postMessage`:

| Message | What it does |
|---|---|
| `nvim.lua(code, args)` | Run Lua in Neovim and get the result back. Needs `nvim.lua`. |
| `nvim.command(text)` | Run an Ex command. |
| `nvim.on(event)` | Subscribe to events (cursor moved, diagnostics changed, buffer changed, plugin events). |
| `ui.toast(text)`, `ui.openFile(path, line)` | Small interface helpers. |
| `settings.get(key)` | Read a setting such as the theme, so a pack matches light and dark themes. |

Because the host owns Neovim access, a pack cannot run shell commands or read files unless it asks for that permission, and the user approves it.

## Choosing a GUI

Settings holds one entry per plugin: `"nvgui.guis": { "mfussenegger/nvim-dap": "example.debug-panel" }`. The Extensions view shows, under each installed plugin, the available packs with a preview image, the author, the star count from GitHub and a Use button. The built-in views stay as the default.

## What a terminal editor cannot do, and how this app covers it

Neovim draws a grid of characters, so a terminal cannot show web pages, images or tables. This app is a web page around Neovim, so these limits are ours to remove. Planned work, roughly in order:

1. **Webview style panels.** The GUI pack system above. It also covers visual git history, API clients, cloud and Docker dashboards, serial plotters (through the bridge) and diagram editors.
2. **Previews.** A built-in live preview panel for Markdown, HTML and Mermaid, with math through KaTeX, in a split next to the editor. Static images and plots appear inline or in a panel, and Jupyter output from molten-nvim is shown with images and tables.
3. **Real typography.** Rendered Markdown with true heading sizes in the preview panel, while the editor keeps its fixed grid.
4. **Data grids.** A table view for CSV, TSV and SQL results with sorting, filtering, column resizing and cell editing.
5. **Mouse and touch.** Hover cards for errors and documentation as real HTML with links, dropping files into the Explorer to copy them into the project, dragging editor tabs to reorder them, pinch to zoom the editor text.
6. **Hardware and cloud tools.** Delivered as GUI packs once the permission model exists.

None of this requires changes to Neovim itself.
