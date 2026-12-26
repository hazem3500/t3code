#!/usr/bin/env bash
# Publish a built Oz Lab frontend to the zem-latest release: zem-dist.tgz AND the standalone
# zem-commit.txt asset (the Mac auto-updater compares that one, not the copy inside the tarball), plus a standalone
# zem-built-on.txt: the T3 nightly tag the build is for (installers install only on a server running that version).
# Then read both assets back from GitHub and fail unless each carries the tarball's commit.
# Usage: publish.sh <zem-dist.tgz> <title> <notes>
set -euo pipefail
TGZ=$1 TITLE=$2 NOTES=$3
FORK=${ZEM_FORK:-hazem3500/t3code}
TAG=${ZEM_TAG:-zem-latest}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
tar -xzf "$TGZ" -C "$work" ./zem-commit.txt ./zem-built-on.txt 2>/dev/null || tar -xzf "$TGZ" -C "$work" zem-commit.txt zem-built-on.txt
want=$(tr -d '[:space:]' <"$work/zem-commit.txt")
[[ $want =~ ^[0-9a-f]{40}$ ]] || { echo "[zem-publish] tarball has no valid zem-commit.txt" >&2; exit 1; }
on=$(tr -d '[:space:]' <"$work/zem-built-on.txt")
[[ $on =~ ^v[0-9] ]] || { echo "[zem-publish] tarball has no valid zem-built-on.txt" >&2; exit 1; }
printf '%s\n' "$want" >"$work/out-zem-commit.txt"
mv "$work/out-zem-commit.txt" "$work/zem-commit.txt"
# Release assets are named after the file, so always upload the tarball as zem-dist.tgz.
# A symlink, not a copy: /tmp is a small tmpfs on oz-box.
ln -s "$(realpath "$TGZ")" "$work/zem-dist.tgz"
TGZ="$work/zem-dist.tgz"
if gh release view "$TAG" -R "$FORK" >/dev/null 2>&1; then
  gh release upload "$TAG" "$TGZ" "$work/zem-commit.txt" "$work/zem-built-on.txt" -R "$FORK" --clobber
  gh release edit "$TAG" -R "$FORK" --notes "$NOTES" --title "$TITLE" >/dev/null
else
  gh release create "$TAG" "$TGZ" "$work/zem-commit.txt" "$work/zem-built-on.txt" -R "$FORK" --prerelease \
    --target zem/frontend --title "$TITLE" --notes "$NOTES" >/dev/null
fi
got=$(gh release download "$TAG" -R "$FORK" -p zem-commit.txt -O - | tr -d '[:space:]')
[ "$got" = "$want" ] || { echo "[zem-publish] standalone zem-commit.txt reads ${got:-nothing}, expected $want" >&2; exit 1; }
got_on=$(gh release download "$TAG" -R "$FORK" -p zem-built-on.txt -O - | tr -d '[:space:]')
[ "$got_on" = "$on" ] || { echo "[zem-publish] standalone zem-built-on.txt reads ${got_on:-nothing}, expected $on" >&2; exit 1; }
inner=$(gh release download "$TAG" -R "$FORK" -p zem-dist.tgz -O - | tar -xzO --wildcards '*zem-commit.txt')
inner=$(printf '%s' "$inner" | tr -d '[:space:]')
[ "$inner" = "$want" ] || { echo "[zem-publish] zem-dist.tgz on $TAG reads ${inner:-nothing}, expected $want" >&2; exit 1; }
echo "[zem-publish] $TAG published, zem-dist.tgz and standalone zem-commit.txt = ${want:0:8}, built on $on"
