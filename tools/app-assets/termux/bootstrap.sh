#!/data/data/com.termux/files/usr/bin/bash
# nvgui_bootstrap_marker
# Prepares Termux for the Nvim GUI backend and starts it. The Android app ships this script and runs it in Termux.
#
#   bootstrap.sh run TOKEN VERSION REPO IDLE_MINUTES PROJECT   check, repair, install, download, start
#   bootstrap.sh packages                                       only check, repair and install the packages
#
# What it does, in order. Each step is skipped when it is not needed, so running it again is quick:
#   1. Looks at what is already installed (curl, tar, git, node, npm, python, neovim 0.10+) and whether it runs.
#   2. Only if something is missing or broken: fixes the package source, finishes interrupted installs, upgrades all
#      packages when they are out of sync (Termux does not support partial upgrades) and installs what is missing.
#   3. Downloads the backend when it is missing or old, installs its npm packages, and starts it.
# Everything it prints is shown in the Termux window and written to ~/nvgui-setup.log. When the app passes a TOKEN,
# progress, output lines and errors are also sent to the app (127.0.0.1:7682) so it can show them.
set -u

PREFIX="${PREFIX:-/data/data/com.termux/files/usr}"
HOME="${HOME:-/data/data/com.termux/files/home}"
export PREFIX HOME DEBIAN_FRONTEND=noninteractive
export PATH="$PREFIX/bin:$PATH"

CMD="${1:-run}"
TOKEN="${2:-}"
VERSION="${3:-}"
REPO="${4:-}"
IDLE="${5:-15}"
PROJECT="${6:-$HOME}"

STATUS_PORT=7682
STATE="$HOME/.nvgui"
LOG="$HOME/nvgui-setup.log"
BRIDGE_LOG="$HOME/nvgui-bridge.log"
TAIL="$STATE/last-output.txt"
HB_PID=""
PCT=0
BROKEN=0
NEED=()
# The command a person can paste into Termux if the automatic step fails. Set per stage.
FIX_CMD=""
PKG_FIX="apt update && apt full-upgrade -y && apt install -y nodejs neovim git python curl tar"

mkdir -p "$STATE" 2>/dev/null
: > "$TAIL"

# ---------------------------------------------------------------- talking to the app and the terminal
# emit KIND PERCENT TEXT: one line to the app. Silent when the app is not listening.
emit() {
  [ -n "$TOKEN" ] || return 0
  local t="${3-}"
  t="${t//$'\r'/}"; t="${t//$'\e'/}"; t="${t//$'\t'/ }"; t="${t:0:400}"
  { printf '%s\t%s\t%s\t%s\n' "$TOKEN" "$1" "${2:-0}" "$t" > "/dev/tcp/127.0.0.1/$STATUS_PORT"; } 2>/dev/null || true
}

stamp() { date +%T 2>/dev/null || true; }

# note TEXT: a line of information
note() {
  printf '%s\n' "$*"
  printf '[%s] %s\n' "$(stamp)" "$*" >> "$LOG"
  emit log "$PCT" "$*"
}

# progress PERCENT TEXT: a new step
progress() {
  PCT="$1"; shift
  printf '\n\033[1;34m==> %s\033[0m\n' "$*"
  printf '[%s] == %s\n' "$(stamp)" "$*" >> "$LOG"
  emit step "$PCT" "$*"
}

# run COMMAND...: runs it, shows its output live in the terminal and the app, and keeps the last lines for errors.
run() {
  : > "$TAIL"
  local rc line
  set -o pipefail
  "$@" 2>&1 < /dev/null | while IFS= read -r line || [ -n "$line" ]; do
    printf '%s\n' "$line"
    printf '%s\n' "$line" >> "$LOG"
    printf '%s\n' "$line" >> "$TAIL"
    emit log "$PCT" "$line"
  done
  rc="${PIPESTATUS[0]}"
  set +o pipefail
  return "$rc"
}

