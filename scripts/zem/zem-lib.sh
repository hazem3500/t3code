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

# The local server's orchestration protocol version (T3 refuses a client whose protocol differs).
zem_server_protocol() {
  local v=${ZEM_SERVER_PROTOCOL:-$(curl -fsS -m 5 "http://127.0.0.1:${T3_PORT:-3773}/.well-known/t3/environment" 2>/dev/null |
    sed -n 's/.*"orchestrationProtocolVersion":\([0-9]*\).*/\1/p')}
  [ -n "$v" ] && printf '%s\n' "$v"
}

# A build's protocol: its recorded zem-protocol.txt ($2), else read from the contracts at its commit ($1).
zem_build_protocol() {
  local v=$2
  if [ -z "$v" ] && [ -n "$1" ]; then
    git -C "${REPO:-.}" cat-file -e "$1^{commit}" 2>/dev/null || git -C "${REPO:-.}" fetch -q fork "$1" 2>/dev/null
    v=$(git -C "${REPO:-.}" show "$1:packages/contracts/src/environment.ts" 2>/dev/null |
      sed -n 's/^export const ORCHESTRATION_PROTOCOL_VERSION = \([0-9]*\);.*/\1/p')
  fi
  [ -n "$v" ] && printf '%s\n' "$v"
}
