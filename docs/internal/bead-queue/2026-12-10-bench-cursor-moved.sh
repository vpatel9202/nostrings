#!/bin/sh
# Seen in the bench v2 run (cloud thread, can't push beads). Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-bench-cursor-moved.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd create "Bench: cursor moved during 20 of 36 nostrings runs" -p 2 -t bug -l bench -d \
"**Seen:** bench/results/raw/2026-12-10-claude-sonnet-5-5-medium-subscription-v2-final.jsonl. The harness watch (bench/lib/watch.mjs) recorded cursorMoved on 20/36 nostrings runs, 174-1686 px, with focusSteals 0: calculator 3/3, canvas 3/3, bulk-entry 3/3, large-table 3/3, remote-desktop 3/3, finder-rename 2/3, form 2/3, textedit-edit 1/3; never textedit-setting, form-repeat, signup-recovery, coexistence. Runs at 06:28-06:47 UTC had nobody at the Mac. README says input goes to apps in the background so the mouse stays untouched.

**Checked 2026-12-10 (actions.log, 01:12-06:54 UTC):** every pointer action from the agent client nostrings-bench was route background (15 clicks, 4 scrolls); no foreground click/scroll/drag/hover. The oracle sent 20 keys, all background. So nostrings pointer input did not move the cursor; suspect the harness (watch baseline taken before another setup's or the task setup's pointer events land) or another process.

**Find out:** whether nostrings moves the pointer (a CGEvent click path that warps it, pixel clicks on canvas/remote-desktop, scroll) or the harness does (task setup, a previous setup's events landing after the first watch sample). Rerun one task with only the nostrings setup and the watch on, and log CGEvent sources.

**Done when:** the cause is fixed or shown to be the harness, and the README/bench numbers say which."
