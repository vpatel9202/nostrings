// App leases: one nostrings session acts in an app at a time.
//
// Sessions run in separate processes (one MCP server per agent, several CLI
// sessions in the daemon), so a lease is a small file under
// ~/.nostrings/leases, one per app. A session takes the lease with its first
// action in an app and renews it with each action; it lapses `seconds` after
// the last one, when the holder's process exits, or when its session is
// reset or closed. Reads never take or check a lease: two sessions may read
// the same app, only actions are kept apart.
//
// The check is advisory and best effort, for agents that share one Mac by
// accident. Two sessions taking a lapsed lease in the same millisecond can
// both get it; the one whose file was replaced is refused at its next action.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { paths } from "./config.mjs";

export const DEFAULT_LEASE_SECONDS = 60;
// Renew at most this often: an action writes a file only if the lease is
// this much older than when it was last written.
const RENEW_EVERY_MS = 1000;

function coded(message, code, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

// Whether a process is still running. EPERM means it is, under another user.
export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

export class Leases {
  #dir;
  #client;
  #id;
  #now;
  #alive;
  #held = new Map(); // key -> {file, writtenAt}

  constructor({ client = "An agent", dir = path.join(paths.home, "leases"), now = () => Date.now(), alive = processAlive } = {}) {
    this.#dir = dir;
    this.#client = String(client).slice(0, 120);
    this.#id = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
    this.#now = now;
    this.#alive = alive;
  }

  get id() {
    return this.#id;
  }

  #file(key) {
    return path.join(this.#dir, `${crypto.createHash("sha256").update(key).digest("hex").slice(0, 32)}.json`);
  }

  #read(file) {
    try {
      const lease = JSON.parse(fs.readFileSync(file, "utf8"));
      return lease && typeof lease === "object" ? lease : null;
    } catch (error) {
      // Missing, or half-written by a crash: either way nobody holds it.
      return error.code === "ENOENT" ? undefined : null;
    }
  }

  #live(lease) {
    return Boolean(lease) && lease.holder !== this.#id && Number(lease.until) > this.#now() && this.#alive(Number(lease.pid));
  }

  // Takes or renews the lease on `key` ("mac:com.apple.calculator") for
  // `seconds`, or throws app_in_use naming the session that holds it. `name`
  // is how the error names the app. seconds 0 turns leases off. Returns
  // true if this call took a lease the session did not hold.
  acquire(key, { seconds = DEFAULT_LEASE_SECONDS, name = key, force = false } = {}) {
    if (!(seconds > 0)) return false;
    const now = this.#now();
    const file = this.#file(key);
    const mine = this.#held.get(key);
    // A lease written moments ago is still ours unless someone took it over,
    // which they can only do once it has lapsed.
    if (!force && mine && now - mine.writtenAt < Math.min(RENEW_EVERY_MS, seconds * 500)) return false;
    const current = this.#read(file);
    if (this.#live(current)) {
      this.#held.delete(key);
      const freeIn = Math.max(1, Math.ceil((Number(current.until) - now) / 1000));
      const since = Math.max(0, Math.round((now - Number(current.since)) / 1000));
      throw coded(
        `Refused: another nostrings session (${current.client || "an agent"}, process ${current.pid}) is acting in ${name}. ` +
          `It has held the app for ${since} s; its lease ends ${current.seconds ?? "?"} s after its last action, ${freeIn} s from now unless it acts again. Nothing was sent.`,
        "app_in_use",
        { holder: { client: current.client ?? null, pid: current.pid ?? null }, retryAfterMs: freeIn * 1000 },
      );
    }
    const lease = {
      key,
      holder: this.#id,
      pid: process.pid,
      client: this.#client,
      since: current?.holder === this.#id && Number.isFinite(current.since) ? current.since : now,
      until: now + seconds * 1000,
      seconds,
    };
    fs.mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${this.#id}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(lease), { mode: 0o600 });
    fs.renameSync(tmp, file);
    this.#held.set(key, { file, writtenAt: now });
    return current?.holder !== this.#id;
  }

  // Gives up one lease, if this session holds it.
  release(key) {
    const mine = this.#held.get(key);
    if (!mine) return;
    this.#held.delete(key);
    if (this.#read(mine.file)?.holder === this.#id) {
      try {
        fs.unlinkSync(mine.file);
      } catch {
        // already gone
      }
    }
  }

  // The keys this session holds now.
  held() {
    return [...this.#held.keys()];
  }

  // Gives up every lease this session holds (session reset, close, exit).
  releaseAll() {
    for (const key of [...this.#held.keys()]) this.release(key);
  }
}