# hint_for: a plain explanation for the most common failures, read from the last output
hint_for() {
  local t
  t="$(tr '\n' ' ' < "$TAIL" 2>/dev/null)"
  case "$t" in
    *"No space left"*) echo "The phone is out of storage. Free some space and try again." ;;
    *"Could not get lock"*|*"Unable to acquire the dpkg"*|*"dpkg frontend lock"*) echo "Another package task is running in Termux. Close the other Termux windows and try again." ;;
    *NO_PUBKEY*|*"is not signed"*|*"does not have a Release file"*|*"404  Not Found"*) echo "The Termux package source looks outdated. Install Termux from F-Droid (the Play Store version is no longer updated), then try again." ;;
    *"Could not resolve"*|*"Temporary failure"*|*"Network is unreachable"*|*"Connection timed out"*|*"Could not connect"*|*"Unable to connect"*|*"Failed to fetch"*|*"Failed to connect"*) echo "Termux could not reach the internet or the package server. Check the connection and try again." ;;
    *"CANNOT LINK"*) echo "Termux packages are out of sync. In Termux run: apt update && apt full-upgrade -y, then try again." ;;
  esac
}

# fail TITLE [HINT]: shows the error in the terminal and the app, then stops
fail() {
  local title="$1" hint="${2:-}"
  [ -n "$hint" ] || hint="$(hint_for)"
  printf '\n\033[1;31m!! %s\033[0m\n' "$title"
  [ -z "$hint" ] || printf '%s\n' "$hint"
  printf '[%s] ERROR: %s %s\n' "$(stamp)" "$title" "$hint" >> "$LOG"
  [ -n "$hint" ] && emit hint "$PCT" "$hint"
  if [ -n "$FIX_CMD" ]; then
    printf "\nTo fix it by hand, paste this into Termux:\n  %s\n" "$FIX_CMD"
    emit fix "$PCT" "$FIX_CMD"
  fi
  emit error "$PCT" "$title"
  printf 'The full log is in ~/nvgui-setup.log\n'
  if [ -t 0 ]; then
    printf '\nPress Enter to close this window. '
    read -r _ || true
  fi
  exit 1
}

# ---------------------------------------------------------------- session housekeeping
cleanup() {
  [ -z "$HB_PID" ] || kill "$HB_PID" 2>/dev/null
  [ "$(cat "$STATE/bootstrap.pid" 2>/dev/null)" != "$$" ] || rm -f "$STATE/bootstrap.pid"
  command -v termux-wake-unlock >/dev/null 2>&1 && termux-wake-unlock 2>/dev/null
  return 0
}

# A setup that was started earlier and got stuck would hold the package manager. Stop it first.
kill_previous() {
  local old
  old="$(cat "$STATE/bootstrap.pid" 2>/dev/null)"
  case "$old" in ''|*[!0-9]*) old="" ;; esac
  if [ -n "$old" ] && [ "$old" != "$$" ] && kill -0 "$old" 2>/dev/null \
     && grep -aqE 'nvgui_bootstrap_marker|bootstrap\.sh' "/proc/$old/cmdline" 2>/dev/null; then
    note "Stopping an earlier setup that is still running (process $old)"
    command -v pkill >/dev/null 2>&1 && pkill -P "$old" 2>/dev/null
    kill "$old" 2>/dev/null
    sleep 2
    command -v pkill >/dev/null 2>&1 && pkill -9 -P "$old" 2>/dev/null
    kill -9 "$old" 2>/dev/null
  fi
  echo "$$" > "$STATE/bootstrap.pid"
}

start_session() {
  trap cleanup EXIT
  kill_previous
  # Keeps the phone awake while packages install, so Android does not pause Termux half way.
  command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock 2>/dev/null
  if [ -n "$TOKEN" ]; then
    ( while :; do sleep 5; emit beat 0 ""; done ) &
    HB_PID=$!
  fi
}

# ---------------------------------------------------------------- what is installed
# probe COMMAND [ARGS]: 0 when it runs, 1 when it is missing, 2 when it exists but cannot run
probe() {
  command -v "$1" >/dev/null 2>&1 || return 1
  "$@" >/dev/null 2>&1 || return 2
  return 0
}

# Neovim 0.10 or newer is required (the editor integration uses its newer Lua APIs).
nvim_ok() {
  local v major rest minor
  command -v nvim >/dev/null 2>&1 || return 1
  v="$(nvim --version 2>/dev/null | head -n 1 | sed 's/[^0-9.]//g')"
  major="${v%%.*}"
  rest="${v#*.}"
  minor="${rest%%.*}"
  [ "${major:-0}" -gt 0 ] 2>/dev/null || [ "${minor:-0}" -ge 10 ] 2>/dev/null
}

add_need() {
  local p
  for p in "${NEED[@]:-}"; do [ "$p" = "$1" ] && return 0; done
  NEED+=("$1")
}

