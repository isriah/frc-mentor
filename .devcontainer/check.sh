#!/usr/bin/env bash
# The free checks (layers 1 and 2 in copilot/PLAN.md): no model calls.
# Live checks cost requests, so run them yourself:
#   copilot/scripts/guard-live.sh                       (~6 Copilot requests)
#   node copilot/evals/run.mjs --case <name> --runs 1   (Copilot evals)
#   cd plugins/frc-mentor && claude plugin eval . ...   (Claude evals; flags in the README)
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

failures=0
step() {
  echo
  echo "== $1"
  shift
  if "$@"; then echo "PASS"; else echo "FAIL"; failures=$((failures + 1)); fi
}

step "Unit tests: guard, MCP server, eval runner" \
  node --test "plugins/frc-mentor/tests/copilot/*.test.mjs" "copilot/evals/*.test.mjs"
step "Eval graders can fail (self-check)" node copilot/evals/run.mjs --self-check
step "claude plugin validate (frc-mentor)" claude plugin validate plugins/frc-mentor
step "claude plugin validate (frc-mentor-tools)" claude plugin validate plugins/frc-mentor-tools
step "claude plugin test" claude plugin test plugins/frc-mentor
step "Copilot installs both plugins" bash copilot/scripts/check-install.sh

echo
if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed."
  exit 1
fi
echo "All free checks passed."
