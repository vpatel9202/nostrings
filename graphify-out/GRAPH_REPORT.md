# Graph Report - nostrings  (2026-11-29)

## Corpus Check
- 114 files · ~157,148 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 19 file(s) not represented in the graph (top: .jsonl 10, (none) 5, .toml 1)

## Summary
- 1740 nodes · 3992 edges · 96 communities (66 shown, 30 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 116 edges (avg confidence: 0.85)
- Token cost: 428,592 input · 0 output

## Community Hubs (Navigation)
- Cell API (ui, App)
- Bench Fixture App
- Broker and Action Log
- Android Fixture App
- Android Device Control
- Project Docs and Agent Rules
- macOS Helper Commands
- Bench Env and Tasks
- Android Backend and Approval
- Bench Reports and Stats
- macOS AX Tree Reads
- Package Manifest
- Cell Runner and Realm
- macOS Background Route
- Node Built-in Imports
- Android Emulator CI
- Discovery Workflow
- Bench Run and Watch
- CLI Entry and Config
- Test CI Workflow
- macOS Helper Core
- Fixture Main Controller
- Android Input Injection
- macOS Backend Client
- macOS Helper Connections
- Android Tree Walk
- Bench Usage and Pricing
- Backend Conformance Tests
- Fixture Canvas
- Process Isolation
- Bench Setups
- Android Hidden Display
- macOS Event Posting
- Bench Agent Metrics
- Bench Dependencies
- Android Server Socket
- Bench Oracle Session
- Fixture SwiftUI Window
- Agent Client Installer
- Release Steps
- Smoke Test Runner
- macOS Helper Value Coding
- macOS Fixture Build
- Benchmark Methodology
- Agent Attachment and Approvals
- Release Workflow Config
- Fixture Drop Target
- Fixture Drag Source
- API Reads and Coordinates
- Roadmap and macOS Reads
- Fake Backend
- MCP Registry Manifest
- Android API Docs
- Safety and Security Model
- Release Permissions
- Approval Prompts
- Beads Config
- Backend Protocol
- Persistent Session Design
- Testing and Recipes
- macOS Plan
- Android Testing
- Release Triggers
- Fixture Hover Label
- Release Versioning
- Android Plan
- Agent Cursor Overlay
- Issue Template Config
- Release Verify Matrix
- Release Env
- Approved Issue Import
- Benchmark Results
- Session Script
- Android Virtual Display Spike
- macOS OCR
- Android Context Shim
- Notifications Digest Example
- Phone Code Example
- Release npm Job
- Phone Open Example
- Android Build Script
- Recipe: AX Menu Item
- Recipe: Set Field Value
- Recipe: TextEdit Typing
- Feature Request Template

## God Nodes (most connected - your core abstractions)
1. `App` - 79 edges
2. `Device` - 73 edges
3. `dispatch()` - 58 edges
4. `report()` - 55 edges
5. `HelperError` - 42 edges
6. `Controller` - 41 edges
7. `Broker` - 39 edges
8. `Tree` - 26 edges
9. `axAttr()` - 26 edges
10. `Canvas` - 25 edges

## Surprising Connections (you probably didn't know these)
- `Saved scripts (~/.nostrings/scripts)` --semantically_similar_to--> `Saved scripts`  [INFERRED] [semantically similar]
  examples/README.md → README.md
- `Beads (bd) issue tracker workflow` --semantically_similar_to--> `Beads issue tracker (Dolt-backed)`  [INFERRED] [semantically similar]
  AGENTS.md → .beads/README.md
- `activeApp()` --calls--> `App`  [EXTRACTED]
  test/unit.test.mjs → src/api.mjs
- `bigApp()` --calls--> `App`  [EXTRACTED]
  test/unit.test.mjs → src/api.mjs
- `fakeApp()` --calls--> `App`  [EXTRACTED]
  test/unit.test.mjs → src/api.mjs

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **nostrings defense layers for agent GUI control** — readme_approval_dialogs, security_ask_first_apps, security_runner_sandbox, security_action_log, security_escape_stop [INFERRED 0.85]
- **Agent-facing instruction docs sharing architecture and beads guidance** — agents_agent_instructions, claude_project_instructions, skills_nostrings_skill_nostrings_skill, beads_readme_beads_readme [INFERRED 0.75]
- **Contributor workflow templates and guides** — contributing_contributing_guide, github_pull_request_template_pr_template, github_issue_template_bug_report_bug_report_template, github_issue_template_feature_request_feature_request_template [INFERRED 0.75]
- **Ways an agent drives nostrings (MCP, CLI, saved scripts)** — docs_agents_mcp_server, docs_agents_cli_run, docs_api_saved_scripts, docs_cli_mcp_tools [INFERRED 0.85]
- **Approval policy across docs** — docs_agents_approval_prompts, docs_cli_approval_modes, docs_backend_protocol_approval_enforcement, docs_api_approval_stopping [INFERRED 0.85]
- **Benchmark evaluation pipeline** — bench_readme_setups, bench_readme_tasks, bench_readme_run_record, bench_readme_report_columns, bench_results_v2_summary [INFERRED 0.85]
- **Design bar realized by session, diffs, pixel space** — docs_design_the_bar, docs_design_persistent_js_session, docs_design_ax_reads_and_diffs, docs_design_image_pixel_space [INFERRED 0.85]
- **Android hidden-screen design, spike, and tests** — docs_internal_android_plan_virtual_display_sessions, docs_internal_android_spike_steal_top_focus_flag, docs_testing_two_sessions_check, docs_internal_android_plan_per_phone_broker [INFERRED 0.85]
- **Ask-first, never forbid safety model across platforms** — docs_design_approval_and_safety, docs_internal_macos_plan_nothing_blocked, docs_internal_android_plan_security_model [EXTRACTED 1.00]

## Communities (96 total, 30 thin omitted)

### Community 0 - "Cell API (ui, App)"
Cohesion: 0.05
Nodes (41): App, appSurface(), area(), createApi(), describeQuery(), describeTarget(), findWindow(), hashImage() (+33 more)

### Community 1 - "Bench Fixture App"
Cohesion: 0.06
Nodes (16): after(), argument(), CanvasView, .isFlipped, Delegate, FormController, KeyPanel, .canBecomeKey (+8 more)

### Community 2 - "Broker and Action Log"
Cohesion: 0.07
Nodes (30): LOG_LIMIT, scriptLogData(), promptOpen(), createBackend(), UnsupportedBackend, Broker, checkParams(), CLAMPS (+22 more)

### Community 3 - "Android Fixture App"
Cohesion: 0.06
Nodes (8): Code, TextWatcher, Escape, Gesture, Main, SeekBar.OnSeekBarChangeListener, TextWatcher, Web

### Community 5 - "Project Docs and Agent Rules"
Cohesion: 0.06
Nodes (43): Agent instructions (AGENTS.md), Architecture overview (mcp, daemon, session, broker, runner, backends), Beads (bd) issue tracker workflow, Session completion protocol, Beads issue tracker (Dolt-backed), Beads README, nostrings conformance check, Rename from glovebox to nostrings (0.5.0) (+35 more)

### Community 6 - "macOS Helper Commands"
Cohesion: 0.15
Nodes (41): actionNames(), activate(), allWindows(), appAction(), appInfo(), authorize(), clipboard(), dispatch() (+33 more)

### Community 7 - "Bench Env and Tasks"
Cohesion: 0.09
Nodes (38): ANDROID_PACKAGE, androidBackend(), androidConfig, buildFixture(), closeBenchTextEdit(), closeFinderWindow(), FIXTURE_BUNDLE_ID, fixtureApp (+30 more)

### Community 8 - "Android Backend and Approval"
Cohesion: 0.11
Nodes (31): authorize(), isAskFirst(), ACTING, adb(), adbPath(), AndroidBackend, BROKER_LOG, capabilityChecks() (+23 more)

### Community 9 - "Bench Reports and Stats"
Cohesion: 0.08
Nodes (36): median(), p90(), percentile(), present(), wilson(), TASKS, cell(), cellOf() (+28 more)

### Community 10 - "macOS AX Tree Reads"
Cohesion: 0.18
Nodes (34): axAttr(), axChildren(), axFrame(), axRole(), axTitle(), axTree(), axWindows(), backingScale() (+26 more)

### Community 11 - "Package Manifest"
Cohesion: 0.06
Nodes (34): author, bin, nostrings, bugs, dependencies, acorn@^8.15.0, description, engines (+26 more)

### Community 12 - "Cell Runner and Realm"
Cohesion: 0.08
Nodes (28): createCellContext(), call(), chain, config, content, context, ctx, devices (+20 more)

### Community 14 - "macOS Background Route"
Cohesion: 0.15
Nodes (14): .body, BackgroundRoute, bundleUsesChromium(), cgWindowBounds(), FocusGuard, focusIsInside(), guarded(), keyWindowId() (+6 more)

### Community 15 - "Node Built-in Imports"
Cohesion: 0.11
Nodes (16): brokerAlive(), brokerSocket(), listen(), runBroker(), paths, daemonRequest(), send(), BINARY (+8 more)

### Community 16 - "Android Emulator CI"
Cohesion: 0.07
Nodes (29): ANDROID_BUILD_TOOLS, ANDROID_PLATFORM, jobs, smoke, api, name, on, workflow_dispatch (+21 more)

### Community 17 - "Discovery Workflow"
Cohesion: 0.07
Nodes (29): concurrency, cancel-in-progress, group, env, runs-on, steps, timeout-minutes, GH_TOKEN (+21 more)

### Community 18 - "Bench Run and Watch"
Cohesion: 0.11
Nodes (26): closeOracle(), foldWatch(), sampleOnce(), startWatch(), benchmark(), budget, cleanUp(), configFile (+18 more)

### Community 19 - "CLI Entry and Config"
Cohesion: 0.15
Nodes (23): die(), doctor(), editList(), init(), main(), printResult(), readStdin(), setup() (+15 more)

### Community 20 - "Test CI Workflow"
Cohesion: 0.08
Nodes (28): runs-on, steps, ANDROID_BUILD_TOOLS, ANDROID_PLATFORM, jobs, android-build, unit, node (+20 more)

### Community 21 - "macOS Helper Core"
Cohesion: 0.10
Nodes (24): ApplicationServices, CoreGraphics, askUser(), axPoint(), axSize(), Choice, always, deny (+16 more)

### Community 24 - "macOS Backend Client"
Cohesion: 0.14
Nodes (18): connectOnce(), MacBackend, appPath(), build(), BUNDLE_ID, createSigningIdentity(), HELPER_SOURCE, here (+10 more)

### Community 25 - "macOS Helper Connections"
Cohesion: 0.11
Nodes (9): acceptLoop(), cancelAllWork(), Connection, .approved, .generation, emit(), handle(), refreshStatusMenu() (+1 more)

### Community 26 - "Android Tree Walk"
Cohesion: 0.23
Nodes (3): Tree, Entry, Walk

### Community 27 - "Bench Usage and Pricing"
Cohesion: 0.18
Nodes (22): PRICES, benchDir, readJsonLines(), adminKey, benchKey, benchKeyId(), check(), costReport() (+14 more)

### Community 28 - "Backend Conformance Tests"
Cohesion: 0.11
Nodes (13): commandBackend(), expectError(), isFrame(), isNum(), runConformance(), waitForPermission(), activeApp(), bigApp() (+5 more)

### Community 30 - "Process Isolation"
Cohesion: 0.15
Nodes (18): assess(), candidates(), DENIED, describeIsolation(), here, isolationMode(), nodePaths(), permissionFlags() (+10 more)

### Community 31 - "Bench Setups"
Cohesion: 0.15
Nodes (13): repoDir, AGENT_DESKTOP, BENCH_BUNDLES, codexPluginConfig(), codexSetup(), fitImage(), LIMITS, McpClient (+5 more)

### Community 33 - "macOS Event Posting"
Cohesion: 0.19
Nodes (11): cancellableSleep(), click(), drag(), flags(), hover(), isRelease(), mouseButton(), post() (+3 more)

### Community 34 - "Bench Agent Metrics"
Cohesion: 0.22
Nodes (14): costOf(), imageSize(), priceFor(), promptTokens(), resultStats(), runAgent(), turnCost(), visualTokens() (+6 more)

### Community 35 - "Bench Dependencies"
Cohesion: 0.14
Nodes (17): dependencies, agent-desktop@1.1.0, @anthropic-ai/sdk@1.3.0, open-computer-use@1.1.3, @steipete/peekaboo@4.9.7, description, name, private (+9 more)

### Community 37 - "Bench Oracle Session"
Cohesion: 0.19
Nodes (11): androidLabels(), oracleKeys(), oracleRead(), computerUseSetup(), js(), run(), screenshot(), runDaemon() (+3 more)

### Community 38 - "Fixture SwiftUI Window"
Cohesion: 0.14
Nodes (11): openSwiftUIWindow(), PanelModel, .count, .flavor, .level, .name, .on, .picked (+3 more)

### Community 39 - "Agent Client Installer"
Cohesion: 0.17
Nodes (10): appendToml(), backup(), here, jsonAgent(), knownAgents(), onPath(), planAgents(), serverCommand() (+2 more)

### Community 40 - "Release Steps"
Cohesion: 0.22
Nodes (15): steps, steps, steps, if, name, run, uses, with (+7 more)

### Community 42 - "Smoke Test Runner"
Cohesion: 0.26
Nodes (11): changedBox(), cli, client(), decodePng(), frontmostApp(), runAndroidSessionsSmoke(), runAndroidSmoke(), runMacSmoke() (+3 more)

### Community 43 - "macOS Helper Value Coding"
Cohesion: 0.18
Nodes (4): Dictionary, encode(), pasteboardRestore(), pasteboardSnapshot()

### Community 44 - "macOS Fixture Build"
Cohesion: 0.30
Nodes (13): buildFixture(), FIXTURE_BUNDLE_ID, FIXTURE_NAME, FIXTURE_SOURCE, fixtureLog(), fixturePath(), isFixtureBuilt(), launchFixture() (+5 more)

### Community 45 - "Benchmark Methodology"
Cohesion: 0.18
Nodes (10): nostrings benchmark README, Spend caps and resume (--budget, --run-cap, --resume), Report columns (median/p90, Wilson interval), Run record fields, Benchmark setups (nostrings, cu, ocu, codex-cu, agent-desktop, peekaboo), Pilot benchmark results (2026-10-28), v2 results caveats notes, v2 benchmark results (144 runs, 2026-11-03) (+2 more)

### Community 46 - "Agent Attachment and Approvals"
Cohesion: 0.19
Nodes (13): Attaching nostrings to an agent, Approval prompts and allowlist, nostrings run CLI for agents without MCP, nostrings MCP server (js, js_reset tools), Approval and stopping, Backend enforces approval policy, CLI reference, Approval modes (ask, allowlist, allow-all) (+5 more)

### Community 48 - "Release Workflow Config"
Cohesion: 0.17
Nodes (11): concurrency, cancel-in-progress, group, env, MCP_PUBLISHER_VERSION, TAG, needs, runs-on (+3 more)

### Community 51 - "API Reads and Coordinates"
Cohesion: 0.20
Nodes (9): Bench Fixture app (BenchFixture.swift), Benchmark tasks (calculator, form, canvas, remote-desktop, etc.), App handle (click, typeText, pressKey, scroll, drag), Image-pixel coordinate space, find, expect, scrollTo helpers, getAXState accessibility tree read with diffing, Known limits (pop-up menus, hover, panels, one-node trees), app.ocr for screens the tree cannot describe (+1 more)

### Community 52 - "Roadmap and macOS Reads"
Cohesion: 0.22
Nodes (10): AX text reads and diffs, Per-window image pixel coordinate space, macOS backend (Nostrings Helper), Self-signed certificate for stable grants, Recipe: OCR then click for remote desktops and canvases, Roadmap doc, Planned Linux backend (AT-SPI), Prebuilt notarized helper (+2 more)

### Community 53 - "Fake Backend"
Cohesion: 0.22
Nodes (6): APP, app(), Coded, methods, NODES, WINDOW

### Community 54 - "MCP Registry Manifest"
Cohesion: 0.20
Nodes (9): description, name, packages, repository, source, url, $schema, title (+1 more)

### Community 55 - "Android API Docs"
Cohesion: 0.22
Nodes (9): Android benchmark tasks, Android phones and emulators attach, nostrings API reference, Android support (hidden screens, ui.device), Android hidden screen (private display per app), macOS menus, windows, files, clipboard, whole-Mac APIs, Persistent JavaScript session, Saved scripts (ui.scripts) (+1 more)

### Community 56 - "Safety and Security Model"
Cohesion: 0.25
Nodes (6): Action log (actions.log), Approval and safety model, Kernel and protocol changes for multi-backend, Lock-screen bypass finding, M6: system surfaces (ui.system), Recipe: handle a Stopped result

### Community 57 - "Release Permissions"
Cohesion: 0.25
Nodes (9): permissions, mcp-registry, needs, permissions, runs-on, permissions, contents, id-token (+1 more)

### Community 58 - "Approval Prompts"
Cohesion: 0.33
Nodes (8): ASK_FIRST, authorizeLocked(), coded(), defaultPrompt(), escapeAppleScript(), execFileAsync, matches(), trackPrompt()

### Community 59 - "Beads Config"
Cohesion: 0.25
Nodes (7): actor, export, auto, git-add, path, sync, remote

### Community 60 - "Backend Protocol"
Cohesion: 0.29
Nodes (8): Background input routes and focus restore, Backend protocol, Background input mode and focus watch, nostrings conformance check, Backend error codes, test/fake-backend.mjs reference backend, JSON-lines request/reply protocol, Backend method table (axTree, click, screenshot, ...)

### Community 61 - "Persistent Session Design"
Cohesion: 0.25
Nodes (5): Design doc, Cell rewriting for persistence (acorn), Saved scripts, Recipe: Calculator batched step, Recipe: define a helper once

### Community 62 - "Testing and Recipes"
Cohesion: 0.25
Nodes (8): Background input delivery (SkyLight), M3: menus and pop-ups, Recipes doc, Recipe: force foreground route, Testing doc, Backend conformance check, Smoke test (Calculator, --full), Unit tests (test/unit.test.mjs)

### Community 63 - "macOS Plan"
Cohesion: 0.29
Nodes (8): Focus guard, Android parity map, macOS plan, macOS capability matrix, M2: Chromium and Electron accessibility, macOS OS limits, macOS capability test (smoke --macos), Nostrings Fixture (macOS)

### Community 64 - "Android Testing"
Cohesion: 0.32
Nodes (8): Per-phone broker for shared server, Android test and benchmark strategy, Virtual-display (hidden screen) sessions, Android fixture app, Android smoke test, Android support matrix, Android emulator CI workflow, Two sessions on one phone check

### Community 65 - "Release Triggers"
Cohesion: 0.25
Nodes (8): tag, on, push, workflow_dispatch, tags, description, required, inputs

### Community 67 - "Release Versioning"
Cohesion: 0.36
Nodes (7): changelogSection(), [command, arg], file(), places, read(), root, write()

### Community 68 - "Android Plan"
Cohesion: 0.38
Nodes (6): Android plan, Android alternatives considered, Gate B: shell accessibility connection, Phase 7 decisions (intents, AppFunctions, Shizuku, work profile), Android risk register, Android Phase 0 spike results

### Community 70 - "Issue Template Config"
Cohesion: 0.33
Nodes (5): blank_issues_enabled, contact_links, about, name, url

### Community 71 - "Release Verify Matrix"
Cohesion: 0.33
Nodes (6): verify, os, fail-fast, matrix, runs-on, strategy

### Community 72 - "Release Env"
Cohesion: 0.40
Nodes (5): ANDROID_BUILD_TOOLS, ANDROID_PLATFORM, GH_TOKEN, NODE_AUTH_TOKEN, env

### Community 73 - "Approved Issue Import"
Cohesion: 0.70
Nodes (4): main(), note(), reason(), run()

### Community 74 - "Benchmark Results"
Cohesion: 0.67
Nodes (4): glovebox after benchmark fixes (2026-10-30), Pass rate 32/35 to 35/35 after fixes, Baseline benchmark results (105 runs, 2026-10-28), finder-rename failures (glovebox 2/5)

### Community 75 - "Session Script"
Cohesion: 0.83
Nodes (3): publish(), run(), session.sh script

### Community 76 - "Android Virtual Display Spike"
Cohesion: 0.50
Nodes (4): Gate A: virtual display route, UiAutomation getWindowsOnAllDisplays read, Q3 app pass rate on virtual display, STEAL_TOP_FOCUS_DISABLED display flag

### Community 77 - "macOS OCR"
Cohesion: 0.50
Nodes (3): Foundation, ImageIO, Vision

### Community 81 - "Release npm Job"
Cohesion: 0.67
Nodes (3): npm, needs, runs-on

## Knowledge Gaps
- **69 isolated node(s):** `.isFlipped`, `.isFlipped`, `.acceptsFirstResponder`, `.confirmRect`, `.canBecomeKey` (+64 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 502 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **30 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `App` connect `Cell API (ui, App)` to `Backend Conformance Tests`?**
  _High betweenness centrality (0.046) - this node is a cross-community bridge._
- **What connects `.isFlipped`, `.isFlipped`, `.acceptsFirstResponder` to the rest of the system?**
  _69 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Cell API (ui, App)` be split into smaller, more focused modules?**
  _Cohesion score 0.05229610314356077 - nodes in this community are weakly interconnected._
- **Why does `report()` connect `Fixture Main Controller` to `Fixture Hover Label`, `Fixture SwiftUI Window`, `Fixture Menus and Controls`, `macOS Background Route`, `Fixture Drop Target`, `Fixture WebKit Bridge`, `Fixture Canvas`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `Bench Fixture App` be split into smaller, more focused modules?**
  _Cohesion score 0.057971014492753624 - nodes in this community are weakly interconnected._
- **Why does `Broker` connect `Broker and Action Log` to `Backend Conformance Tests`, `Bench Oracle Session`, `Process Isolation`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Should `Broker and Action Log` be split into smaller, more focused modules?**
  _Cohesion score 0.06820119352088662 - nodes in this community are weakly interconnected._