#!/bin/sh
# Seen in CI on PR #102 (cloud thread, can't push beads). Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-cdp-devtools-flake.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd create "Flaky unit test: cdp real-Chromium page, DevToolsActivePort not found" -p 3 -t bug -l test,ci -d \
"**Seen:** unit (ubuntu-latest, node 20) on PR #102, run 48502014921: 'cdp: reads a real Chromium page started with a debugging port' (test/unit.test.mjs:3199) failed after 21 s with 'found the port from --remote-debugging-port=0 and DevToolsActivePort': headless Chromium never wrote DevToolsActivePort within the 100 x 200 ms poll. Passed on re-run; node 22 and macOS jobs passed; main green. The PR did not touch src/cdp.mjs.

**Find out:** whether Chromium on the GitHub ubuntu runner sometimes starts slower than 20 s (first-run profile setup) or exits early; log the child's exit code and stderr when the poll times out.

**Done when:** the test either waits on a signal that can't race or reports why Chromium didn't start, and ten CI runs pass."
