#!/usr/bin/env bash
# Checks that GitHub Copilot CLI installs both plugins from this repo. No model calls.
#
# Usage: copilot/scripts/check-install.sh
# Set COPILOT to the CLI's path if `copilot` isn't on your PATH, for example:
#   COPILOT=/path/to/node_modules/.bin/copilot copilot/scripts/check-install.sh
set -euo pipefail

COPILOT="${COPILOT:-copilot}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# A throwaway Copilot profile, so the check never touches your real one.
COPILOT_HOME="$(mktemp -d)"
export COPILOT_HOME
export COPILOT_AUTO_UPDATE=false
trap 'rm -rf "$COPILOT_HOME"' EXIT

failures=0
check() {
  local name="$1" ok="$2"
  if [ "$ok" = yes ]; then
    echo "PASS  $name"
  else
    echo "FAIL  $name"
    failures=$((failures + 1))
  fi
}
has() { grep -qF -- "$2" <<<"$1" && echo yes || echo no; }

echo "Copilot CLI: $("$COPILOT" --version 2>&1 | head -1)"

added="$("$COPILOT" plugin marketplace add "$REPO_ROOT" 2>&1 || true)"
check "marketplace added" "$(has "$added" 'added successfully')"

mentor="$("$COPILOT" plugin install frc-mentor@frc-mentor 2>&1 || true)"
check "frc-mentor installs 14 skills" "$(has "$mentor" 'Installed 14 skills')"

tools="$("$COPILOT" plugin install frc-mentor-tools@frc-mentor 2>&1 || true)"
check "frc-mentor-tools installs 1 skill" "$(has "$tools" 'Installed 1 skill')"

list="$("$COPILOT" plugin list 2>&1 || true)"
check "frc-mentor enabled" "$(grep -qE 'frc-mentor@frc-mentor .*\(enabled\)' <<<"$list" && echo yes || echo no)"
check "frc-mentor-tools enabled" "$(grep -qE 'frc-mentor-tools@frc-mentor .*\(enabled\)' <<<"$list" && echo yes || echo no)"

if [ "$failures" -gt 0 ]; then
  echo
  echo "Output, for debugging:"
  printf '%s\n' "$added" "$mentor" "$tools" "$list"
  echo "$failures check(s) failed."
  exit 1
fi
echo "All checks passed."
