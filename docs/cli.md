# CLI reference

`nostrings` is one executable (`bin/nostrings.mjs`). This page lists every
subcommand and flag, the environment variables, the config file, the two MCP
tools, and how the helper and daemon start and stop. For attaching an agent
see `agents.md`; for the scripting API see `api.md`.

Run `nostrings` with no arguments, `help`, `-h`, or `--help` to print usage.
A failing command exits with status 1.

## Subcommands

| Command | What it does |
|---|---|
| `nostrings init [--yes] [--android-only]` | Everything in one go. On a Mac: offers the signing certificate, then runs `setup`. Lists Android devices. Finds installed agents (Claude Code, Codex CLI, Grok CLI, Cursor, Gemini CLI, OpenCode), shows the exact change for each (MCP server entry, plus the skill for Claude Code and Grok), and asks before making it. Already-connected agents are skipped, edited files get a `.before-nostrings` backup once, and a config that is not plain JSON is left alone with instructions. Offers the Calculator test, and the Android test when one device is connected. `--yes` accepts everything; without a terminal and without `--yes` it only prints the plan. |
| `nostrings setup [--rebuild] [--restart] [--input-monitoring]` | Builds Nostrings Helper if it is missing or its source changed, then asks for Accessibility, waits until it is on, then asks for Screen Recording. macOS shows one privacy prompt at a time, so each waits for the last. `--input-monitoring` also asks for Input Monitoring (Escape stops a script); without it setup only mentions it. Exits 1 if the first two are not granted. macOS only. |
| `nostrings signing [--create] [--trust]` | Reports whether the local signing certificate exists. With `--create`, makes it in the login keychain. Run `setup --rebuild` afterwards to re-sign. With `--trust`, asks for the login keychain password once (or reads `NOSTRINGS_KEYCHAIN_PASSWORD`) so codesign stops asking on every rebuild; nostrings does not keep the password. macOS only. |
| `nostrings doctor [--json]` | Checks Node (20.10+), the config, the helper build, that the helper answers, background input, Accessibility, Screen Recording, and Input Monitoring. Exits 1 on any `FAIL`. With `--json`, stdout is one document, `{"ok": boolean, "checks": [{"level", "label", "fix"?}]}` (levels `ok`, `fail`, `warn`, `info`), on every OS; the exit code is the same. |
| `nostrings mcp` | Runs the stdio MCP server (tools `js`, `js_reset`). |
| `nostrings run [code] [-f file] [-s name] [-t title] [--timeout ms]` | Runs a script in a persistent CLI session and prints the result. |
| `nostrings scripts [--examples]` | Lists saved scripts in `~/.nostrings/scripts` with their descriptions. `--examples` first copies the scripts in `examples/` there, leaving any of yours with the same name alone. |
| `nostrings script <name> [key=value ...] [--session name] [--timeout ms]` | Runs a saved script in its own CLI session (`script-<name>` unless `--session` names one) with the pairs as `args`; `true`/`false` and plain numbers are converted (`42`, `-3.5`); anything else stays a string, so `012345`, `1e3` and a blank keep their exact text. Prints what the script prints and returns. |
| `nostrings reset [-s name]` | Drops a CLI session's bindings. |
| `nostrings stop` | Stops the CLI daemon and every session in it. |
| `nostrings smoke [--full]` | End-to-end test on Calculator. See `testing.md`. |
| `nostrings smoke --macos [--keep] [--background-only]` | Every macOS capability, on the Nostrings Fixture test app. `--background-only` skips the checks that move the real pointer. |
| `nostrings smoke --android [--serial s] [--keep] [--sessions 2]` | The same on an Android phone or emulator, with a test app installed for the run and removed afterwards unless `--keep`. `--sessions 2` runs two sessions at once instead. |
| `nostrings conformance [--command "cmd"] [--android [--serial s]] [--app name] [--input]` | Checks a backend against `backend-protocol.md` and prints PASS or FAIL per check; exits 1 if any fail. By default it checks this machine's backend on Calculator (macOS); `--android` checks a device (default app Clock); `--command` starts a backend you are writing and speaks the protocol to it over stdio. |
| `nostrings allow <app>...` | Adds apps to `allow`, and removes them from `deny`. |
| `nostrings deny <app>...` | Adds apps to `deny`, and removes them from `allow`. |
| `nostrings revoke <app>...` | Removes apps from both lists. |
| `nostrings approval <ask\|allowlist\|allow-all>` | Sets `approval` in the config. |
| `nostrings config` | Prints the effective configuration as JSON: defaults, then the config file, then `NOSTRINGS_APPROVAL` and `NOSTRINGS_TRACE`. Unknown keys in the file are listed on stderr; a bad value exits 1 (see "Config file"). |
| `nostrings log [-n N]` | Prints the last N (default 20) lines of the action log. |
| `nostrings trace [name\|path] [--list]` | Writes `index.html` into a run trace folder (default: the newest) and prints its path; open it in a browser. `--list` prints the trace folders, newest first. See "Run traces" below. |
| `nostrings version` | Prints the version. Also `--version` and `-v`. |
| `nostrings daemon` | Internal. Runs the CLI daemon; `run` starts it when needed. Do not call it directly. |

