#!/bin/sh
# Closes bead ns-0bq.6 (smoke --android fails on API 35 and 37). Fixed in
# PR #87; API 36 made blocking in CI by the PR that adds this file, after 15
# green API 36 runs in a row. Written in a cloud session, which can't push
# beads. Run on the Mac once that PR is merged:
#   sh docs/internal/bead-queue/2026-12-11-android-api35-37-close.sh && bd dolt push
# then delete this file in the next commit.
set -e
bd close ns-0bq.6 -r "PR #87: web typing re-checks set-text for up to 1 s; display-0 parks on Settings > About and waits for two equal captures. CI emulators API 34-37 green; API 36 no longer continue-on-error (docs/testing.md, Emulator CI 2026-12-11)."
