# nvgui

A touch-friendly GUI for your own Neovim. The Android app only displays the UI; Neovim and the bridge run in Termux or the Android Linux environment.

```
Android app (WebView)  <-- http/WebSocket -->  bridge (Node)  <-->  nvim
```

## First start (Android)

The app opens an interactive guide the first time. Follow it and the app installs and starts the backend in Termux by itself, then opens the editor. Later launches start the backend automatically and it stops by itself when idle (see `nvgui.backend.*` in settings). The sections below are for setting it up by hand.

## Set up the backend (Termux)

```
pkg install nodejs neovim git
git clone https://github.com/YOUR-NAME/nvgui ~/nvgui
cd ~/nvgui/bridge && npm install --omit=dev
cd ~/your-project && node ~/nvgui/bridge/server.js
```

The bridge prints a URL like `http://127.0.0.1:7681/?token=...`. Paste it into the app on first launch, or open it in any browser to try the web version.

Neovim keeps running in the background while the bridge runs, so you can leave the app and come back.

One line installs everything (Termux or Debian/Ubuntu) and starts the bridge:

```
mkdir -p ~/nvgui && curl -fsSL https://github.com/YOUR-NAME/YOUR-REPO/releases/latest/download/nvgui-backend.tar.gz | tar xz -C ~/nvgui && sh ~/nvgui/tools/setup.sh --start
```

### If `pkg` or `node` fail with "CANNOT LINK EXECUTABLE"

Errors such as `cannot locate symbol "SSL_set_quic_tls_early_data_enabled"` (curl) or `library "libicui18n.so.79" not found` (node) mean Termux packages are only partly upgraded. Termux does not support that. `pkg` itself needs a working curl, so repair with `apt` directly:

```
apt update && apt full-upgrade -y
```

"No mirror or mirror group selected" is only a warning. Run `termux-change-repo` to pick one. Use Termux from F-Droid, not the Play Store. The app's setup does all of this for you and shows the output in Termux and in the app. The log is `~/nvgui-setup.log`.

## Linux environment (VM)

The VM has its own network. Start the bridge with `NVGUI_HOST=0.0.0.0 node server.js` and use the VM's address (or a forwarded port) in the app. The token is the only protection on that network, so keep it secret (`~/.nvgui/token`).

## Update by uploading one zip

Name every update zip so it starts with `nvgui`, for example `nvgui-0.3.0.zip`, and upload it to the repository (any folder). The `Build APK` workflow then:

1. unpacks every `nvgui*.zip` it finds, oldest version first, over the repository (the top-level `nvgui/` folder inside the zip is optional);
2. commits the files and deletes the zip;
3. builds the APK and publishes a release named after `versionName` with `RELEASE_NOTES.md` as its notes.

Notes:
- The workflow file itself (`.github/workflows/build.yml`) is never changed by a zip, because GitHub does not let the built-in token edit workflows. When a new `build.yml` ships, paste it in once through the GitHub editor.
- A zip can contain `DELETE_FILES.txt`, one path per line, to remove files that no longer exist.
- Files are only added or replaced, never removed, unless listed in `DELETE_FILES.txt`.

## Settings and shortcuts

Open settings with `Ctrl+,` (or the gear in the activity bar). Settings are stored as `settings.json` and shortcuts as `keybindings.json` in `~/.nvgui` on the machine running the bridge, in VS Code's format. You can paste settings from VS Code's own `settings.json`: names the app does not know yet are kept untouched.

## Layout

- Drag a view's icon, tab or grip to move it between the four docks. Drop on another view to swap.
- Drag the thin line between a dock and the editor to resize it.
- Long press an icon (or use the ⋯ buttons) to pin or hide views.
- Settings under "Nvim GUI" turn on auto hide for each bar.

## Preview without a backend

Open `web/preview.html` in a browser (or the standalone `nvgui-preview.html`). It shows the full interface running on sample content, so you can look around before the app and bridge are set up. Icons load from the internet in this mode. Rebuild it with `node tools/make-preview.js` after changing files in `web/`.

To remove preview mode completely, run `tools/remove-preview.sh` from the repository root. Everything it touches is marked `PREVIEW` in the code.

## What you get

- VS Code-style layout: editor tabs, side bar (Explorer, Source Control, Problems, Commands), command palette, status bar.
- A Neovim color scheme modeled on VS Code Dark Modern, applied automatically. Your own config can override it, and `NVGUI_THEME=none` turns it off.
- Language servers start automatically once installed from the **Tools** view (Python, JS/TS, C/C++, Lua, Rust, shell, web files, Go). Definition, references, rename, format and quick fix are in the palette.
- Debugging through nvim-dap (install it from Tools), source control with side-by-side diffs and margin markers, Copilot suggestions and chat, and Claude Code in a panel.
- Bottom panels for live preview (Markdown, math, Mermaid, HTML, SVG), a data grid (CSV/TSV, SQLite), an HTTP API client and a Git graph with interactive rebase.
- Preview in an editor split (press and hold a tab) or in another browser.
- Terminal: press and hold to select, then copy or paste.
- Tools install into `~/.nvgui` (npm packages and plugins) or through `pkg` in Termux or `apt-get` elsewhere.

## Options

| Variable | Default | Meaning |
|---|---|---|
| `NVGUI_PORT` | `7681` | Port to listen on |
| `NVGUI_HOST` | `127.0.0.1` | Address to listen on |
| `NVGUI_NVIM` | `nvim` | Neovim executable |
| `NVGUI_THEME` | (on) | Set to `none` to skip the bundled color scheme |

Extra arguments go to Neovim, for example `node server.js notes.md`.

## Build the APK

Push to GitHub. The `Build APK` workflow builds `nvgui-debug.apk` and uploads it as an artifact. Pushing a tag like `v0.1.0` also publishes a release with the APK and the backend bundle.

## Notices

Colors in `nvim/colors/vscode-dark-modern.lua` and `web/index.html` follow VS Code's Dark Modern theme (microsoft/vscode, MIT license, Copyright Microsoft Corporation). Icons come from `@vscode/codicons`, installed by `npm install`; check that package for its license terms. This project is not affiliated with or endorsed by Microsoft.
