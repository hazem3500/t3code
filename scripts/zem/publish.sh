#!/usr/bin/env bash
# Publish a built Oz Lab frontend to the zem-latest release: zem-dist.tgz AND the standalone
# zem-commit.txt asset (the Mac auto-updater compares that one, not the copy inside the tarball).
# Then read the standalone asset back from GitHub and fail unless it matches the tarball.
# Usage: publish.sh <zem-dist.tgz> <title> <notes>
set -euo pipefail
TGZ=$1 TITLE=$2 NOTES=$3
FORK=${ZEM_FORK:-hazem3500/t3code}
TAG=${ZEM_TAG:-zem-latest}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
tar -xzf "$TGZ" -C "$work" ./zem-commit.txt 2>/dev/null || tar -xzf "$TGZ" -C "$work" zem-commit.txt
want=$(tr -d '[:space:]' <"$work/zem-commit.txt")
[[ $want =~ ^[0-9a-f]{40}$ ]] || { echo "[zem-publish] tarball has no valid zem-commit.txt" >&2; exit 1; }
printf '%s\n' "$want" >"$work/out-zem-commit.txt"
mv "$work/out-zem-commit.txt" "$work/zem-commit.txt"
if gh release view "$TAG" -R "$FORK" >/dev/null 2>&1; then
  gh release upload "$TAG" "$TGZ" "$work/zem-commit.txt" -R "$FORK" --clobber
  gh release edit "$TAG" -R "$FORK" --notes "$NOTES" --title "$TITLE" >/dev/null
else
  gh release create "$TAG" "$TGZ" "$work/zem-commit.txt" -R "$FORK" --prerelease \
    --target zem/frontend --title "$TITLE" --notes "$NOTES" >/dev/null
fi
got=$(gh release download "$TAG" -R "$FORK" -p zem-commit.txt -O - | tr -d '[:space:]')
[ "$got" = "$want" ] || { echo "[zem-publish] standalone zem-commit.txt reads ${got:-nothing}, expected $want" >&2; exit 1; }
echo "[zem-publish] $TAG published, standalone zem-commit.txt = ${want:0:8}"
