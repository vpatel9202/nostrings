#!/bin/sh
# Closes bead ns-xhe (full screen -25200), fixed in PR #94. Written in a cloud
# session, which can't push beads. Run on the Mac only AFTER
# `nostrings setup --rebuild` and a `nostrings smoke --macos` run where
# "full screen" and the two checks after it pass:
#   sh docs/internal/bead-queue/2026-12-10-fullscreen-sheet.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd close ns-xhe -r "PR #94: sheet_open error, full screen button fallback, smoke closes leftover sheets. Verified by smoke --macos."