# check LABEL PACKAGE COMMAND [ARGS]
check() {
  local label="$1" pkg="$2" r
  shift 2
  probe "$@"; r=$?
  case "$r" in
    0) note "  [ok]       $label is installed" ;;
    1) note "  [missing]  $label"; add_need "$pkg" ;;
    *) note "  [broken]   $label is installed but does not run"; add_need "$pkg"; BROKEN=1 ;;
  esac
  return "$r"
}

inspect() {
  NEED=(); BROKEN=0
  check curl curl curl --version
  check tar tar tar --version
  check git git git --version
  check node nodejs node -v
  check npm nodejs npm --version
  check python python python3 --version
  if check neovim neovim nvim --version; then
    if ! nvim_ok; then note "  [old]      neovim is older than 0.10"; add_need neovim; fi
  fi
  return 0
}

# ---------------------------------------------------------------- the package manager
APT_OPTS=(-y -o Dpkg::Options::=--force-confold -o Dpkg::Options::=--force-confdef
          -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30)
MIRRORS=(
  "https://packages-cf.termux.dev/apt/termux-main"
  "https://packages.termux.dev/apt/termux-main"
  "https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main"
  "https://mirrors.bfsu.edu.cn/termux/apt/termux-main"
  "https://mirror.nju.edu.cn/termux/apt/termux-main"
)

# "No mirror or mirror group selected": pick the default one without asking.
ensure_mirror() {
  local cm="$PREFIX/etc/termux/chosen_mirrors" md="$PREFIX/etc/termux/mirrors"
  if [ ! -e "$cm" ] && [ -e "$md/default" ]; then
    ln -sf "$md/default" "$cm" 2>/dev/null && note "No Termux mirror was selected. Using the default one."
  fi
}

check_space() {
  local avail
  avail="$(df -Pk "$PREFIX" 2>/dev/null | tail -n 1 | tr -s ' ' | cut -d' ' -f4)"
  case "$avail" in ''|*[!0-9]*) return 0 ;; esac
  if [ "$avail" -lt 400000 ]; then
    echo "Only $((avail / 1024)) MB free" > "$TAIL"
    fail "Not enough free storage" "Termux needs about 500 MB free to install Neovim and Node.js. Free some space and try again."
  fi
}

# Process ids of apt or dpkg tasks that are running right now (other than this script)
pkg_busy() {
  local p n out=""
  for p in /proc/[0-9]*; do
    [ "${p#/proc/}" = "$$" ] && continue
    n=""
    { read -r n < "$p/comm"; } 2>/dev/null || continue
    case "$n" in apt|apt-get|dpkg|aptitude) out="$out ${p#/proc/}" ;; esac
  done
  echo "$out"
}

wait_for_package_manager() {
  local i=0 b
  while b="$(pkg_busy)"; [ -n "${b// /}" ]; do
    i=$((i + 1))
    [ "$i" -eq 1 ] && note "Another package task is running (process$b). Waiting for it to finish..."
    if [ "$i" -gt 60 ]; then
      echo "Could not get lock: another apt or dpkg process is still running (process$b)" > "$TAIL"
      FIX_CMD="pkill -f apt; pkill -f dpkg; dpkg --configure -a && $PKG_FIX"
      fail "Another package task is blocking the installation" \
        "Close other Termux windows that are running pkg or apt, then run the command below and try again."
    fi
    sleep 2
  done
}

# Finishes a package installation that was interrupted (for example a setup that was stopped half way)
repair_dpkg() {
  if [ -n "$(ls -A "$PREFIX/var/lib/dpkg/updates" 2>/dev/null)" ] || [ "$BROKEN" = 1 ]; then
    note "Finishing any package installation that was interrupted"
    run dpkg --configure -a --force-confold || true
  fi
}

apt_update() {
  local src="$PREFIX/etc/apt/sources.list" m
  progress 16 "Updating the package list"
  run apt-get update -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 && return 0
  [ -f "$src.nvgui-backup" ] || cp "$src" "$src.nvgui-backup" 2>/dev/null
  # No internet at all would fail on every mirror and take minutes, so stop when two in a row cannot even resolve a name.
  local offline=0
  for m in "${MIRRORS[@]}"; do
    note "That package source did not answer. Trying $m"
    printf 'deb %s stable main\n' "$m" > "$src"
    run apt-get update -o Acquire::Retries=2 -o Acquire::http::Timeout=20 -o Acquire::https::Timeout=20 && return 0
    if grep -qE "Could not resolve|Temporary failure resolving|Network is unreachable" "$TAIL" 2>/dev/null; then
      offline=$((offline + 1)); [ "$offline" -lt 2 ] || break
    else
      offline=0
    fi
  done
  [ ! -f "$src.nvgui-backup" ] || cp "$src.nvgui-backup" "$src" 2>/dev/null
  return 1
}

