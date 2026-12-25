## What's new in 0.5.23

- **Welcome message lined up.** The title, feature table and closing lines are now centred on the same axis, on any screen size.
- **App icon on the welcome message**, drawn as text art.

## What's new in 0.5.22

- **New welcome message** on an empty editor, in place of Neovim's intro.
- **Safer HTML preview.** Inside the Android app, scripts in a previewed page no longer run, because they could reach the app's native functions such as the clipboard. **Run scripts** opens the page in your browser instead.

## What's new in 0.5.21

- **Resize split windows.** Drag the small grip on the divider between two windows, side by side or stacked.
- **Copilot has its own settings page.** It is no longer part of the app's Settings. Open it with the gear in the Copilot panel.

## What's new in 0.5.20

- **No file path strip between splits.** When windows are stacked, only a thin divider separates them.
- **Copilot settings button.** A gear next to the history and new chat icons opens **Settings → Copilot**.
- **Chat history opens as a full page** instead of a popup, with search, rename, delete and delete all.

## What's new in 0.5.19

- **A split tab shows on one side only.** Dragging a tab to a side, or using **Split Right** or **Split Down**, now moves it there instead of leaving a copy behind. With only one file open there is nothing to leave on the other side, so the app asks you to open a second file first. **Open Preview to the Side** works with one file as before.

## What's new in 0.5.18

- **Copilot account moved to Settings.** Sign in, sign out and the inline suggestions switch are now under **Settings → Copilot**. The Copilot panel holds only the chat, with a shortcut to Settings until you are signed in.
- **Fixed:** split view showed an extra empty tab row and path bar above the tabs.
- **Fixed:** the preview, run, split and more icons moved to the left in split view. They now stay at the top right.
- **Fixed:** the editor's scroll bar drew over the split tab bars.

## What's new in 0.5.17

- **Preview as an editor window.** Press and hold (or right-click) a code tab and choose **Open Preview** or **Open Preview to the Side**, or tap the preview icon at the top right. It splits, resizes and closes like any code window and updates as you type.
- **Preview in other browsers.** **Open Preview in Browser** opens the file in your default browser and copies the link for any other browser on the same phone. It shows the saved file and updates when you save.
- **Terminal copy and paste like VS Code.** Press and hold to select a word, drag to extend, then choose **Copy**, **Paste**, **Select All** or **Clear**. With a mouse, select and right-click. Ctrl+C copies when text is selected, Ctrl+V pastes. The Copy text and Paste buttons are gone.
- **Fixed:** chat **History** failed with "Cannot read properties of null".
- **Fixed:** the History and New chat buttons are now icons and fit their borders.

## What's new in 0.5.16

- **Copying from the terminal works.** Press and hold the terminal (or tap **Copy text**) to get its text with Android's normal selection handles, then use **Copy selected**, **Copy all** or the system Copy menu. There is also a **Paste** button, and Ctrl+Shift+C / Ctrl+Shift+V on a keyboard. The buttons now sit in their own bar inside the terminal, where a narrow screen cannot push them out of view.
- **Preview panel.** Live preview of Markdown (tables, math, Mermaid diagrams), Mermaid files, HTML and SVG. Scripts in HTML files run only when you tick "run scripts".
- **Data panel.** CSV and TSV files and SQLite databases as a spreadsheet: tap a header to sort, drag its edge to resize, filter by text or from a list, and double tap a cell to edit.
- **API panel.** A form for HTTP requests with bearer, basic and API key auth, and a collapsible JSON view of the reply.
- **Git Graph panel.** A commit graph with branches; tap a commit to see changes, check it out, branch from it, or start an interactive rebase and drag commits to reorder, squash or drop them.

Find the new panels in the **View** menu or the bottom panel's tabs. The first start after updating downloads new packages, so it takes longer.

## What's new in 0.5.15

