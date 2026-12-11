#!/bin/sh
# Bead closures for PR #95 (ns-3d8: a label click read as "changed").
# Written in a cloud session, which can't push beads. Run on the Mac only
# after `nostrings smoke --macos` passes "effect check: a checkbox click is
# "changed", a click on a label prints the no-change notice" (the fixture
# rebuilds itself on that run):
#   sh docs/internal/bead-queue/2026-12-10-effect-check-label.sh && bd dolt push
# then delete this file in the next commit, and drop "the Mac re-run is
# pending" from the CHANGELOG entry and the smoke note in docs/api.md.
# If the check still fails, don't run this: paste its printed labelChanges,
# labelRoute, warm-up result and window.key count into ns-3d8 instead.
set -e
bd close ns-3d8 -r "Fixed by PR #95 (https://github.com/vpatel9202/nostrings/pull/95); smoke --macos effect check passes"
bd close ns-c1v -r "No-effect notice (PR #83) verified by smoke --macos after PR #95"
