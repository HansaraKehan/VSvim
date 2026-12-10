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