### Flags

| Flag | Applies to | Meaning |
|---|---|---|
| `-f`, `--file path` | `run` | Read the script from a file. |
| `-s`, `--session name` | `run`, `reset`, `script` | Session name. Default `default` (`script-<name>` for `script`). Each name has its own bindings. `stop` ignores it. |
| `-t`, `--title text` | `run` | A few words naming the step, written to the action log as `step`. |
| `--timeout ms` | `run`, `script` | Time limit for the script, a whole number of ms from 1 to 2147483647; anything else exits 1. Default is `timeoutMs` from the config (120000). |
| `-y`, `--yes` | `init` | Accept every step without asking. |
| `--android-only` | `init` | Skip the macOS steps (certificate, helper). |
| `--rebuild` | `setup` | Rebuild the helper even if its source is unchanged. Quits a running helper first. |
| `--restart` | `setup` | Quit and reopen the helper so a new grant shows (needed after enabling Input Monitoring). |
| `--input-monitoring` | `setup` | Also ask for Input Monitoring, so Escape stops a script. |
| `--json` | `doctor` | Print the checks as one JSON document instead of text. |
| `--create` | `signing` | Create the certificate `nostrings local signing` if it does not exist. |
| `--trust` | `signing` | Ask for the login keychain password once so codesign stops prompting on rebuilds. |
| `--examples` | `scripts` | Copy the scripts in `examples/` to your scripts folder first. |
| `--full` | `smoke` | Also run the background click, drag, and scroll checks in TextEdit. |
| `--macos` | `smoke` | Run every macOS check on Nostrings Fixture. |
| `--background-only` | `smoke --macos` | Skip the checks that move the real pointer. |
| `--android` | `smoke`, `conformance` | Use an Android device over ADB instead of this Mac. |
| `--serial s` | `smoke --android`, `conformance --android` | The ADB serial of the device to use (as `adb devices` lists it). Needed when more than one is connected. |
| `--keep` | `smoke --macos`, `smoke --android` | Leave the test app open (macOS) or installed (Android) afterwards. |
| `--sessions 2` | `smoke --android` | Run two sessions on the device at once. `2` is the only value. |
| `--command "cmd"` | `conformance` | Start this command as the backend and check it over stdio. |
| `--app name` | `conformance` | The app the checks open and read. Default Calculator (macOS) or Clock (Android). |
| `--input` | `conformance` | Also run the checks that send input to the app. |
| `-n N` | `log` | Number of lines, a whole number (default 20; 0 prints none). |

Notes:

- `run` takes code from the arguments (joined with spaces), else from
  `-f file`, else from stdin. With none of them it exits with an error. Text
  results print to stdout; screenshots are saved under
  `~/.nostrings/screenshots/` and the path is printed. Exit status is 1 if the
  script failed or was stopped.
