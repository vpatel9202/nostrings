#!/bin/sh
# Closes the bead created by 2026-12-10-android-api34-drag-flake.sh (run that
# one first). Written in a cloud session, which can't push beads. Run on the
# Mac once the PR that added this file is merged:
#   sh docs/internal/bead-queue/2026-12-10-android-api34-drag-flake-close.sh && bd dolt push
# then delete both files in the next commit.
set -e
id=$(bd list -l android --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s).find(x=>x.title==="Android API 34 smoke: drag fails and the fixture leaves the hidden screen"&&x.status!=="closed");if(!b){console.error("bead not found: run 2026-12-10-android-api34-drag-flake.sh first");process.exit(1)}console.log(b.id)})')
bd close "$id" -r "Not reproduced: API 34 smoke passed 13 runs in a row over two cold boots in CI (runs 48458405296, 48462473892) (done-when clause 2). The original log could not name the cause (smoke kept only the error code). Smoke now keeps the error message and saves activity/window/display state at the first failure; the workflow prints the broker log and the event log, and takes apis/repeat inputs for flake hunts. A recurrence files a new bead from that log. See PR for the run links."
