#!/bin/sh
# Follow-up from PR #91 (app.dom). Written in a cloud session, which can't
# push beads. Run once on the Mac, after the competitor-gaps queue:
#   sh docs/internal/bead-queue/2026-12-09-app-dom-followups.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l app-dom` first.
set -e
mk() { # priority type title description
  bd create "$3" -p "$1" -t "$2" -l app-dom -d "$4"
}

mk 4 task "Approval dialog wording for read-only surfaces" \
"**What:** the helper's approval dialog (askUser in native/macos/NostringsHelper.swift) always says the agent 'wants to click, type, and read the screen in X'. For read-only surfaces (macos:devtools:<bundle id> from app.dom, macos:notifications) that overstates what is asked and may train users to approve without reading.

**Idea:** approveSurface takes an optional broker-set verb or a read-only flag (the broker owns the text, never the runner), and the dialog says 'wants to read X' for those keys.

**Done when:** the dialog text for app.dom and ui.notifications says read; Swift type-checks in CI; checked on a Mac in the next batched session; SECURITY.md updated if it quotes the dialog."
