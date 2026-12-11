#!/bin/sh
# Closes the P1 bead "Android: app.open(intent) can launch another package's
# activity without approval", fixed in PR #99. Written in a cloud session,
# which can't push beads. Run on the Mac AFTER
# 2026-12-10-android-open-intent-gate.sh (it creates the bead; it lands with
# PR #98) and after the
# Android emulator CI passed "app.open refuses an intent for another app":
#   sh docs/internal/bead-queue/2026-12-10-android-open-intent-gate-close.sh && bd dolt push
# then delete both files in the next commit. No Mac or phone check needed.
set -e
id=$(bd list --title "app.open(intent) can launch another package" --json | node -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));if(a.length!==1){console.error(`expected 1 bead, found ${a.length}`);process.exit(1)}console.log(a[0].id)')
bd close "$id" -r "Fixed by PR #99 (https://github.com/vpatel9202/nostrings/pull/99): host refuses intents naming another app (bad_request), server backstop, unit + Android smoke check"
