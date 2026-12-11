#!/usr/bin/env bash
# Packs the backend into the app's assets. Run it before zipping a release, so the APK carries a backend that matches it.
set -euo pipefail
cd "$(dirname "$0")/.."
tar czf tools/app-assets/backend.tar.gz --exclude=node_modules --exclude=tools/app-assets --exclude='*.tar.gz' bridge web nvim tools README.md
ls -l tools/app-assets/backend.tar.gz
