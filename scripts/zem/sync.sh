#!/usr/bin/env bash
# Sync the fork to the T3 version the local server RUNS (not the newest upstream nightly): server updates are
# timed by hand, and a frontend only fits the server it was built on.
#   - target tag = ZEM_TARGET_TAG, else the running server's nightly (zem-lib.sh)
#   - zem/base already on the target: rebuild and republish only when the published zem-commit.txt is not
#     zem/frontend's head, or the published build was made for another tag (so a merge into zem/frontend ships)
#   - target newer than zem/base (the server moved forward): rebase zem/frontend onto it, move zem/base,
#     force-push zem/frontend, build on a remote box, republish zem-latest
#   - zem/frontend already rebased onto the tag by hand (after a conflict): moves zem/base, builds, publishes
#   - target older than zem/base (the server is behind the frontend): no rebase, builds and publishes on zem/base
#   - conflicts: leaves both branches alone, lists the files and exits 3 so whoever runs it resolves
#     them (rebase by hand, push zem/frontend, run this again). ZEM_OPEN_CONFLICT_PR=1 also opens a draft PR.
#
# Needs: a checkout of the fork with remotes `origin` (upstream) and `fork`, gh signed in with
# repo + workflow scopes, and ZEM_RUNNER_DIR pointing at a small folder the build command can use.
# ZEM_BUILD_CMD runs box.sh dist on a build box (never this machine); it must leave out/zem-dist.tgz in ZEM_RUNNER_DIR
# and pass ZEM_BUILT_ON (the target tag, exported here) on to box.sh.
set -euo pipefail
# The rebase rewrites this file, so run from a copy.
if [ -z "${ZEM_SYNC_COPY:-}" ]; then
  copy=$(mktemp)
  cp "$0" "$copy"
  ZEM_SYNC_COPY=1 ZEM_SYNC_TMP="$copy" ZEM_REPO_DIR="${ZEM_REPO_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}" exec bash "$copy" "$@"
fi
[ "${ZEM_SYNC_TMP:-}" = "$0" ] && rm -f "$0"
REPO_DIR="${ZEM_REPO_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
RUNNER_DIR="${ZEM_RUNNER_DIR:?set ZEM_RUNNER_DIR}"
FORK="${ZEM_FORK:-hazem3500/t3code}"
BUILD_CMD="${ZEM_BUILD_CMD:?set ZEM_BUILD_CMD (a command that runs ./box.sh dist on a build box from ZEM_RUNNER_DIR)}"
cd "$REPO_DIR"
. "$REPO_DIR/scripts/zem/zem-lib.sh"

log() { printf '[zem-sync] %s\n' "$*"; }

target=${ZEM_TARGET_TAG:-$(zem_server_tag || true)}
[ -n "$target" ] || { log "cannot tell which T3 version the server runs (no 't3 serve' process)"; exit 4; }
git ls-remote --exit-code --tags --refs origin "refs/tags/$target" >/dev/null ||
  { log "the server runs $target, but upstream has no such tag"; exit 4; }
export ZEM_BUILT_ON=$target
git fetch -q --no-tags --depth 100 origin "refs/tags/$target:refs/tags/$target"
tag_sha=$(git rev-parse "$target^{commit}")
git fetch -q fork zem/base zem/frontend
base_sha=$(git rev-parse fork/zem/base)
# Nightly tags are not always ancestors of each other, so compare versions, not history.
base_tag=$(git ls-remote --tags --refs origin 'v*-nightly.*' | awk -v s="$base_sha" '$1 == s { sub("refs/tags/", "", $2); print $2 }' | head -1)
if [ "$tag_sha" != "$base_sha" ] && { { [ -n "$base_tag" ] && [ "$(printf '%s\n%s\n' "$base_tag" "$target" | sort -V | tail -1)" = "$base_tag" ]; } ||
  git merge-base --is-ancestor "$tag_sha" "$base_sha"; }; then
  # The server is behind zem/base. Never rebase backwards, but still ship every merge: a build on a newer base
  # runs against an older server as long as the orchestration protocol matches (the installer checks that).
  log "the server runs $target, older than zem/base ${base_tag:-${base_sha:0:8}}: building on zem/base"
  target=${base_tag:?zem/base is not on a nightly tag}
  export ZEM_BUILT_ON=$target
  tag_sha=$base_sha