- `run` starts the daemon if none is listening. `reset` and `stop` do not; with
  no daemon they print `No daemon running.`
- `allow`, `deny`, and `revoke` match names and bundle ids case-insensitively,
  rewrite `config.json`, and do not affect approvals a running session already
  holds. Use `nostrings reset` or `js_reset` to make a session re-check.
- `approval allow-all` prints a warning: every app except the ask-first ones is
  then controllable without asking.
- `setup` and `signing` are macOS only; elsewhere they exit with an error.

## Environment variables

| Variable | Effect |
|---|---|
| `NOSTRINGS_HOME` | State directory. Default `~/.nostrings`. Holds `config.json`, `actions.log`, `screenshots/`, `daemon.sock`, `helper.sock`, and `Nostrings Helper.app`. The helper receives it when nostrings launches it. |
| `NOSTRINGS_APPROVAL` | Overrides `approval` (`ask`, `allowlist`, `allow-all`) without editing the file. nostrings passes it to the helper when it launches it; a helper that is already running keeps the value it started with. |
| `NOSTRINGS_SOCKET` | Path of the helper's socket. Default `$NOSTRINGS_HOME/helper.sock`. Also passed to the helper at launch. It does not move the CLI daemon's socket. |
| `NOSTRINGS_CLIENT` | Name of the agent, shown in the approval dialog and menu-bar item and written to the log as `client`. `nostrings run` sends it when it creates a session; the default is `nostrings CLI (<session>)`. Over MCP the name is the client's own `clientInfo.name`. |
| `NOSTRINGS_TRACE` | `1` (or `true`) turns run traces on and `0` (or `false`) off, over `trace.enabled` in the config. It is read from the environment of the process that hosts the session: the MCP server, or the CLI daemon (so for `nostrings run`, set it before the daemon starts, or `nostrings stop` first). |
| `NOSTRINGS_DEBUG` | When set, the session process's stderr is copied to the host's stderr. Useful with `nostrings mcp`; the CLI daemon runs detached with no stderr. |

nostrings also sets `NOSTRINGS_IMAGE_MODE` (`inline` over MCP, `file` over the
CLI) on its session processes. It is internal.

## Config file

Location: `$NOSTRINGS_HOME/config.json` (default `~/.nostrings/config.json`),
created with mode 0600 by `allow`, `deny`, `revoke`, `approval`, or the
"Always Allow" button. A missing file means all defaults; a file that is not
valid JSON is an error. Any subset of keys may be set. Nested objects are
merged key by key; arrays and scalars replace the default.

A value of the wrong type (`"cursor": "false"`), a negative number, a
number out of range (`timeoutMs` 1 to 2147483647, `screenshot.quality` 0 to
100, `leaseSeconds` 0 to 86400), an app list with a non-string entry, or a word setting outside its
choices (`"input": "fg"`, `"screenshot": {"format": "jpg"}`), is an
error: every script, `nostrings config` and `doctor` fail with a message
naming the key and what it takes. An unknown key, such as a typo
(`"ax": {"maxnodes": 500}`), is ignored with a warning that suggests the
closest setting (`ax.maxnodes (did you mean ax.maxNodes?)`). The warning
appears at the top of the first script result in each session (and again
if the list changes), on stderr from `nostrings config`, and as a `warn`
line in `nostrings doctor`. Unknown keys warn instead of failing so that a
setting from another nostrings version does not stop every session.

