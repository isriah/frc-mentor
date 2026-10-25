#!/usr/bin/env bash
# Runs once when the container is created.
set -euo pipefail

# Named volumes start out owned by root.
sudo chown -R node:node /home/node/.claude /home/node/.copilot /home/node/.config/gh

echo "Installed:"
echo "  node     $(node --version)"
echo "  claude   $(claude --version 2>&1 | head -1)"
echo "  copilot  $(copilot --version 2>&1 | head -1)"
echo "  gh       $(gh --version 2>&1 | head -1)"
echo "  jq       $(jq --version)"
echo
echo "Next: sign in once with 'claude', 'copilot' (then /login), and 'gh auth login'."
echo "Then run the free checks: bash .devcontainer/check.sh"
