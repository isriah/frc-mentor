# Everything needed to test the FRC Mentor plugin in Claude Code and GitHub Copilot CLI.
# The versions default to the ones the plugin was last tested with; change them with build args.
FROM mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm

ARG CLAUDE_CODE_VERSION=2.1.310
ARG COPILOT_VERSION=1.0.103

# jq: guard-live.sh reads Copilot's JSON output with it.
# bubblewrap, socat: Claude Code's sandbox on Linux (used by `claude plugin eval`).
RUN apt-get update \
    && apt-get install -y --no-install-recommends jq bubblewrap socat \
    && rm -rf /var/lib/apt/lists/*

RUN npm install -g \
        "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
        "@github/copilot@${COPILOT_VERSION}" \
    && npm cache clean --force
