#!/bin/sh
# Found on PR #96's CI (unrelated to that PR). Written in a cloud session,
# which can't push beads. Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-android-reset-lease.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l android` first.
set -e
bd create "Android: getApp after js_reset can fail open_in_other_session" -p 2 -t bug -l android -l smoke-fail -d \
"**Seen:** android-emulator CI, API 36 (continue-on-error job), run 48445664694 job 148808610605, 2026-12-10. Smoke check 'after js_reset, getApp without {foreground} uses the hidden screen' failed with [open_in_other_session] 'Another nostrings session has this app open'. API 34/35/37 passed in the same run; API 36 passed on another branch minutes earlier, so it is intermittent.

**Likely:** js_reset starts a new session before the Android server has dropped the old session's copy of the app (Device.java throws open_in_other_session at ~622/707), so the new session's hidden-screen getApp races the old one's teardown.

**Done when:** js_reset waits for (or forces) the old session's release on each phone before the next cell, or getApp retries briefly when the other session is the one just reset; the smoke check passes on API 36 several runs in a row."
