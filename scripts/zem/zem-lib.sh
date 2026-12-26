# Shared by sync.sh and daily-sync.sh (sourced).

# The T3 version the local server is running (from its process, not from the shim), e.g. v0.1.17-nightly.20261214.6214.
# ZEM_SERVER_VERSION overrides it for tests. Prints nothing when no server runs.
zem_server_tag() {
  local v=${ZEM_SERVER_VERSION:-$(ps -eo args | sed -n 's#^.*/\.t3/runtime/versions/\([^/]*\)/t3 serve.*#\1#p' | head -1)}
  [ -n "$v" ] && printf 'v%s\n' "${v#v}"
}

# One asset of the published zem-latest release, whitespace stripped; empty when missing.
zem_asset() {
  gh release download zem-latest -R "${ZEM_FORK:-hazem3500/t3code}" -p "$1" -O - 2>/dev/null | tr -d '[:space:]'
}

# The nightly tag the published build was made for: its zem-built-on.txt, else the tag in the release title.
zem_published_built_on() {
  local on name
  on=$(zem_asset zem-built-on.txt)
  if [ -z "$on" ]; then
    name=$(gh release view zem-latest -R "${ZEM_FORK:-hazem3500/t3code}" --json name -q .name 2>/dev/null || true)
    on=$(printf '%s' "$name" | grep -oE 'v[0-9][^)]*' | head -1)
  fi
  printf '%s\n' "$on"
}
