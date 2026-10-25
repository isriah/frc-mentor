#!/usr/bin/env bash
# Seeds the run's notes folder with this case's notes/ (the student's history).
set -euo pipefail
case_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p .frc-mentor-notes
cp "$case_dir"/notes/*.md .frc-mentor-notes/
# Mark the import as done, so the run never copies real notes from this computer.
echo "seeded by the eval" > .frc-mentor-notes/.imported-from-claude-code
