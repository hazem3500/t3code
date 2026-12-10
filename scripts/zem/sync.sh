#!/usr/bin/env bash
# Daily sync: rebase zem/frontend onto the newest upstream nightly tag.
#   - no new nightly tag: does nothing
#   - clean rebase: moves zem/base to the tag, force-pushes zem/frontend, builds on a remote box
#     and republishes the zem-latest release tarball
#   - conflicts: leaves both branches alone and opens a draft PR that shows the conflicts
#
# Needs: a checkout of the fork with remotes `origin` (upstream) and `fork`, gh signed in with
# repo + workflow scopes, and ZEM_RUNNER_DIR pointing at a small folder the build command can use.
# ZEM_BUILD_CMD runs box.sh dist on a build box (never this machine); it must leave out/zem-dist.tgz in ZEM_RUNNER_DIR.
set -euo pipefail
# The rebase rewrites this file, so run from a copy.
if [ -z "${ZEM_SYNC_COPY:-}" ]; then
  copy=$(mktemp)
  cp "$0" "$copy"
  ZEM_SYNC_COPY=1 ZEM_REPO_DIR="${ZEM_REPO_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}" exec bash "$copy" "$@"
fi
REPO_DIR="${ZEM_REPO_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
RUNNER_DIR="${ZEM_RUNNER_DIR:?set ZEM_RUNNER_DIR}"
FORK="${ZEM_FORK:-hazem3500/t3code}"
BUILD_CMD="${ZEM_BUILD_CMD:?set ZEM_BUILD_CMD (a command that runs ./box.sh dist on a build box from ZEM_RUNNER_DIR)}"
cd "$REPO_DIR"

log() { printf '[zem-sync] %s\n' "$*"; }

newest=$(git ls-remote --tags --refs origin 'v*-nightly.*' | awk '{print $2}' | sed 's#refs/tags/##' | sort -V | tail -1)
[ -n "$newest" ] || { log "no nightly tags found upstream"; exit 0; }
git fetch -q --no-tags --depth 100 origin "refs/tags/$newest:refs/tags/$newest"
tag_sha=$(git rev-parse "$newest^{commit}")
git fetch -q fork zem/base zem/frontend
base_sha=$(git rev-parse fork/zem/base)
if [ "$tag_sha" = "$base_sha" ]; then
  log "already on $newest, nothing to do"
  exit 0
fi
log "new nightly $newest (${tag_sha:0:8}), base was ${base_sha:0:8}"

git checkout -q -B zem/frontend fork/zem/frontend
if git rebase -q --onto "$tag_sha" "$base_sha" zem/frontend; then
  # Move zem/base through the API: upstream commits never pass through a local push.
  gh api -X PATCH "repos/$FORK/git/refs/heads/zem/base" -f sha="$tag_sha" -F force=true >/dev/null
  git fetch -q fork zem/base
  git push -q --force-with-lease=zem/frontend:"$(git rev-parse fork/zem/frontend)" fork zem/frontend
  log "rebased onto $newest and pushed"

  cp scripts/zem/box.sh "$RUNNER_DIR/box.sh"
  rm -f "$RUNNER_DIR/out/zem-dist.tgz"
  (cd "$RUNNER_DIR" && eval "$BUILD_CMD")
  test -s "$RUNNER_DIR/out/zem-dist.tgz"
  notes="Built from zem/frontend $(git rev-parse --short HEAD) on top of $newest. Install with scripts/zem/update-frontend.sh."
  if gh release view zem-latest -R "$FORK" >/dev/null 2>&1; then
    gh release upload zem-latest "$RUNNER_DIR/out/zem-dist.tgz" -R "$FORK" --clobber
    gh release edit zem-latest -R "$FORK" --notes "$notes" --title "Oz Lab frontend ($newest)"
  else
    gh release create zem-latest "$RUNNER_DIR/out/zem-dist.tgz" -R "$FORK" --prerelease \
      --target zem/frontend --title "Oz Lab frontend ($newest)" --notes "$notes"
  fi
  log "published zem-latest for $newest"
  exit 0
fi

conflicts=$(git diff --name-only --diff-filter=U | sed 's/^/- /')
git rebase --abort
sync_branch="zem/sync/$newest"
if gh pr list -R "$FORK" --head zem/frontend --base "$sync_branch" --state open --json number -q '.[0].number' | grep -q .; then
  log "conflict PR for $newest already open"
  exit 0
fi
gh api -X POST "repos/$FORK/git/refs" -f ref="refs/heads/$sync_branch" -f sha="$tag_sha" >/dev/null 2>&1 ||
  gh api -X PATCH "repos/$FORK/git/refs/heads/$sync_branch" -f sha="$tag_sha" -F force=true >/dev/null
body=$(printf 'zem/frontend does not rebase cleanly onto %s.\n\nConflicting files:\n%s\n\nFix: rebase zem/frontend onto %s locally, push, then move zem/base to the tag. zem-latest stays on the previous build until then.\n' "$newest" "$conflicts" "$newest")
gh pr create -R "$FORK" --draft --head zem/frontend --base "$sync_branch" \
  --title "Sync conflicts with $newest" --body "$body"
log "conflicts with $newest, opened a draft PR"