- **Replies appear as they are written.** The text of Copilot's answer now streams in live, with a blinking cursor, instead of arriving all at once. Code blocks and formatting build up as it goes.
- **A proper waiting animation.** Until the first words arrive you see Copilot's avatar, three bouncing dots, a shimmering placeholder where the answer will be, a label that changes with the wait (Thinking, Working on it, Still working...) and a running timer.
- **Stop button.** Stop ends an answer that is taking too long and keeps whatever was already written.
- **Chat management.** Every chat is saved on the phone (`~/.nvgui/chats`) and the last one reopens when you come back. The panel has a **History** menu to switch between chats (with how long ago each was used), rename the current chat, delete it, or delete all chats, and **New chat** keeps the old one in the history. Chats are named from your first question.

## What's new in 0.5.14

- **Chat reply no longer crashes with "tempname must not be called in a fast event context".** The temporary-file fix in 0.5.13 used a Neovim function that is not allowed inside curl's background callback, so the reply failed at the last step. It now uses plain Lua and the system timer only, which is allowed there. Checked with a real JSON request through Copilot Chat's curl helper in a Termux-like setup with no `/tmp`.

## What's new in 0.5.13

- **Chat no longer fails with "Failed to open /tmp/plenary_curl_...headers".** The curl helper that Copilot Chat uses saves each reply's headers in `/tmp` (or `$XDG_RUNTIME_DIR`). Termux has neither, so every chat request failed once sign-in was done. The app now points it at a folder that exists and can be written to (Termux's temporary folder, or `~/.nvgui/tmp` as a last resort).

## What's new in 0.5.12

- **Chat sign-in fixed ("attempt to index local 'res'").** The newer Copilot server keeps its login in its own database instead of the old `~/.config/github-copilot/apps.json` file that Copilot Chat reads, so chat found no login and tried to sign in by itself, and that step failed with no message. The chat now asks for its own GitHub code the first time (same Copilot app and account), shows it with Copy and Open GitHub buttons, saves the login, and then answers your question by itself. This is done with curl, so a network problem is shown in words instead of an empty error.
- **Chat works on Termux.** Copilot Chat writes temporary files to `/tmp`, which Termux does not have, so chat requests would have failed right after sign-in. It now uses Neovim's own temporary folder.
- **Clearer network errors.** When the model list cannot be loaded, the message now also says whether curl can reach GitHub, and why not if it cannot.

## What's new in 0.5.11

- **Fixed "Copilot Chat failed: Model not found".** Copilot Chat keeps the list of models for 5 minutes, and that included an empty list from a request that ran before sign-in finished (or failed for a moment), so every question failed the same way. The app now forgets an empty list and asks again, and picks a model your account really has (it tries GPT-4.1, GPT-4o and GPT-5 mini, then any other available model) instead of insisting on one default.
- **Model menu.** A new **Model** button in the chat box lists the models your account can use, so you can choose which one answers. The choice is kept until you pick another.
- **Real reasons for chat failures.** If the model list still cannot be loaded, the chat now says why (for example a sign-in or network problem) instead of "Model not found". Press Copy error to share it.

## What's new in 0.5.10

- **Inline suggestions can be turned off and on.** The switch in the Copilot panel now works, for every file, and remembers your choice after a restart. Before, the button changed nothing visible and could not turn suggestions back on.
- **Cleaner account area.** After signing in, your name shows as one small line with a small Sign out link, and inline suggestions are a simple switch. The chat gets the space.
- **New chat design, like the one in VS Code.** Your questions appear in a rounded box and Copilot's answers as formatted text: headings, lists, bold, inline code and links. Code blocks have a title bar with **Copy** and **Insert** (puts the code at the cursor in the open file). The input is a rounded box that grows as you type, with a round send button. There are starter ideas on an empty chat, a New chat button, and a **+ Current file** switch that sends the open file along with your question.
- **Chat works.** The chat was started without its model setup being kept, and its errors were hidden, so it only ever said "No reply". Chat is now set up properly and its real error (for example a missing model or a sign-in problem) is shown with a Copy error button. Chat also checks that curl is installed, because it needs it.
- **Reads existing sign-in correctly.** Fixed another place that read Copilot's sign-in status wrongly.