upgrade_all() {
  progress "$1" "Upgrading all Termux packages (Termux needs them in sync, this can take a few minutes)"
  repair_dpkg
  run apt-get full-upgrade "${APT_OPTS[@]}" && return 0
  note "The upgrade stopped. Repairing and trying once more."
  repair_dpkg
  run apt-get --fix-broken install "${APT_OPTS[@]}" || true
  run apt-get full-upgrade "${APT_OPTS[@]}"
}

ensure_packages() {
  local upgraded=0
  FIX_CMD="$PKG_FIX"
  progress 6 "Checking what is already installed"
  inspect
  if [ "${#NEED[@]}" -eq 0 ]; then
    note "Everything needed is already installed. Skipping package installation."
    return 0
  fi
  note "To install or repair: ${NEED[*]}"
  progress 10 "Preparing the Termux package manager"
  check_space
  ensure_mirror
  wait_for_package_manager
  repair_dpkg
  apt_update || fail "Could not download the package list"

  if [ "$BROKEN" = 1 ]; then
    upgrade_all 22 || fail "Could not upgrade the Termux packages"
    upgraded=1
  fi

  progress 45 "Installing ${NEED[*]}"
  if ! run apt-get install "${APT_OPTS[@]}" "${NEED[@]}"; then
    if [ "$upgraded" = 0 ]; then
      upgrade_all 50 || fail "Could not upgrade the Termux packages"
      upgraded=1
      progress 58 "Installing ${NEED[*]}"
      run apt-get install "${APT_OPTS[@]}" "${NEED[@]}" || fail "Could not install ${NEED[*]}"
    else
      fail "Could not install ${NEED[*]}"
    fi
  fi
  hash -r

  progress 62 "Checking the installed packages"
  inspect
  if [ "${#NEED[@]}" -gt 0 ]; then
    note "Some packages still do not run. Reinstalling them with their libraries."
    run apt-get install --reinstall "${APT_OPTS[@]}" "${NEED[@]}" libicu openssl libcurl || true
    hash -r
    inspect
    [ "${#NEED[@]}" -eq 0 ] || fail "These still do not work after installing: ${NEED[*]}" \
      "Run the command below in Termux. If that fails too, install Termux from F-Droid and try again."
  fi
  FIX_CMD=""
  return 0
}

# ---------------------------------------------------------------- the backend
backend_version() {
  grep -o '"version"[^,]*' "$HOME/nvgui/bridge/package.json" 2>/dev/null | head -n 1 | tr -dc '0-9.'
}

fetch_backend() {
  local dir="$HOME/nvgui" tmp="$HOME/.nvgui/backend.tar.gz" have
  have="$(backend_version)"
  if [ -f "$dir/bridge/server.js" ] && { [ -z "$VERSION" ] || [ "$have" = "$VERSION" ]; }; then
    note "The backend ${have:+$have }is already downloaded."
    return 0
  fi
  progress 66 "Getting the editor backend"
  # First choice: the copy packed inside the app. It matches the app version and needs no internet.
  if [ -n "$TOKEN" ] && run curl -fsS --connect-timeout 5 -o "$tmp" "http://127.0.0.1:$STATUS_PORT/backend.tar.gz?token=$TOKEN" \
     && tar tzf "$tmp" >/dev/null 2>&1; then
    mkdir -p "$dir"
    if run tar xzf "$tmp" -C "$dir"; then
      rm -f "$tmp"
      note "Installed the editor backend that comes with the app."
      return 0
    fi
  fi
  rm -f "$tmp"
  note "The app has no bundled backend. Trying to download it from GitHub."
  FIX_CMD="mkdir -p ~/nvgui && curl -fL https://github.com/${REPO:-OWNER/REPO}/releases/latest/download/nvgui-backend.tar.gz | tar xz -C ~/nvgui"
  if [ -z "$REPO" ]; then
    if [ -f "$dir/bridge/server.js" ]; then note "No download address is known. Using the backend that is already here."; return 0; fi
    echo "No GitHub repository is set in the app." > "$TAIL"
    FIX_CMD=""
    fail "The app does not know where to download the backend from" \
      "In the setup guide type your repository as owner/name, or put the backend in ~/nvgui yourself."
  fi
  mkdir -p "$dir"
  if run curl -fL --retry 3 --connect-timeout 20 -sS -o "$tmp" "https://github.com/$REPO/releases/latest/download/nvgui-backend.tar.gz" \
     && run tar xzf "$tmp" -C "$dir"; then
    rm -f "$tmp"
    return 0
  fi
  rm -f "$tmp"
  if [ -f "$dir/bridge/server.js" ]; then
    note "The download failed. Using the backend that is already here (version ${have:-unknown}, the app is $VERSION). New features will be missing until the download works."
    if grep -q "Could not resolve" "$TAIL" 2>/dev/null; then
      note "Termux cannot find github.com. Check that the phone is online. If you use a VPN or Private DNS, switch it off or set Private DNS to Automatic, then press Try again in the app."
    fi
    emit hint "100" "Could not download backend $VERSION from github.com/$REPO releases. Running version ${have:-unknown}."
    return 0
  fi
  fail "Could not download the editor backend" \
    "$(hint_for)"
}