| Key | Default | Meaning |
|---|---|---|
| `approval` | `"ask"` | `ask`: native dialog on first use of each app per session. `allowlist`: never prompt; only apps in `allow` work. `allow-all`: no prompts, except for ask-first apps (terminals, System Settings, password managers, messaging), which still ask unless on `allow`. |
| `allow` | `[]` | App names or bundle ids that are always approved, ask-first apps included. |
| `askFirst` | `[]` | More apps that always ask, even under `allow-all`. |
| `deny` | `[]` | App names or bundle ids that are always refused. Wins over `allow`. |
| `input` | `"background"` | `background`: input reaches apps without focusing them, with a foreground fallback. `foreground`: always bring the app forward. |
| `foregroundApps` | `[]` | App names or bundle ids that always use the foreground route. |
| `cursor` | `true` | Draw the agent cursor where actions land. `false` turns it off. |
| `screenshot.maxLongSide` | `1568` | Longest side of a window image, in pixels. |
| `screenshot.maxPixels` | `1150000` | Pixel budget of a window image. |
| `screenshot.format` | `"png"` | `png` or `jpeg`. |
| `screenshot.quality` | `80` | JPEG quality as a percentage. Ignored for PNG. |
| `ax.maxNodes` | `800` | Elements per `getAXState` read, and the first read of a lookup such as `find`. |
| `ax.searchMaxNodes` | `10000` | Elements `find`, `expect`, `scrollTo`, `text` and `nodes` may read. They are not printed, so they reach past `ax.maxNodes`. |
| `ax.maxDepth` | `40` | Tree depth per read. |
| `ax.maxTextLength` | `160` | Longest label or value kept, in characters. |
| `ax.outlineAbove` | `250` | A read of more elements than this prints an outline (containers folded to one line) instead of every element; `getAXState({full: true})` prints them all. Raise it for full reads of medium windows, lower it to save tokens. |
| `log.enabled` | `true` | Write `actions.log`. |
| `log.text` | `false` | Log typed text instead of only its length. |
| `trace.enabled` | `false` | Write a run trace for each session. See "Run traces". |
| `trace.keep` | `20` | Trace folders to keep; the oldest are deleted when a new one starts, except those of sessions still running. `0` keeps all. |
| `daemon.idleMinutes` | `60` | The CLI daemon exits after this long without requests. `0` never exits. |
| `timeoutMs` | `120000` | Default script time limit for `js` and `run`. |
| `leaseSeconds` | `60` | Whole seconds, 0 to 86400. An action in an app holds it for the session until this many seconds after its last action; another session's actions there fail with `app_in_use`. `0` turns this off. See "Several sessions, one app" in `api.md`. |
| `isolation` | `"strict"` | `strict`: on macOS, scripts run only inside the Seatbelt sandbox; if it cannot apply (for example inside another sandbox), they do not run. `best-effort`: run with whatever isolation this host allows and warn. Linux is always best effort. See `SECURITY.md`. |
| `settleMs` | `80` | Pause after each action, in milliseconds. |
| `effectCheck` | `true` | After a click, `typeText` or `setValue`, read the window again silently and print one line if it reads the same as at the last read. `false` skips that read. See "No-effect notice" in `api.md`. |
| `androidScreen` | unset | `phone`: Android apps run on the phone's own screen instead of a hidden one (Android 14+). `hidden` is the same as unset. |
| `androidSettleMs` | unset | A fixed pause after each Android action, in milliseconds, instead of waiting for the app to go quiet. |
| `secrets` | unset | Named passwords and tokens that `app.typeSecret(name)` types without the agent seeing them: `{"github": {"env": "GITHUB_TOKEN", "apps": ["com.apple.Safari"]}}` or `{"keychain": {"service": "nostrings", "account": "github"}, ...}`. `apps` is required; `"anyField": true` also allows non-password fields. See `SECURITY.md#secrets`. |

`screenshot.maxLongSide` and `maxPixels` set the image scale; see "Coordinates
and images" in `design.md`. Check order for each app: `deny`, `allow`, the
ask-first list (`SECURITY.md`), then `approval`.

When changes apply: the session process reloads the config before every call,
and the helper reads it on every approval check. The CLI daemon reads it once
at startup, so `timeoutMs` and `daemon.idleMinutes` need `nostrings stop`.

## Run traces

