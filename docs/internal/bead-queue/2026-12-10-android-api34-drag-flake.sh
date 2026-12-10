#!/bin/sh
# Seen in PR #99's Android emulator CI (unrelated to it). Written in a cloud
# session, which can't push beads. Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-android-api34-drag-flake.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l android` first.
set -e
bd create "Android API 34 smoke: drag fails and the fixture leaves the hidden screen" -p 2 -t bug -l android -l flaky -d \
"**Seen:** android-emulator run 48451650568, job smoke (34), 2026-12-10, on PR #99's head 8ab2c19. After 'pinch and rotate' passed, 'drag moves the slider' and 'swipe moves it back' failed with [failed] 'Unknown failure; the action may have happened', then every read until Back failed with not_visible (the fixture was no longer on its hidden screen). The one re-run of that job passed all checks; API 35/36/37 passed on the first run.

**Done when:** the cause is found from the job log (logcat lines and display-0 dumps are printed there) and fixed, or smoke --android on API 34 passes 5 runs in a row in CI."
