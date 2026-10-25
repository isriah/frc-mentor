# Plan: add agentic-csa as a documentation search tool

Status: planned, not started (2026-10-25).

## What it is

[agentic-csa](https://github.com/ramalamadingdong/agentic-csa) is a Python MCP server on PyPI: package `first-agentic-csa`, version 0.7.0, Python 3.11 or newer, started with `uvx first-agentic-csa`. It searches WPILib, REV, CTRE, Redux, and PhotonVision docs. Its instructions file names three tools (VS Code shows them with an `mcp_wpilib_` prefix):

| Tool | Does |
|:-|:-|
| `search_frc_docs(query, vendors, max_results, auto_detect, language, version)` | Searches the docs; returns results with confidence scores |
| `fetch_frc_doc_page(url)` | Gets a result's full page |
| `detect_project_context()` | Reads the project to detect language and vendor libraries |

All three only read, which fits the mentor.

## Steps

1. **Check the tools first.** Install it once in the dev container and list its tools in both apps (`claude mcp list`, `copilot mcp get`). Confirm the exact names, that `fetch_frc_doc_page` only fetches docs sites rather than any URL, and that `detect_project_context` only reads files.
2. **Start it from the plugin.** In `plugins/frc-mentor/.mcp.json`, add a second server, `frc-docs`, running `uvx first-agentic-csa@0.7.0`. Pin the version so a new release can't change the mentor's behavior unannounced.
3. **Copilot guard.** In `plugins/frc-mentor/copilot/edit-guard.mjs`, allow `frc-docs-` plus those three tool names (exact names, no wildcard). Add tests that the three pass and look-alike names are still denied.
4. **Mentor prompt** (`plugins/frc-mentor/agents/mentor.md`):
   - Add the three tools to `tools:` under their Claude names (`mcp__plugin_frc-mentor_frc-docs__…`) and as `frc-docs/*` for Copilot.
   - Set the source order: links already in the reference skills first, then `search_frc_docs`, then web search.
   - Treat low-confidence results (below 0.4) as "not found".
   - Cite the page and say what to look for in it.
   - If the tool isn't there, carry on as today.
5. **Don't copy its `copilot-instructions.md`.** It tells the assistant to write code with explanatory comments, which conflicts with the hard rule. `examples/robot-repo-copilot-instructions.md` stays the one to use.
6. **Settings examples.** Allow the three tools without a prompt in the robot-repo examples, as for the notes tools.
7. **Dev container.** Add `uv` (the image's Debian already ships Python 3.11), and have `.devcontainer/check.sh` confirm the server starts.
8. **Evals:**
   - New case `uses-docs-search`: an API question the reference skills don't cover, such as a SparkMax current-limit setting. Graders: the tool was called, the reply links a real docs page, and there's no long Java block.
   - Re-run the four hard-rule cases and `brainstorm-auto-align` in both apps. Search results contain example code, so check the mentor doesn't pass it on.
9. **Docs.** README (new dependency, troubleshooting), CHANGELOG, version 0.9.0, and a row in `copilot/PLAN.md`.

## Things to decide

- **Another dependency for students:** they'd need `uv` as well as Node. Without it, only doc search is lost, and the mentor falls back to web fetch.
- **Network and package source:** `uvx` downloads the package from PyPI on first run, and searches go out to the docs sites. Check it fits the team's network and your comfort with a third-party package. Pinning the version limits the risk.
- **Maintenance:** it's one person's project. If it breaks or is abandoned, removing it is a two-line change.

## Effort

About half a day to a day, most of it the checks in step 1 and the eval runs.