With `"trace": {"enabled": true}` in the config (or `NOSTRINGS_TRACE=1`),
each session (an MCP server's, or one CLI session) writes a folder under
`~/.nostrings/traces/`, named by its start time:

- `trace.jsonl`, one JSON object per line, each with `ts` and `type`:
  - `session`: `version`, `client`, `platform`, `pid`.
  - `cell`: `cell` (its number in the session), `title`, and `code` as the
    agent sent it.
  - `call`: one request the cell made, written when it ends: `target`
    (`host`, `device` or `nostrings`), `method`, `app`, `serial` (Android),
    `params` (as in the action log, but with typed text up to 2,000
    characters; a secret by name only), `ms`, and either `route`, `result`
    (short results as they are, long ones as `{bytes}` or `{items, bytes}`,
    images as `{image, width, height}`) and `imageRef` (the image's name
    within the call), or `error` (`code`, `message`).
  - `stop`: Escape, a time limit, a device server ending, or the script
    stopping itself (`by`: `escape`, `timeout`, `device`, `runner`;
    `reason`).
  - `result`: `ok`, `ms`, the `text` the agent got, and `images`, the files
    of the images it got.
- `images/`, those images (PNG or JPEG).

The first traced result says where the folder is. `nostrings trace` turns
the newest folder (or one you name) into a static `index.html`: one section
per call with its code, its requests in a table, its result and its images.
The page has no scripts (its Content-Security-Policy blocks them) and links
only to the trace's own `images/` files. Files are mode 0600 in a 0700
folder. Code is kept up to 100,000 characters and result text up to 200,000
per call; a record over 1 MB is replaced by its size, and a trace stops at
256 MB (the next result says so). A trace holds what the agent saw, including
screen text and typed text, so read it before you share it;
`app.typeSecret` values are replaced by `[secret <name>]` as in replies
(see `SECURITY.md`).

## MCP tools

`nostrings mcp` speaks MCP over stdio and exposes two tools. The session starts
on the first `js` call and lives until `js_reset` or the connection closes.

| Tool | Parameters | Notes |
|---|---|---|
| `js` | `code` (string, required), `title` (string), `timeout_ms` (integer) | Runs `code` in the persistent session. `title` names the step in the action log. `timeout_ms` defaults to `timeoutMs`; a value that is not a whole number from 1 to 2147483647 is refused with an error. Result content is text, plus inline images for screenshots; `isError` is true if the script threw or was stopped. |
| `js_reset` | none | Restarts the session and drops every binding. The next `js` call starts once the old session has let go of its devices (its apps on an Android phone's hidden screen are closed), waiting at most 8 s. |

On timeout the script is asked to stop at its next action and the result says
`Stopped: the script ran longer than N ms.` If it has not stopped five seconds
later, the session process is killed and the bindings are lost.

## Helper and daemon lifecycle

Nostrings Helper (macOS):

- `setup` builds it into `$NOSTRINGS_HOME/Nostrings Helper.app`. It is rebuilt
  only when its source changes; until then, or after an upgrade, clients fail
  with a message to run `nostrings setup`.
- The first client request launches it through LaunchServices; no agent has to
  start it. It listens on `helper.sock`, mode 0600, and refuses other users.
- While at least one client is connected it shows a menu-bar item with the
  connected sessions and their approved apps, and the entries Stop Running
  Scripts, Revoke Session Approvals, Hide Agent Cursor, and Quit Nostrings
  Helper.
- It quits by itself after 30 minutes with no connected clients, checked once a
  minute. The next client relaunches it. Quit Nostrings Helper, `setup
  --restart`, and `setup --rebuild` also stop it.

CLI daemon:

- `nostrings run` starts it on first use, detached, listening on
  `$NOSTRINGS_HOME/daemon.sock` (mode 0600).
- Each session name is its own session process, created by the first `run`
  that names it.
- It exits after `daemon.idleMinutes` of no requests, or on `nostrings stop`.
  Its sessions go with it.
