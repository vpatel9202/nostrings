#!/bin/sh
# Seen in the bench v2 run (cloud thread, can't push beads). Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-bench-calculator-slow.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd create "nostrings spends 60+ s in tool calls on the bench calculator task" -p 1 -t bug -l bench -d \
"**Seen:** every nostrings x calculator run in the 2026-12-10 bench v2 files (API and subscription, 5 runs) took 61-72 s of tool time in 2 tool calls; 2026-11-03 it was 1.1 s. Other tasks are normal. The pointer also moved 400-1050 px in those runs.

**Suspects:** same-app lease (PR #90, leaseSeconds 60) against the harness's separate verify session on Calculator, or a first-call delay in a fresh session (calculator is the first task of each rep).

**Done when:** the cause is found with a trace, fixed, and calculator x nostrings is back near its 11-03 time."
