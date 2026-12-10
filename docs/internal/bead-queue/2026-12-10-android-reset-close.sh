#!/bin/sh
# Closes the bead created by 2026-12-10-android-reset-lease.sh (run that one
# first), fixed in PR #98. Written in a cloud session, which can't push
# beads. Run on the Mac once PR #98 is merged and Android CI passed the reset
# check:
#   sh docs/internal/bead-queue/2026-12-10-android-reset-close.sh && bd dolt push
# then delete both files in the next commit.
set -e
id=$(bd list -l android --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s).find(x=>x.title==="Android: getApp after js_reset can fail open_in_other_session"&&x.status!=="closed");if(!b){console.error("bead not found: run 2026-12-10-android-reset-lease.sh first");process.exit(1)}console.log(b.id)})')
bd close "$id" -r "PR #98: AndroidBackend.close() waits for the server's _closeSession reply; the next session waits for the old one's backends (capped). Android CI reset check green."
