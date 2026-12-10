#!/bin/sh
# Closes bead ns-2sk (scroll burst check: no scroll events), fixed in the
# smoke by waiting for the first scroll event before stopping the burst.
# Written in a cloud session, which can't push beads. Run on the Mac only
# AFTER a `nostrings smoke --macos` run where "a burst of 40 scrolls, then
# stop" passes:
#   sh docs/internal/bead-queue/2026-12-10-scroll-burst.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd close ns-2sk -r "Smoke stops the burst after the first scroll event, not a fixed 400 ms. Verified by smoke --macos."
bd create "Helper answers ok for a request stopped before it posted any input" -t bug -p 3 -d "A request that is running when a cancel arrives stops posting input but still returns a result, so a scroll or click that was stopped during its setup (making the window key, for example) looks like it ran. Seen in smoke --macos 2026-12-10 (ns-2sk): '1 ran, scroll events 0'. Option: answer error code 'cancelled' when the generation changed during the request and nothing was posted, so callers and the action log can tell. Needs a check of how the broker and api.mjs treat 'cancelled' on a stop."
