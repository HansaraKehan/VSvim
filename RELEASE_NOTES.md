## What's new in 0.5.7

- **The editor backend now comes inside the app.** Termux no longer needs to reach github.com to update it. The app hands the matching backend to Termux on the phone itself. Old backends are replaced automatically, and the editor packages already installed are kept.
- **Connection repair.** If Termux cannot resolve github.com, setup tries other DNS servers and keeps the one that works. The Copilot panel has a Fix connection button next to Try download again.
- **No more "Press ENTER" screens.** Long messages no longer stop and wait. If a prompt does appear, the app answers it, so files open and typing works again.
- Holding a tab to drag it works again: long-press no longer opens a text or context menu on tabs.

## What's new in 0.5.6

- **Fixed setup freezing at 96%.** The Termux script stopped the old backend with a pattern that also matched the script itself, so it killed itself right before starting the new backend. It now stops only the old backend.
- When Termux cannot find github.com, it now says what to check (internet, VPN, Private DNS).

## What's new in 0.5.5

- **Updates now actually reach the editor.** Before, if an older backend was still running in Termux, the app reused it and none of the new features showed up. The app now checks the running backend's version, stops an old one and starts the new one, downloading it first. Termux shows this happening.
- Everything from 0.5.4 (Run in the Terminal panel, split tab bars, Copilot helper download with permission, unselectable interface text) now takes effect after this update.

## What's new in 0.5.4

- **Run File now uses the Terminal panel** (Run button, Ctrl+F5, Run menu). The output shows there with the exit code, instead of in a separate editor window. It picks whichever compiler exists (g++, clang++, gcc, clang), and works for Python, JavaScript, TypeScript, shell, C, C++, Go, Java, Rust, Ruby, PHP and Perl.
- **Missing compilers and interpreters.** If a language tool is missing, the app asks first, then installs it through Termux and runs the file.
- **Copilot helper download.** The panel asks permission before downloading the Copilot helper, installs missing tools (Node.js 22+, curl, unzip) for you, shows progress and has Try again buttons. Copilot messages no longer freeze the editor.
- **Split view tabs.** Every split gets its own tab bar above it, like VS Code.
- **No accidental text selection.** Touching or dragging on tabs, panels, buttons and the terminal no longer selects or copies text. Text fields, chat messages and sign-in codes can still be selected.

## What's new in 0.5.3

- **Copilot panel.** New Copilot icon in the side bar (also Show Copilot in the View menu). Install Copilot and Copilot Chat with one tap, sign in with GitHub (a big copyable code, Copy code, Open GitHub, and the panel updates when you approve), turn suggestions on or off, sign out, and chat. Copilot now uses its Node.js server, which is what works on Termux. Needs Node 22 or newer, plus curl and unzip, which the installer adds.
- **Typing and paste.** The keyboard no longer closes right after it opens. Long-press in the editor for Paste, Copy, Cut, Select All, Show Keyboard and Command Palette. Paste reads the real Android clipboard.
- **Terminal.** The terminal fits its panel again, the top row is visible, the terminal 1 and 2 buttons no longer overlap, and the resize handles are bigger and easier to grab.
- **Scrolling.** About 2.5 times faster, with momentum on flicks.
- **Position bar.** A VS Code style bar at the right edge of the editor shows where you are, with marks for errors, warnings and the cursor. Drag it to jump. Setting: nvgui.overviewRuler.
- **Split view.** Press and hold a tab, then drag it to an edge of the editor to split there, or to the middle to open it in that window.

## What's new in 0.5.2

Open folders anywhere on your phone.

- **File, Open Folder...** now works (also Ctrl+K Ctrl+O). A folder picker shows the folders in Termux and, once allowed, your phone's storage, with shortcuts for Home, Phone storage, Downloads, Documents and DCIM. You can also type a path. Unsaved files are saved first, the editor restarts in the new folder, and the app remembers it as the project folder.
- **Asks for access by itself.** If Termux cannot see your phone's files, the picker asks Termux for permission automatically: Termux opens, runs `termux-setup-storage` and shows Android's "allow files and media" dialog. Tap Allow, come back, and the picker fills in without any further steps.
- Shared storage does not support symlinks or executable files, so keep node projects in Termux's home and use phone storage for plain files.

## What's new in 0.5.1

Fixes the Termux setup that got stuck at about 90% and failed on phones with half-upgraded Termux packages.

- **Real progress.** The setup screen and the starting screen now show what Termux is doing: a progress bar that follows the real steps, the current step, and the last lines of output.
- **Errors show in the app.** If a step fails, the app stops at once and shows what failed, a plain explanation for common causes (no internet, no storage, an outdated Termux), the last lines of output, and Copy error details and Try again buttons.
- **You can watch it in Termux.** On the first start, after an update, and after a failure, the setup runs in a visible Termux window that prints everything as it happens. The full log is `~/nvgui-setup.log`.
- **Checks before installing.** It looks at what is already installed (curl, tar, git, Node.js, npm, Python, Neovim 0.10 or newer), skips what works, and does not touch the package manager at all when everything is fine.
- **Repairs broken Termux packages.** Errors like `CANNOT LINK EXECUTABLE "curl": cannot locate symbol "SSL_set_quic_tls_early_data_enabled"` or `library "libicui18n.so.79" not found` mean Termux was only partly upgraded. The setup now runs a full upgrade, finishes interrupted installs, picks a mirror when none is selected, tries other mirrors if one is down, and never waits on a prompt.
- **A setup that got stuck no longer blocks the next one.** The new run stops the old one first.
- The setup screen no longer shows the word "null" above the progress bar.

### Upgrading
Install the new APK and open it. Tap Try again if the setup screen shows an error. If you were stuck before, you can close all Termux sessions first (the app now does this part itself).

## Earlier: 0.5.0

Easier setup, a backend that runs itself, and more control over how code looks.

- **Interactive setup guide** the first time the app opens. It walks you through installing Termux, allowing the app to run commands in Termux, switching on one Termux setting, installing and starting the backend, and keeping it alive in the background. Each step shows a picture of what to expect, checks itself, and moves on when it is done. After the first successful connection it never appears again; reopen it from Help, Welcome.
- **The app starts the backend by itself** when it opens and shows an animated "starting" screen while it does. The first start installs Neovim, Node.js and the backend for you.
- **The backend stops by itself** after a set time without the app connected (default 15 minutes, change it in settings, 0 turns it off). Your open files are saved first. The app starts it again next time. File menu, Stop Backend stops it right away.
- **One setup script for Termux and Linux**: `tools/setup.sh` installs everything with the right package manager and downloads a current Neovim when the system one is too old (needs 0.10 or newer). It also works in the Android Linux environment, where the guide shows the line to run.
- **Code color palettes**: Default, Vivid, Soft, Monokai, One Dark, Dracula and Solarized Dark, plus a saturation slider (try +25 for stronger colors on a phone). The settings page shows the colors before you pick.
- **Text thickness**: Regular, Medium, Semi-bold, Bold and Extra bold. It works with any font, so even phones whose font only has normal and bold get in-between steps. The font weight setting and the terminal weight are now active too.
- **Backend settings**: auto start, idle minutes and project folder.
- Back button in the app now asks you to press it twice to leave, so you do not exit by accident.

### Upgrading
Install the new APK. The app updates the backend in Termux by itself the next time it starts. If you start the backend by hand, run `sh ~/nvgui/tools/setup.sh` after downloading the new `nvgui-backend.tar.gz`.

### Downloads
- `nvgui-debug.apk`: the Android app
- `nvgui-backend.tar.gz`: the bridge, web UI, Neovim files and tools
