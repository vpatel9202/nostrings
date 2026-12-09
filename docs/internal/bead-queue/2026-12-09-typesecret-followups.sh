#!/bin/sh
# Follow-ups from PR #84 (app.typeSecret). Written in a cloud session, which
# can't push beads. Run once on the Mac, after the competitor-gaps queue:
#   sh docs/internal/bead-queue/2026-12-09-typesecret-followups.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l typesecret` first.
set -e
mk() { # priority type title description
  bd create "$3" -p "$1" -t "$2" -l typesecret -d "$4"
}

mk 3 task "Android smoke check for typeSecret" \
"**What:** PR #84 added app.typeSecret with an Android path (Device.java typeSecret: set-text on the checked password field, re-check before key fallback) but no smoke check; it has not run on a device.

**Done when:** the Android fixture has a password field, \`smoke --android\` types a secret into it, refuses a plain field (not_secure_field), and the value is in no result or log; SECURITY.md 'Tested so far' updated."

mk 3 feature "typeSecret: optional URL/host restriction for browsers" \
"**What:** a secret listed for a browser can be typed into a password field on any site the agent opens, including an attacker's (SECURITY.md#secrets says so). 

**Idea:** optional \`hosts\` on a secret entry; the helper checks the focused web area's AXURL (macOS) before typing. Weigh how reliably Safari/Chrome/Firefox expose the URL.

**Done when:** a design note decides; if yes, implemented with a smoke check on the fixture's web view and docs updated."

mk 4 chore "smoke --macos should not rewrite the user's config.json" \
"**What:** the typeSecret smoke checks add secrets.nostringsSmoke to ~/.nostrings/config.json and restore the file after; an interrupted run leaves the entry behind and reformats the file.

**Idea:** a config override for the smoke's MCP child (e.g. an env var naming an extra secrets file, test-only) or restore on SIGINT.

**Done when:** smoke --macos leaves config.json byte-identical even when interrupted."