fi
if [ "$tag_sha" = "$base_sha" ]; then
  # zem/base moves before the build, so a failed build is retried here, and so is a merge into zem/frontend.
  head_sha=$(git rev-parse fork/zem/frontend)
  published=$(zem_asset zem-commit.txt)
  published_on=$(zem_published_built_on)
  if [ "$published" = "$head_sha" ] && [ "$published_on" = "$target" ]; then
    log "zem-latest is already zem/frontend ${head_sha:0:8} on $target, nothing to do"
    exit 0
  fi
  log "zem-latest is ${published:0:8} on ${published_on:-none}, zem/frontend is ${head_sha:0:8} on $target: rebuilding and publishing"
  git checkout -q -B zem/frontend fork/zem/frontend
  RETRY_PUBLISH=1
fi
[ -z "${RETRY_PUBLISH:-}" ] && log "server moved to $target (${tag_sha:0:8}), base was ${base_sha:0:8}"

build_and_publish() {
  cp scripts/zem/box.sh "$RUNNER_DIR/box.sh"
  rm -f "$RUNNER_DIR/out/zem-dist.tgz"
  (cd "$RUNNER_DIR" && eval "$BUILD_CMD")
  test -s "$RUNNER_DIR/out/zem-dist.tgz"
  notes="Built from zem/frontend $(git rev-parse --short HEAD) on top of $target. Install with scripts/zem/update-frontend.sh."
  ZEM_FORK="$FORK" "$REPO_DIR/scripts/zem/publish.sh" "$RUNNER_DIR/out/zem-dist.tgz" "Oz Lab frontend ($target)" "$notes"
  log "published zem-latest for $target"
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
  log "zem/frontend is already rebased onto $target, moving zem/base and publishing"
  move_base
  build_and_publish
  exit 0
fi
if git rebase -q --onto "$tag_sha" "$base_sha" zem/frontend; then
  move_base
  git push -q --force-with-lease=zem/frontend:"$(git rev-parse fork/zem/frontend)" fork zem/frontend
  log "rebased onto $target and pushed"
  build_and_publish
  exit 0
fi

conflicts=$(git diff --name-only --diff-filter=U | sed 's/^/- /')
git rebase --abort
log "CONFLICT rebasing onto $target ($tag_sha), base ${base_sha:0:8}. Conflicting files:"
printf '%s\n' "$conflicts"
log "resolve: git rebase --onto $target $base_sha zem/frontend, fix, push zem/frontend, run sync again"
if [ "${ZEM_OPEN_CONFLICT_PR:-0}" = 1 ]; then
  sync_branch="zem/sync/$target"
  if gh pr list -R "$FORK" --head zem/frontend --base "$sync_branch" --state open --json number -q '.[0].number' | grep -q .; then
    log "conflict PR for $target already open"
  else
    gh api -X POST "repos/$FORK/git/refs" -f ref="refs/heads/$sync_branch" -f sha="$tag_sha" >/dev/null 2>&1 ||
      gh api -X PATCH "repos/$FORK/git/refs/heads/$sync_branch" -f sha="$tag_sha" -F force=true >/dev/null
    body=$(cat <<BODY
## Summary
zem/frontend does not rebase cleanly onto $target. zem-latest stays on the previous build until this is fixed.

Conflicting files:
$conflicts

## Testing
1. Run \`git rebase --onto $target $base_sha zem/frontend\`, resolve the files above and finish the rebase. Expected: \`git status\` shows no conflicts.
2. Push zem/frontend to the fork and run \`./box.sh check\` on Boat. Expected: no \`error TS\` lines, 0 lint errors, format check passes.
3. Run \`scripts/zem/sync.sh\` again. Expected: it logs "already rebased onto $target" and "published zem-latest for $target".
BODY
)
    gh pr create -R "$FORK" --draft --head zem/frontend --base "$sync_branch" \
      --title "Sync conflicts with $target" --body "$body"
    log "opened a draft conflict PR"
  fi
fi
exit 3
