#!/usr/bin/env bash
# Unpacks every nvgui*.zip found in the repository, applies it over the repo, commits and removes the zip.
# Files under .github/workflows/ are never touched (GitHub does not allow the built-in token to change them).
set -euo pipefail

out="${GITHUB_OUTPUT:-/dev/null}"
# Find every nvgui*.zip anywhere in the repo and order them by the version number in the file name.
mapfile -d '' zips < <(
  find . \( -path ./.git -o -path ./node_modules -o -path ./android/build \) -prune -o -type f -iname 'nvgui*.zip' -print0 |
  while IFS= read -r -d '' f; do
    v="$(printf '%s' "${f##*/}" | grep -oE '[0-9]+([.][0-9]+)*' | head -n1 || true)"
    printf '%s\t%s\0' "${v:-0}" "$f"
  done | sort -zV | cut -z -f2-
)

if [ "${#zips[@]}" -eq 0 ]; then
  echo "No nvgui*.zip found. Building the repository as it is."
  echo "did=false" >> "$out"
  exit 0
fi

names=""
for z in "${zips[@]}"; do
  echo "Unpacking $z"
  tmp="$(mktemp -d)"
  unzip -oq "$z" -d "$tmp"
  rm -rf "$tmp/__MACOSX"
  find "$tmp" -name .DS_Store -delete
  mapfile -t top < <(find "$tmp" -mindepth 1 -maxdepth 1)
  src="$tmp"
  if [ "${#top[@]}" -eq 1 ] && [ -d "${top[0]}" ]; then src="${top[0]}"; fi
  (cd "$src" && tar cf - --exclude='./.git' --exclude='./.github/workflows' .) | tar xf - -p
  if [ -f DELETE_FILES.txt ]; then
    while IFS= read -r p || [ -n "$p" ]; do
      p="${p%$'\r'}"
      case "$p" in
        ''|/*|*..*|.git|.git/*|.github/workflows*) continue ;;
      esac
      echo "Removing $p"
      rm -rf -- "./$p"
    done < DELETE_FILES.txt
    rm -f DELETE_FILES.txt
  fi
  rm -f -- "$z"
  names="$names $(basename "$z")"
  rm -rf "$tmp"
done

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
if git diff --cached --quiet; then
  echo "Nothing changed."
else
  git commit -q -m "Unpack$names"
  if [ "${GITHUB_REF_TYPE:-branch}" = "branch" ] && [ -n "${GITHUB_REF_NAME:-}" ]; then
    git push origin "HEAD:${GITHUB_REF_NAME}"
  fi
fi
echo "did=true" >> "$out"
