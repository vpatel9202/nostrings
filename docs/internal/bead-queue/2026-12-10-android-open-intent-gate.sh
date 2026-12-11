#!/bin/sh
# Found while reviewing PR #98 (unrelated to it). Written in a cloud session,
# which can't push beads. Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-android-open-intent-gate.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l android` first.
set -e
bd create "Android: app.open(intent) can launch another package's activity without approval" -p 1 -t bug -l android -l security -d \
"**Found:** code review, 2026-12-10 (not run on a device). app.open(spec) on an approved app sends activate {pid, intent: spec} (src/api.mjs ~930). AndroidBackend #gate authorizes only params.pid; broker #deviceCall passes it through. Device.intentFrom honours spec.component and spec.package (Device.java ~562), and activate only pins the package to pid when both are absent, then runs am start as shell. So open({component: 'com.android.settings/...'}) or {package: <ask-first app>, action, data} launches an ask-first app's activity unasked. Reads and clicks on the result are still gated, but a launch can itself act (deep link, CALL).

**Done when:** activate with an intent whose component package or package differs from pid either authorizes that package (ask-first rules apply) or is refused with bad_request; unit test in test/unit.test.mjs; docs/api.md app.open notes it."
