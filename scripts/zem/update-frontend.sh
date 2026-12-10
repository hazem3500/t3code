#!/usr/bin/env bash
# Download the latest Oz Lab frontend build into ~/oz-space/ops/oz-lab/dist (the folder you point
# T3 Code at). Set ZEM_HOME to use another folder. The previous build is kept in dist.prev next to
# it, so rolling back is one `mv`.
set -euo pipefail
FORK="${ZEM_FORK:-hazem3500/t3code}"
ROOT="${ZEM_HOME:-$HOME/oz-space/ops/oz-lab}"
URL="https://github.com/$FORK/releases/download/zem-latest/zem-dist.tgz"
mkdir -p "$ROOT"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
echo "Downloading $URL"
curl -fL --progress-bar "$URL" -o "$tmp/zem-dist.tgz"
mkdir "$tmp/dist"
tar xzf "$tmp/zem-dist.tgz" -C "$tmp/dist"
test -f "$tmp/dist/index.html" || { echo "Download has no index.html, keeping the current build." >&2; exit 1; }
rm -rf "$ROOT/dist.prev"
[ -d "$ROOT/dist" ] && mv "$ROOT/dist" "$ROOT/dist.prev"
mv "$tmp/dist" "$ROOT/dist"
echo "Installed to $ROOT/dist (commit $(cat "$ROOT/dist/zem-commit.txt" 2>/dev/null || echo unknown))."
if command -v gh >/dev/null; then
  gh release view zem-latest -R "$FORK" --json name -q .name 2>/dev/null || true
fi
app_plist="/Applications/T3 Code.app/Contents/Info.plist"
if [ -f "$app_plist" ]; then
  echo "Installed app: $(defaults read "$app_plist" CFBundleShortVersionString 2>/dev/null || echo unknown)"
fi
echo "Reload T3 Code (View > Reload) to pick it up. Something off? View > Restore Bundled Frontend."
