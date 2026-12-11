#!/usr/bin/env bash
# Checks that github.com can be reached. If its name cannot be resolved (curl error 6), tries other DNS servers
# by writing Termux's resolv.conf, and keeps the first one that works.
RC="${PREFIX:-/usr}/etc/resolv.conf"
works() { curl -sS -I --connect-timeout 6 -m 12 -o /dev/null https://github.com 2>/dev/null; }

if works; then echo "ok: github.com is reachable"; exit 0; fi
[ -d "$(dirname "$RC")" ] && [ -w "$(dirname "$RC")" ] || { echo "cannot change DNS settings here"; exit 2; }
[ -f "$RC.nvgui-backup" ] || cp -f "$RC" "$RC.nvgui-backup" 2>/dev/null

cands=()
d1="$(getprop net.dns1 2>/dev/null)"; d2="$(getprop net.dns2 2>/dev/null)"
[ -n "$d1" ] && cands+=("$d1 $d2")
cands+=("1.1.1.1 1.0.0.1" "9.9.9.9 149.112.112.112" "8.8.8.8 8.8.4.4" "208.67.222.222 208.67.220.220")

for c in "${cands[@]}"; do
  : > "$RC"
  for ns in $c; do echo "nameserver $ns" >> "$RC"; done
  if works; then echo "fixed: now using DNS $c"; exit 0; fi
done
[ -f "$RC.nvgui-backup" ] && cp -f "$RC.nvgui-backup" "$RC"
echo "could not reach github.com: check the internet connection, VPN and Private DNS"
exit 1
