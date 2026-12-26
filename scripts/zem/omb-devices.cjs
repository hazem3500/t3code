// Device tokens for the Oz Lab ↔ OpenMausBot bridge, for the T3 Code desktop app, which holds no
// cookie for the bridge's address. Someone on oz-box mints a one-time code; the app trades it for
// its own token, which reaches the chat routes and nothing else. Only SHA-256 hashes are kept in
// the file (ZEM_OMB_DEVICES_FILE, mode 0600). Nothing here logs a code or a token.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const CODE_TTL_MS = 10 * 60_000;
const MAX_PENDING = 3;
const FAIL_LIMIT = 5;
const FAIL_WINDOW_MS = 10 * 60_000;
const IDLE_MS = 30 * 24 * 3600_000;
const MAX_AGE_MS = 90 * 24 * 3600_000;
const TOUCH_EVERY_MS = 3600_000;
const TOKEN_PREFIX = "zemd_";

function devicesFile(env = process.env) {
  return (
    env.ZEM_OMB_DEVICES_FILE ||
    path.join(env.HOME || os.homedir(), ".config", "oz-lab", "omb-devices.json")
  );
}

const sha = (value) => crypto.createHash("sha256").update(String(value)).digest("hex");

function same(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function load(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      pending: Array.isArray(raw.pending) ? raw.pending : [],
      devices: Array.isArray(raw.devices) ? raw.devices : [],
      fails: raw.fails && typeof raw.fails === "object" ? raw.fails : { count: 0, since: 0 },
    };
  } catch {
    return { pending: [], devices: [], fails: { count: 0, since: 0 } };
  }
}

function save(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

const normalize = (code) =>
  String(code || "")
    .replace(/[\s-]+/g, "")
    .toUpperCase();

/** A new one-time code, valid for ten minutes. Run from oz-box only. */
function mintCode(file, now = Date.now()) {
  const state = load(file);
  state.pending = state.pending.filter((p) => p.expires > now).slice(-(MAX_PENDING - 1));
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  state.pending.push({ hash: sha(code), expires: now + CODE_TTL_MS });
  // Only someone on the host can mint, so a fresh code also clears the wrong-code lockout.
  state.fails = { count: 0, since: 0 };
  save(file, state);
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: now + CODE_TTL_MS };
}

/**
 * Trades a code for a token. Five wrong tries in ten minutes lock redeeming until the window ends,
 * whoever tries; a code works once.
 */
function redeem(file, code, label, now = Date.now()) {
  const state = load(file);
  if (now - state.fails.since > FAIL_WINDOW_MS) state.fails = { count: 0, since: now };
  if (state.fails.count >= FAIL_LIMIT) return { ok: false, reason: "locked" };
  state.pending = state.pending.filter((p) => p.expires > now);
  const hash = sha(normalize(code));
  const at = state.pending.findIndex((p) => same(p.hash, hash));
  if (at === -1) {
    if (state.fails.count === 0) state.fails.since = now;
    state.fails.count += 1;
    save(file, state);
    return { ok: false, reason: "bad" };
  }
  state.pending.splice(at, 1);
  state.fails = { count: 0, since: now };
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString("base64url");
  const id = crypto.randomBytes(4).toString("hex");
  state.devices.push({
    id,
    hash: sha(token),
    label: String(label || "T3 Code desktop")
      .replace(/[^\w .()-]/g, "")
      .slice(0, 60),
    created: now,
    lastUsed: now,
  });
  save(file, state);
  return { ok: true, token, id };
}

/** The device a token belongs to, or null (unknown, revoked, idle for 30 days or older than 90). */
function verify(file, token, now = Date.now()) {
  if (typeof token !== "string" || !token.startsWith(TOKEN_PREFIX) || token.length > 100)
    return null;
  const state = load(file);
  const hash = sha(token);
  const device = state.devices.find((d) => same(d.hash, hash));
  if (!device || now - device.lastUsed > IDLE_MS || now - device.created > MAX_AGE_MS) return null;
  if (now - device.lastUsed > TOUCH_EVERY_MS) {
    device.lastUsed = now;
    save(file, state);
  }
  return { id: device.id, label: device.label };
}

function list(file) {
  return load(file).devices.map(({ id, label, created, lastUsed }) => ({
    id,
    label,
    created,
    lastUsed,
    expires: Math.min(lastUsed + IDLE_MS, created + MAX_AGE_MS),
  }));
}

/** Revokes one device by id, or every device with "all". Returns how many went. */
function revoke(file, id) {
  const state = load(file);
  const before = state.devices.length;
  state.devices = id === "all" ? [] : state.devices.filter((d) => d.id !== id);
  if (state.devices.length !== before) save(file, state);
  return before - state.devices.length;
}

module.exports = { devicesFile, mintCode, redeem, verify, list, revoke, CODE_TTL_MS, IDLE_MS, MAX_AGE_MS };
