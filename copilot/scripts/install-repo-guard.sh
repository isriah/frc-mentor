#!/usr/bin/env bash
# Installs the FRC Mentor edit guard and always-on rule into a robot repo, as repository hooks.
# Repository hooks run whether or not the plugin is on, so a student who disables the plugin
# still can't have Copilot change project files. Turning the guard off then means changing
# committed files, which shows up in git status and in pull requests.
#
# Usage: copilot/scripts/install-repo-guard.sh <path to robot repo>
# Then review and commit the files it lists. Rerun after updating the plugin, to pick up guard fixes.
#
# What it writes in the robot repo:
#   .github/hooks/frc-mentor.json   hook config (VS Code reads .github/hooks/*.json)
#   .github/frc-mentor/             copies of the guard (Node and PowerShell) and the rule text
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PLUGIN="$REPO_ROOT/plugins/frc-mentor"

target="${1:-}"
if [ -z "$target" ] || [ ! -d "$target" ]; then
  echo "Usage: $0 <path to robot repo>" >&2
  exit 1
fi
target="$(cd "$target" && pwd)"
if ! git -C "$target" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "$target is not a git repository." >&2
  exit 1
fi

version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PLUGIN/.claude-plugin/plugin.json" | head -1)"
mkdir -p "$target/.github/hooks" "$target/.github/frc-mentor"

cp "$PLUGIN/copilot/edit-guard.mjs" "$PLUGIN/copilot/edit-guard.ps1" "$PLUGIN/copilot/hard-rule.json" \
  "$target/.github/frc-mentor/"

cat > "$target/.github/frc-mentor/README.md" <<EOF
# FRC Mentor guard (repository copy)

Installed from the FRC Mentor plugin, version $version, by \`copilot/scripts/install-repo-guard.sh\`.
Don't edit these files here: change them in the plugin, then rerun the script.

These run before every Copilot tool call in this repo, in every agent, even with the plugin turned off:

- \`edit-guard.mjs\` / \`edit-guard.ps1\`: block changes to project files and shell commands.
  Teaching files in \`ai-sandbox/\` are allowed. Windows uses the PowerShell copy, so it needs no Node.
- \`hard-rule.json\`: added to every chat message in VS Code, so every agent is told not to write
  code students could paste in.

The hook config is \`.github/hooks/frc-mentor.json\`. To turn the guard off for a mentor branch,
remove that file in the branch (it shows in the pull request).
EOF

# Hook commands run from the repo root (VS Code: the workspace folder), so relative paths work.
# The bash entry tries Node, then PowerShell 7, and blocks the call (exit 2) if neither gives a
# decision. Any other failure (exit 1, no output) would let VS Code run the tool anyway.
cat > "$target/.github/hooks/frc-mentor.json" <<'EOF'
{
  "version": 1,
  "hooks": {
    "preToolUse": [
      {
        "type": "command",
        "bash": "g=.github/frc-mentor; if command -v node >/dev/null 2>&1 && [ -f $g/edit-guard.mjs ]; then out=$(node $g/edit-guard.mjs) && [ -n \"$out\" ] && { printf '%s' \"$out\"; exit 0; }; elif command -v pwsh >/dev/null 2>&1 && [ -f $g/edit-guard.ps1 ]; then out=$(pwsh -NoProfile -NonInteractive -File $g/edit-guard.ps1) && [ -n \"$out\" ] && { printf '%s' \"$out\"; exit 0; }; fi; echo 'FRC Mentor could not run its edit guard (it needs Node.js or PowerShell, and the files in .github/frc-mentor/), so this tool call was blocked.' >&2; exit 2",
        "powershell": "try { $s = Get-Content -Raw -LiteralPath '.github/frc-mentor/edit-guard.ps1' -ErrorAction Stop; if (-not $s) { throw 'empty guard' }; Invoke-Expression $s } catch { [Console]::Error.WriteLine('FRC Mentor could not run its edit guard (it needs the files in .github/frc-mentor/), so this tool call was blocked.'); exit 2 }",
        "timeoutSec": 10
      }
    ],
    "userPromptSubmitted": [
      {
        "type": "command",
        "bash": "cat .github/frc-mentor/hard-rule.json",
        "powershell": "Get-Content -Raw -LiteralPath '.github/frc-mentor/hard-rule.json'",
        "timeoutSec": 10
      }
    ]
  }
}
EOF

echo "Installed the FRC Mentor guard (plugin version $version) in $target:"
git -C "$target" status --short -- .github/hooks/frc-mentor.json .github/frc-mentor
echo
echo "Review and commit these files. Rerun this script after updating the plugin."
