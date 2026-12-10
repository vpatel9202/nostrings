#!/bin/sh
# Bead closure for PR #96 (ns-ltx: Go to Folder "still open" after Return).
# Written in a cloud session, which can't push beads. Run on the Mac only
# after `nostrings setup` (if asked) and `nostrings smoke --macos` pass both
# "open panel: choose a file" and "save panel: name and folder":
#   sh docs/internal/bead-queue/2026-12-10-choosepath-goto.sh && bd dolt push
# then delete this file in the next commit. If either check still fails,
# don't run this: add the go_to_folder_failed message (it lists the panel's
# fields) to ns-ltx instead.
set -e
bd close ns-ltx -r "Fixed by PR #96 (https://github.com/vpatel9202/nostrings/pull/96); smoke --macos panel checks pass"
