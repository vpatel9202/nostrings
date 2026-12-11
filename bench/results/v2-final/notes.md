## Read this first

Author-run on one Mac (macOS 27), 2026-12-10 and 11, nostrings at the v2-final
commit (bench/results/raw headers carry the SHA). Same model, prompt and agent
loop for every setup; only the tool changes. The author designed the tasks.

- **Transports differ.** `cu` (Anthropic's computer-use toolset) runs only on the
  API, so its rows are API runs with real cost. Every other setup ran on a Claude
  subscription through the Agent SDK, and its cost is an estimate at API list
  prices. That transport adds about 1,100 prompt tokens to every request (see
  bench/README.md), so it overstates the subscription rows a little next to `cu`.
- **Reruns.** The harness's own oracle session held nostrings's new same-app
  lease (60 s) on the app it had just reset, so nostrings and `cu` waited out
  `app_in_use` on calculator and remote-desktop (ns-2hs). After the fix, every
  affected cell (nostrings: calculator, remote-desktop, form-repeat; `cu`:
  calculator) was rerun on the fixed commit with the same N, and the report uses
  the reruns (`--latest-wins`). No other setup used that lease.
- **Pointer data is void.** A mouse-jiggler app was running on the Mac, so the
  "Cursor moved" column means nothing in this run. It may also have disturbed the
  setups that click with the real pointer (`cu`, agent-desktop, Peekaboo).
  nostrings's action log shows all of its pointer input went to the background.
- **Codex `cua_repl` is not in this run.** Its computer-use service failed to
  start in every run (ns-008); the file is in `excluded/`.
- **N is small.** Sonnet: 3 runs per task and setup. Haiku: 2. Pass counts carry
  Wilson 95% intervals for that reason.
