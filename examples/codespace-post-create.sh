#!/usr/bin/env bash
# For a robot or template repo's dev container: installs the FRC Mentor edit guard as repository
# hooks every time the Codespace is created. Use it as the repo's postCreateCommand, e.g.
#   "postCreateCommand": "bash .devcontainer/frc-mentor-post-create.sh"
#
# Why: in a Codespace, VS Code can load the mentor agent from `chat.pluginLocations` without
# running the plugin's hooks.json, so the agent is selected but nothing blocks edits. Repository
# hooks (.github/hooks/) are read from the workspace, so they work either way.
# Still commit the files this writes, so the guard also covers clones that skip this script.
set -euo pipefail

PLUGIN_REPO="${FRC_MENTOR_REPO:-https://github.com/robolancers/frc-mentor}"
PLUGIN_DIR="${FRC_MENTOR_DIR:-$HOME/frc-mentor}"
WORKSPACE="${1:-$(pwd)}"

if [ -d "$PLUGIN_DIR/.git" ]; then
  git -C "$PLUGIN_DIR" pull --ff-only --quiet || echo "Could not update $PLUGIN_DIR; using the copy already there." >&2
else
  git clone --quiet "$PLUGIN_REPO" "$PLUGIN_DIR"
fi

bash "$PLUGIN_DIR/copilot/scripts/install-repo-guard.sh" "$WORKSPACE"