## What's new in 0.5.9

- **Copilot sign-in works.** Two bugs stopped it. (1) On Termux, Node reports its platform as "android", and the Copilot server then looked for a file-watcher module that does not exist for Android and quit immediately with exit code 1 ("Client copilot quit with exit code 1"). The app now gives the server a stand-in for that module, only on Android, so the server starts. (2) The sign-in code read Copilot's answer incorrectly, so it always reported "GitHub did not return a sign-in code" even when the connection was fine. Both are fixed: the code now appears with Copy code and Open GitHub buttons.
- **Already signed in is detected.** The Copilot panel checks in the background who is signed in, so a login made earlier, or through the terminal button, shows up by itself instead of asking you to sign in again.
- **Better error details.** When the Copilot server fails, the log lines shown now keep the end of each line, where the actual error message is.

## What's new in 0.5.8

- **You can copy text from the terminal.** The Terminal panel has three new buttons. **Select** turns on finger selection: drag over the text to highlight it. **Copy** copies the highlighted text. **Copy all** copies everything in the terminal in one tap, which is the easy way to share a long error. Turn Select off to scroll again.
- **Copilot errors show the real cause.** When the Copilot server does not start, the sign-in message now includes the last lines of the server log (where the server's own error is written) instead of only "Offline". The sign-in screen also has a **Copy error** button.
- **Faster failure.** If the Copilot server never starts, the app now reports it after 45 seconds instead of waiting two minutes.

## What's new in 0.5.7

- **Sign-in you can see.** Pressing Sign in with GitHub now shows "Contacting GitHub…" with a running timer and a Cancel button, so it never looks like nothing happened. The screen explains that GitHub signs Copilot in with a code (GitHub does not accept a username and password for Copilot), then shows the code with Copy code and Open GitHub buttons.
- **Sign in using the terminal.** A new button runs the sign-in in the Terminal panel. It prints the GitHub address and the code, waits while you approve, and shows any error in plain text. The login is shared with the app. You can also run it yourself: `nvim --headless --cmd "set rtp^=$HOME/nvgui/nvim" -c "lua require('nvgui.ai').cli_signin()"`.
- **Installs check first.** Installing Copilot, Copilot Chat or the helper tools now checks whether they are already installed and does nothing if they are. A half-finished earlier install (an empty plugin folder) is cleaned up and redone instead of failing.
- **Fewer tools needed.** Copilot now needs only Node.js 22 or newer with npm. curl and unzip are no longer required.

## What's new in 0.5.6

- **Copilot download is now small and fast.** Copilot's own installer fetched a 470 MB file and gave up after 10 minutes, so on mobile data it could never finish (and each retry left more gigabytes of leftovers). The app now installs the Copilot server from npm instead: about 30 MB to download and 93 MB on disk, usually done in under a minute. If npm fails, the panel shows npm's real error, and Try download again starts a clean attempt.
- **Space comes back automatically.** Once the new server is in place, the old Copilot download cache (`~/.local/share/nvim/copilot.lua`) is deleted.
- **Copilot needs npm.** The Copilot panel's needed-tools check now includes npm (it comes with Node.js in Termux).

## What's new in 0.5.5

- **Copilot helper no longer cancelled.** The helper download was being cancelled by the app itself right after it began, so the panel stayed on "downloading". A running download is now left alone, and Try download again really starts a new one. The app waits for a slow download (up to 15 minutes) and shows the real error the moment it fails.
- **Copilot works right after installing it.** Installing Copilot from the Copilot panel no longer needs an editor restart.
- **Clear message for old Neovim.** Copilot needs Neovim 0.11 or newer. If yours is older, the panel says so and how to update it.
- **All output goes to the Terminal panel.** Run File, F5-style runs, Open terminal, Open Claude Code and any `:terminal` command no longer open a terminal inside the editor. They run in the Terminal panel at the bottom, in the right folder. (Debug sessions keep their own terminal because the debugger needs it.)
- **Fixed the Run File output showing as a strange tab** (for example a tab named `0'` full of numbers).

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
