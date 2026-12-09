# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files
- Beads is public (`refs/dolt/data` on GitHub, plus the committed
  `.beads/issues.jsonl`). Never write workplace or employer names, personal
  devices or serials, home paths, emails, or accounts into issues or memories.
  Dolt keeps history, so a leak can't be edited away.

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->


## Build & Test

```bash
npm install
npm test                                  # unit tests, no GUI, any OS
node bin/nostrings.mjs setup --rebuild    # rebuild the macOS helper after Swift changes
node bin/nostrings.mjs smoke              # Calculator, real GUI (macOS)
node bin/nostrings.mjs smoke --macos      # 60 checks on Nostrings Fixture
npm run build:android                     # Android server and test apps (SDK + JDK)
node bin/nostrings.mjs smoke --android --serial emulator-5554
```

Smoke tests drive real apps: read docs/testing.md first. On the maintainer's
Mac, test Android on the API 36 emulator only and always pass `--serial`; a
real phone may also be connected.

## Architecture Overview

nostrings is a persistent JavaScript session for driving GUIs. `src/mcp.mjs`
(MCP stdio) and `src/daemon.mjs` (CLI) host `src/session.mjs` and
`src/broker.mjs` (backends, approvals, action log). Cells run in
`src/runner.mjs`, a no-privilege process started by `src/isolation.mjs`
(node --permission, Seatbelt on macOS), which evaluates them in a `vm`
context with the `ui` API from `src/api.mjs` and sends every backend request
to the broker over stdio. Backends speak the protocol in
docs/backend-protocol.md: `src/backends/macos.mjs` talks to the Swift helper
(`native/macos/NostringsHelper.swift`) over a Unix socket, and
`src/backends/android.mjs` talks to a Java server (`native/android/`) over
ADB. `src/axformat.mjs` formats and diffs trees; `src/approval.mjs` decides
which apps need a dialog. More in docs/design.md.

## Conventions & Patterns

- Plain ESM JavaScript, Node 20.10+, one dependency (acorn). No build step.
- No claim in docs without a run behind it: say what was tested, on what.
- Changing the Swift helper changes its source hash; the next session asks
  for `setup` (a rebuild), which may show a keychain prompt.
- Never fire two macOS privacy prompts at once; macOS drops the second.
- Releases: `npm run version:bump X.Y.Z`, commit "Release X.Y.Z: ...", tag
  `vX.Y.Z`, push; CI publishes npm (trusted publishing), the MCP Registry and
  the GitHub release. The plugins install from main and pin
  `nostrings@X.Y.Z`, so until npm serves the new version (a few minutes)
  plugin installs fail: push the tag with the bump commit, not later.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
- Only graphify-out/graph.json is committed; the .beads/hooks pre-commit hook refreshes it (AST only; `GRAPHIFY_SKIP_HOOK=1` skips). Once per clone, run `git config merge.graphify.driver 'graphify merge-driver %O %A %B'` so graph.json merges instead of conflicting.