install_modules() {
  local b="$HOME/nvgui/bridge"
  local want have
  want="$(cd "$b" && node -p 'JSON.stringify(require("./package.json").dependencies)' 2>/dev/null | md5sum | cut -d' ' -f1)"
  have="$(cat "$HOME/nvgui/.deps" 2>/dev/null)"
  # Packages from an older install are kept when the list of packages has not changed. That needs no internet.
  if [ -f "$b/node_modules/ws/package.json" ] && { [ -z "$have" ] || [ "$have" = "$want" ]; }; then
    echo "$want" > "$HOME/nvgui/.deps"
    [ -z "$VERSION" ] || echo "$VERSION" > "$HOME/nvgui/.version"
    note "The editor packages are already installed."
    return 0
  fi
  progress 74 "Installing the editor packages (npm)"
  FIX_CMD="cd ~/nvgui/bridge && npm install --omit=dev"
  if ! (cd "$b" && run npm install --omit=dev --no-audit --no-fund --loglevel=http); then
    note "npm failed. Trying once more."
    (cd "$b" && run npm install --omit=dev --no-audit --no-fund --loglevel=http) || fail "npm could not install the editor packages"
  fi
  [ -f "$b/node_modules/ws/package.json" ] || fail "The editor packages are incomplete after npm install"
  echo "$want" > "$HOME/nvgui/.deps"
  [ -z "$VERSION" ] || echo "$VERSION" > "$HOME/nvgui/.version"
}

start_backend() {
  progress 96 "Starting the editor backend"
  note "Starting. You can switch back to the app now. Leave Termux running."
  cd "$HOME/nvgui/bridge" || fail "The backend folder is missing"
  # An older backend may still be running. Stop it so this one can use the port.
  # Anchored on purpose: this script's own text contains "node server.js", and an unanchored pattern would kill it.
  pkill -f '^node server\.js$' 2>/dev/null || true
  sleep 1
  NVGUI_TOKEN="$TOKEN" NVGUI_IDLE_MINUTES="$IDLE" NVGUI_ROOT="$PROJECT" \
    node server.js < /dev/null 2>&1 | tee -a "$BRIDGE_LOG"
  note "The backend stopped."
}

# ---------------------------------------------------------------- main
case "$CMD" in
  packages)
    ensure_packages
    ;;
  run)
    start_session
    printf '\033[1mNvim GUI setup\033[0m\nProgress is shown here and in the app. The full log is ~/nvgui-setup.log\n'
    ensure_packages
    fetch_backend
    # Termux's curl sometimes cannot resolve github.com (a bad DNS server). Copilot and updates need it, so repair that now.
    if [ -f "$HOME/nvgui/tools/fix-dns.sh" ]; then
      note "Checking that github.com can be reached"
      bash "$HOME/nvgui/tools/fix-dns.sh" 2>&1 | while IFS= read -r l; do note "$l"; done
    fi
    install_modules
    start_backend
    ;;
  *)
    echo "usage: bootstrap.sh run TOKEN VERSION REPO IDLE PROJECT | bootstrap.sh packages"
    exit 2
    ;;
esac
