# Runs left out of the v2-final report

- `2026-12-10-claude-sonnet-5-5-medium-v2-final-api-pilot.jsonl`: the first pass
  (and part of a second) on the API, 84 runs, $7.47. Stopped when the run moved to
  the subscription transport. Kept to calibrate the subscription cost estimates.
  It also has the oracle lease bug (ns-2hs), and some runs overlapped with the
  maintainer typing on the Mac.
- `2026-12-11-claude-sonnet-5-5-medium-subscription-v2-final-codex.jsonl`: codex-cu,
  0/36. Every first call to `cua` returned "Sky Computer Use native pipe startup
  failed", so no run reached the task. An infrastructure failure the harness did
  not classify as one (ns-008), not a score.
