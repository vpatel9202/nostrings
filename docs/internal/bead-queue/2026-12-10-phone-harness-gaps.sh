#!/bin/sh
# Beads from the 2026-12-10 phone-harness review (docs/competitors.md).
# Written in a cloud session, which can't push beads. Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-10-phone-harness-gaps.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l competitor-gap`
# first: if these exist already, don't run it again.
set -e
mk() { # priority type title description
  bd create "$3" -p "$1" -t "$2" -l competitor-gap -d "$4"
}

mk 2 task "Real iPhone through iPhone Mirroring (spike)" \
"**What:** phone-harness (https://github.com/phone-harness/phone-harness, 7,166 stars) drives the user's own iPhone through the Mac's iPhone Mirroring window (macOS 15+, iOS 18+): Vision OCR to read, events posted to the window to tap and type without taking focus; scrolls raise the window for the gesture. No Xcode, nothing on the phone. nostrings has no iOS (see also the iOS Simulator spike bead).

**Spike (Mac, a paired iPhone):** with \`ui.getApp('iPhone Mirroring')\`, do \`app.ocr()\`, \`click([x, y])\`, \`typeText\`, \`scroll\` and \`swipe\` work in the background? Which need focus? How does the tree look (Connect interstitial, 'iPhone in Use', 'Timed Out')? Can typeText avoid iOS autocorrect (phone-harness pastes)? Opening apps through Spotlight (Cmd-Space in the window).

**Done when:** a report in docs/internal/ says what works and what a \`ui.iphone()\` handle would need; follow-up beads filed; a recipe in docs/recipes.md if it already works. See docs/competitors.md 2026-12-10."

mk 3 feature "OpenClaw and Hermes Agent plugins" \
"**What:** phone-harness ships plugins for OpenClaw (\`openclaw plugins install clawhub:phone-harness\`) and Hermes Agent, each with a per-script approval prompt (OpenClaw shows the whole script and refuses non-owners; Hermes shows a short description). nostrings has plugins for Claude Code, Codex and Antigravity only.

**Idea:** package the MCP server for both hosts; nostrings' per-app approval already covers what their per-script gate does, so check whether either host needs more (OpenClaw lets chat senders answer approvals: refuse non-owners as phone-harness does).

**Done when:** install commands in README tested on each host; docs/agents.md updated."

mk 4 feature "Collect a scrolling list in one call (app.collect)" \
"**What:** phone-harness's scroll_collect(extract, key) scrolls a list, de-dupes rows, and stops when the screen stops changing, returning {items, stop: 'reached-end'|'max-scrolls', scrolls}. nostrings has scrollTo(query); collecting all rows is a loop the agent writes (docs/api.md Tips, docs/recipes.md has a de-duping collect loop). Low priority: a cell can already loop, so the value is reliable end detection and Android stale_index handling in one place.

**Done when:** app.collect({container, max, key}) on macOS and Android with fixture tests; docs/api.md updated."

mk 4 feature "nostrings android pair <code> and a default phone" \
"**What:** phone-harness pairs Wireless debugging from its CLI (\`android pair CODE\`) and saves a primary phone, failing (not falling back) when it is unreachable. nostrings needs \`adb pair\` by hand and a serial per call when several phones are attached.

**Done when:** pair + a config default device, a clear error when that device is gone; docs/cli.md and docs/agents.md updated."

mk 4 task "README: paste-to-your-agent setup prompt" \
"**What:** phone-harness's README leads setup with one prompt to paste into any agent, which installs, registers the skill and walks the user through onboarding. nostrings leads with plugin commands per host; agents outside those hosts get \`nostrings init\`. A one-line prompt may help users of other agents.

**Done when:** README has the prompt, tested by pasting it into one agent outside the plugin hosts."
