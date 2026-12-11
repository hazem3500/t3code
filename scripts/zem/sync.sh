#!/usr/bin/env bash
# Daily sync: rebase zem/frontend onto the newest upstream nightly tag.
#   - no new nightly tag: does nothing
#   - clean rebase: moves zem/base to the tag, force-pushes zem/frontend, builds on a remote box
#     and republishes the zem-latest release tarball
#   - zem/frontend already rebased onto the tag by hand (after a conflict): moves zem/base, builds, publishes
#   - conflicts: leaves both branches alone, lists the files and exits 3 so whoever runs it resolves
#     them (rebase by hand, push zem/frontend, run this again). ZEM_OPEN_CONFLICT_PR=1 also opens a draft PR.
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
  # zem/base moves before the build, so a failed build would otherwise never be retried.
  published=$(gh release view zem-latest -R "$FORK" --json name -q .name 2>/dev/null || true)
  if [ "${published#*(}" = "$newest)" ]; then
    log "already on $newest, nothing to do"
    exit 0
  fi
  log "on $newest but zem-latest says '${published:-none}', rebuilding and publishing"
  git checkout -q -B zem/frontend fork/zem/frontend
  RETRY_PUBLISH=1
fi
[ -z "${RETRY_PUBLISH:-}" ] && log "new nightly $newest (${tag_sha:0:8}), base was ${base_sha:0:8}"

build_and_publish() {
  cp scripts/zem/box.sh "$RUNNER_DIR/box.sh"
  rm -f "$RUNNER_DIR/out/zem-dist.tgz"
  (cd "$RUNNER_DIR" && eval "$BUILD_CMD")
  test -s "$RUNNER_DIR/out/zem-dist.tgz"
  notes="Built from zem/frontend $(git rev-parse --short HEAD) on top of $newest. Install with scripts/zem/update-frontend.sh."
  ZEM_FORK="$FORK" "$REPO_DIR/scripts/zem/publish.sh" "$RUNNER_DIR/out/zem-dist.tgz" "Oz Lab frontend ($newest)" "$notes"
  log "published zem-latest for $newest"
}
move_base() {
  # Move zem/base through the API: upstream commits never pass through a local push.
  gh api -X PATCH "repos/$FORK/git/refs/heads/zem/base" -f sha="$tag_sha" -F force=true >/dev/null
  git fetch -q fork zem/base
}

if [ -n "${RETRY_PUBLISH:-}" ]; then
  build_and_publish
  exit 0
fi
git checkout -q -B zem/frontend fork/zem/frontend
if git merge-base --is-ancestor "$tag_sha" fork/zem/frontend; then
  log "zem/frontend is already rebased onto $newest, moving zem/base and publishing"
  move_base
  build_and_publish
  exit 0
fi
if git rebase -q --onto "$tag_sha" "$base_sha" zem/frontend; then
  move_base
  git push -q --force-with-lease=zem/frontend:"$(git rev-parse fork/zem/frontend)" fork zem/frontend
  log "rebased onto $newest and pushed"
  build_and_publish
  exit 0
fi

conflicts=$(git diff --name-only --diff-filter=U | sed 's/^/- /')
git rebase --abort
log "CONFLICT rebasing onto $newest ($tag_sha), base ${base_sha:0:8}. Conflicting files:"
printf '%s\n' "$conflicts"
log "resolve: git rebase --onto $newest $base_sha zem/frontend, fix, push zem/frontend, run sync again"
if [ "${ZEM_OPEN_CONFLICT_PR:-0}" = 1 ]; then
  sync_branch="zem/sync/$newest"
  if gh pr list -R "$FORK" --head zem/frontend --base "$sync_branch" --state open --json number -q '.[0].number' | grep -q .; then
    log "conflict PR for $newest already open"
  else
    gh api -X POST "repos/$FORK/git/refs" -f ref="refs/heads/$sync_branch" -f sha="$tag_sha" >/dev/null 2>&1 ||
      gh api -X PATCH "repos/$FORK/git/refs/heads/$sync_branch" -f sha="$tag_sha" -F force=true >/dev/null
    body=$(cat <<BODY
## Summary
zem/frontend does not rebase cleanly onto $newest. zem-latest stays on the previous build until this is fixed.

Conflicting files:
$conflicts

## Testing
1. Run \`git rebase --onto $newest $base_sha zem/frontend\`, resolve the files above and finish the rebase. Expected: \`git status\` shows no conflicts.
2. Push zem/frontend to the fork and run \`./box.sh check\` on Boat. Expected: no \`error TS\` lines, 0 lint errors, format check passes.
3. Run \`scripts/zem/sync.sh\` again. Expected: it logs "already rebased onto $newest" and "published zem-latest for $newest".
BODY
)
    gh pr create -R "$FORK" --draft --head zem/frontend --base "$sync_branch" \
      --title "Sync conflicts with $newest" --body "$body"
    log "opened a draft conflict PR"
  fi
fi
exit 3
