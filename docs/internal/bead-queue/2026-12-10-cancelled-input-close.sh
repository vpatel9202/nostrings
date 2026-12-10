#!/bin/sh
# Closes the bead "Helper answers ok for a request stopped before it posted
# any input", created by 2026-12-10-scroll-burst.sh (run that one first).
# Written in a cloud session, which can't push beads. Run on the Mac only
# AFTER `nostrings setup --rebuild` and a `nostrings smoke --macos` run where
# "a scroll stopped before it sent anything answers cancelled, not ok" passes:
#   sh docs/internal/bead-queue/2026-12-10-cancelled-input-close.sh && bd dolt push
# then delete this file in the next commit.
set -e
id=$(bd list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const b=JSON.parse(s).find(x=>x.title==="Helper answers ok for a request stopped before it posted any input"&&x.status!=="closed");if(!b){console.error("bead not found: run 2026-12-10-scroll-burst.sh first");process.exit(1)}console.log(b.id)})')
bd close "$id" -r "Input requests stopped before sending any input now fail with cancelled (withInputRoute counts sent input). Verified by smoke --macos."
