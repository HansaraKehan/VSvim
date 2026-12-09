#!/usr/bin/env bash
# Removes the preview mode (the fake editor used when there is no bridge). Run from the repository root.
set -euo pipefail
rm -f web/demo.js web/preview.html tools/make-preview.js
for f in web/*.js web/index.html; do
  [ -f "$f" ] || continue
  sed -i '/PREVIEW-START/,/PREVIEW-END/d; / \/\/ PREVIEW$/d' "$f"
done
echo "Preview mode removed."
