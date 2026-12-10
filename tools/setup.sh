#!/bin/sh
# Installs what the Nvim GUI backend needs, in Termux or in a Debian/Ubuntu system (for example the Android
# Linux environment), and prepares the bridge. Safe to run again.
#   sh tools/setup.sh            install everything
#   sh tools/setup.sh --start    install, then start the bridge
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="$HOME/.nvgui/bin:$PATH"
export DEBIAN_FRONTEND=noninteractive

say() { printf '\n== %s\n' "$*"; }
is_termux() { case "${PREFIX:-}" in *com.termux*) return 0 ;; esac; return 1; }
as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"
  elif command -v sudo >/dev/null 2>&1; then sudo -n "$@"
  else "$@"; fi
}

# Neovim 0.10 or newer is required (the editor integration uses its newer Lua APIs).
nvim_ok() {
  command -v nvim >/dev/null 2>&1 || return 1
  v="$(nvim --version 2>/dev/null | head -n 1 | sed 's/[^0-9.]//g')"
  major="${v%%.*}"
  rest="${v#*.}"
  minor="${rest%%.*}"
  [ "${major:-0}" -gt 0 ] 2>/dev/null || [ "${minor:-0}" -ge 10 ] 2>/dev/null
}

# When sourced by a test, stop after the function definitions.
if [ "${NVGUI_SETUP_LIB:-}" = 1 ]; then return 0 2>/dev/null || exit 0; fi

if is_termux; then
  say "Checking and installing Termux packages"
  # Installs only what is missing, repairs packages that do not run and shows the output as it happens.
  bash "$HERE/tools/app-assets/termux/bootstrap.sh" packages || { echo "Package setup failed. See ~/nvgui-setup.log"; exit 1; }
elif command -v apt-get >/dev/null 2>&1; then
  say "Installing packages with apt"
  as_root apt-get update
  as_root apt-get install -y curl git python3 nodejs npm tar ca-certificates xz-utils
  command -v nvim >/dev/null 2>&1 || as_root apt-get install -y neovim
else
  echo "This system is not recognised. Install nodejs, npm, neovim (0.10 or newer), git and python3 yourself."
fi

if ! nvim_ok; then
  if is_termux; then
    echo "Neovim is older than 0.10. Run: apt update && apt full-upgrade -y"
  else
    say "Downloading a current Neovim (the system one is missing or too old)"
    case "$(uname -m)" in
      aarch64|arm64) names="nvim-linux-arm64" ;;
      x86_64|amd64) names="nvim-linux-x86_64 nvim-linux64" ;;
      *) names="" ;;
    esac
    mkdir -p "$HOME/.nvgui/bin" "$HOME/.nvgui/nvim-dist"
    for n in $names; do
      if curl -fsSL "https://github.com/neovim/neovim/releases/latest/download/$n.tar.gz" | tar xz -C "$HOME/.nvgui/nvim-dist" --strip-components=1; then
        ln -sf "$HOME/.nvgui/nvim-dist/bin/nvim" "$HOME/.nvgui/bin/nvim"
        break
      fi
    done
  fi
fi

say "Installing the editor backend packages"
(cd "$HERE/bridge" && npm install --omit=dev)

say "Ready"
node -v 2>/dev/null || echo "node is missing"
nvim --version 2>/dev/null | head -n 1 || echo "nvim is missing"
nvim_ok && echo "Neovim version is fine." || echo "Neovim 0.10 or newer is still missing."

if [ "${1:-}" = "--start" ]; then
  cd "$HERE/bridge" && exec node server.js
fi
