// Host side of a session. Cells run in a separate no-privilege runner process
// (runner.mjs, started by isolation.mjs); this side hosts the Broker
// (broker.mjs), which holds the backends, approvals and action log and
// answers the runner's requests. The runner (and every binding in it) lives
// until reset() or the host exits. There is no idle teardown here; the CLI
// daemon applies its own idle limit.
import { Broker } from "./broker.mjs";
import { describeIsolation, startRunner } from "./isolation.mjs";
import { transformCell } from "./transform.mjs";

const ABORT_GRACE_MS = 5000;
// The longest a new session waits for the one before it to free its
// backends (Android hidden screens); see #start.
const DRAIN_WAIT_MS = 8000;

export class Session {
  constructor({ client = "An agent", imageMode = "inline", start = startRunner, brokerOptions = {} } = {}) {
    this.client = client;
    this.imageMode = imageMode;
    this.broker = null;
    this.starting = null;
    this.lastUsed = Date.now();
    this.isolation = null;
    this.#launch = start;
    this.#brokerOptions = brokerOptions;
  }

  #launch;
  #brokerOptions;
  #warn = null; // isolation warnings, shown with the first result after a start
  #previous = null; // the reset session's backends closing, which the next start waits for

  async #start() {
    // After reset() the old session's apps may still be open on a phone's
    // hidden screen until its server hears the session end; this session's
    // first getApp would find them (open_in_other_session). Wait, capped.
    await this.#drain();
    const runner = await this.#launch();
    const broker = new Broker({
      runner,
      client: this.client,
      imageMode: this.imageMode,
      ...this.#brokerOptions,
      onExit: (b) => {
        if (this.broker === b) this.broker = null;
        this.#previous = Promise.allSettled([this.#previous, b.drained]);
      },
    });
    this.broker = broker;
    this.isolation = runner.isolation;
    const warnings = runner.isolation?.warnings ?? [];
    if (warnings.length) {
      this.#warn = `nostrings warning: ${warnings.join("; ")}. Scripts are less isolated than usual (${describeIsolation(runner.isolation)}); run \`nostrings doctor\`.`;
      process.stderr.write(`${this.#warn}\n`);
    }
    return broker;
  }

  // Waits, at most DRAIN_WAIT_MS, for earlier brokers' backends to close.
  async #drain() {
    const previous = this.#previous;
    if (!previous) return;
    let timer;
    await Promise.race([previous, new Promise((r) => (timer = setTimeout(r, DRAIN_WAIT_MS)))]);
    clearTimeout(timer);
    if (this.#previous === previous) this.#previous = null;
  }

  async #broker() {
    if (this.broker && !this.broker.closed) return this.broker;
    // A broker that stopped itself (a runner line over the limit) may not
    // have reported its exit yet; wait for its backends all the same.
    if (this.broker?.closed) this.#previous = Promise.allSettled([this.#previous, this.broker.drained]);
    this.starting ??= this.#start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  async run(code, { title, timeoutMs = 120_000 } = {}) {
    this.lastUsed = Date.now();
    let transformed;
    try {
      transformed = transformCell(String(code ?? ""));
    } catch (error) {
      return { ok: false, content: [{ type: "text", text: error.name === "SyntaxError" ? error.message : `${error.name}: ${error.message}` }] };
    }
    let broker;
    try {
      broker = await this.#broker();
    } catch (error) {
      return { ok: false, content: [{ type: "text", text: error.message }] };
    }
    let timer;
    let killer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => {
        // Stop the script: the broker refuses its requests from now on, and
        // the runner is asked to stop at its next action. Kill it if it won't.
        broker.abort(`Stopped: the script ran longer than ${timeoutMs} ms.`);
        killer = setTimeout(() => {
          if (this.broker === broker) this.broker = null;
          broker.kill();
          this.#previous = Promise.allSettled([this.#previous, broker.drained]);
          resolve({
            ok: false,
            content: [{ type: "text", text: `The script ran longer than ${timeoutMs} ms and did not stop, so the session was restarted. Bindings were lost.` }],
          });
        }, ABORT_GRACE_MS);
      }, timeoutMs);
    });
    try {
      const result = await Promise.race([broker.eval(transformed, { title, source: String(code ?? "") }), timeout]);
      if (this.#warn) {
        result.content = [{ type: "text", text: this.#warn }, ...(result.content ?? [])];
        this.#warn = null;
      }
      return result;
    } finally {
      clearTimeout(timer);
      clearTimeout(killer);
      this.lastUsed = Date.now();
    }
  }

  reset() {
    const broker = this.broker;
    this.broker = null;
    const drains = [];
    if (broker) {
      broker.kill("SIGTERM");
      drains.push(broker.drained);
    }
    // A runner still starting is ended as soon as it is up.
    if (this.starting) {
      drains.push(
        this.starting.then(
          (started) => {
            if (this.broker === started) this.broker = null;
            started.kill("SIGTERM");
            return started.drained;
          },
          () => {},
        ),
      );
    }
    if (drains.length) this.#previous = Promise.allSettled([this.#previous, ...drains]);
    // Settles once the old session's backends are closed (capped), for a
    // caller that drops this Session and starts another (the CLI daemon).
    return this.#drain();
  }

  close() {
    return this.reset();
  }
}
