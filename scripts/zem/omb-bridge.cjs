// Oz Lab ↔ OpenMausBot bridge, mounted by zem-web.js (copied next to it) under /zem/omb/*.
//
// The browser never holds an OpenMausBot credential. The person pastes a one-time pairing code
// from OpenMausBot (Settings → Devices → Add a phone) into Oz Lab's settings; this bridge trades
// it on the OpenMausBot server for a session token and keeps that token in a file only this user
// can read (ZEM_OMB_TOKEN_FILE, outside any repo). Every later call is made from here, over
// loopback, with that token.
//
// Who may call: the request must come through `tailscale serve` from a tailnet login listed in
// ZEM_OMB_LOGINS (Tailscale sets Tailscale-User-Login and strips any the client sent), carry the
// X-Zem-Omb header (so a cross-site page cannot send a simple request), and come from this
// page's own origin, the T3 Code desktop app, or an origin in ZEM_OMB_ORIGINS. With
// ZEM_OMB_LOGINS unset the bridge answers 503: it is off until the host opts in.
//
// On top of that, every request must carry a live T3 session for this environment: its cookie (or
// bearer token) is checked against the T3 server's own /api/auth/session over loopback, and the
// session must hold orchestration:operate. A tailnet login alone is not enough. Nothing here logs
// a message body, a file name or a credential.
//
// The T3 Code desktop app has no cookie for this address. It pairs with a one-time code instead
// (see omb-devices.cjs and zem-devices.cjs) and sends the token it gets as X-Zem-Omb-Token. That
// token reaches the chat routes only, and only from the tailnet login and origins above.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const devices = require("./omb-devices.cjs");

const MAX_BODY = 64 * 1024;
const MAX_TEXT = 20_000;
// The exact origins the T3 Code desktop app serves its pages from (apps/desktop ElectronProtocol).
const DESKTOP_ORIGINS = ["t3code://app", "t3code-dev://app"];
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_ATTACHMENTS = 6;
// Only tags the bridge writes from its own uploads may reach the bot. Text is normalized first,
// so spaced, zero-width, fullwidth or entity-encoded spellings of the tag are refused too.
const FORGED_TAG = /<\s*\/?\s*attached[\s_-]*(image|file)/i;
function forgedTag(text) {
  const plain = String(text)
    .normalize("NFKC")
    .replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g, "")
    .replace(/&(lt|#0*60|#x0*3c);?/gi, "<");
  return FORGED_TAG.test(plain);
}
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const SESSION_TTL_MS = 15_000;
const UPLOAD_TTL_MS = 60 * 60 * 1000;

function config(env = process.env) {
  const home = os.homedir();
  return {
    logins: (env.ZEM_OMB_LOGINS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    origins: (env.ZEM_OMB_ORIGINS || "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
    // Dev only: lets a request from this machine skip the tailnet login. Never set it on a host
    // that tailscale serve (or any proxy) forwards to.
    allowLoopback: env.ZEM_OMB_ALLOW_LOOPBACK === "1",
    tokenFile: env.ZEM_OMB_TOKEN_FILE || path.join(home, ".config", "oz-lab", "omb-token"),
    mapFile: env.ZEM_OMB_MAP_FILE || path.join(home, ".config", "oz-lab", "omb-threads.json"),
    listenFile: env.ZEM_OMB_LISTEN_FILE || path.join(home, ".openmausbot", "listen-url.json"),
    baseUrl: (env.ZEM_OMB_URL || "").replace(/\/+$/, ""),
    webUrl: (env.ZEM_OMB_WEB || "").replace(/\/+$/, ""),
    botId: env.ZEM_OMB_BOT || "",
    devicesFile: devices.devicesFile(env),
    t3Url: (
      env.ZEM_T3_URL || `http://${env.T3_HOST || "127.0.0.1"}:${env.T3_PORT || 3773}`
    ).replace(/\/+$/, ""),
  };
}

/** Where the OpenMausBot server listens: ZEM_OMB_URL, else the port the app recorded. */
function ombBase(cfg) {
  if (cfg.baseUrl) return cfg.baseUrl;
  try {
    const url = JSON.parse(fs.readFileSync(cfg.listenFile, "utf8")).url;
    const parsed = new URL(url);
    if (["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)) return parsed.origin;
  } catch {}
  return "http://127.0.0.1:8799";
}

function readToken(cfg) {
  try {
    const t = fs.readFileSync(cfg.tokenFile, "utf8").trim();
    return t.startsWith("omb_sess_") ? t : null;
  } catch {
    return null;
  }
}

function writeToken(cfg, token) {
  fs.mkdirSync(path.dirname(cfg.tokenFile), { recursive: true, mode: 0o700 });
  const tmp = `${cfg.tokenFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, token + "\n", { mode: 0o600 });
  fs.renameSync(tmp, cfg.tokenFile);
}

/** The origin a same-origin page would have, from the Host tailscale serve forwarded. */
function selfOrigin(req) {
  const host = req.headers.host || "";
  return host ? `https://${host}` : "";
}

function originAllowed(cfg, req, origin) {
  if (!origin) return true; // same-origin GET without Origin; X-Zem-Omb still required
  if (DESKTOP_ORIGINS.includes(origin)) return true;
  if (origin === selfOrigin(req)) return true;
  return cfg.origins.includes(origin);
}

/** null when allowed, else [status, message]. */
function refuse(cfg, req) {
  if (cfg.logins.length === 0 && !cfg.allowLoopback) {
    return [503, "The OpenMausBot bridge is off on this server (ZEM_OMB_LOGINS is not set)."];
  }
  const origin = req.headers.origin;
  if (!originAllowed(cfg, req, origin)) return [403, "This page's origin may not use the bridge."];
  let pathname = "";
  try {
    pathname = new URL(req.url, "http://x").pathname;
  } catch {}
  const isPicture = req.method === "GET" && /^\/zem\/omb\/attachment\/[\w.-]+$/.test(pathname);
  if (req.method !== "OPTIONS" && !isPicture && req.headers["x-zem-omb"] !== "1") {
    return [400, "Missing X-Zem-Omb header."];
  }
  if (req.method === "OPTIONS") return null;
  const remote = req.socket && req.socket.remoteAddress;
  const loopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  // tailscale serve connects from loopback; a header from any other peer is not Tailscale's.
  const login = loopback ? String(req.headers["tailscale-user-login"] || "").toLowerCase() : "";
  if (login)
    return cfg.logins.includes(login) ? null : [403, "This tailnet login may not use the bridge."];
  const forwarded = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "forwarded"].some(
    (h) => req.headers[h] !== undefined,
  );
  if (cfg.allowLoopback && loopback && !forwarded) return null;
  return [403, "Open Oz Lab through the tailnet address to use the bridge."];
}

function corsHeaders(cfg, req) {
  const origin = req.headers.origin;
  const headers = {
    "access-control-allow-methods": "GET, POST, DELETE",
    "access-control-allow-headers": "content-type, x-zem-omb, x-zem-omb-token",
    "access-control-max-age": "600",
    vary: "Origin",
  };
  // Only an allowed origin is echoed, never "*", and credentials are not allowed. The desktop app
  // can send its preflight without an Origin, so that one gets the production desktop origin.
  if (origin && originAllowed(cfg, req, origin)) headers["access-control-allow-origin"] = origin;
  else if (!origin && req.method === "OPTIONS")
    headers["access-control-allow-origin"] = DESKTOP_ORIGINS[0];
  return headers;
}

function reply(res, req, status, body) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...corsHeaders(req.zemCfg || { logins: [], origins: [] }, req),
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Body too large."), { status: 413, expose: true }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Body is not JSON."), { status: 400, expose: true }));
      }
    });
    req.on("error", reject);
  });
}

/** A T3 session for this environment, checked against the T3 server itself (cached for seconds). */
const sessionCache = new Map();
async function t3SessionOk(cfg, req, fetchImpl) {
  const cookie = req.headers.cookie ? String(req.headers.cookie) : "";
  const authorization = req.headers["authorization"] ? String(req.headers["authorization"]) : "";
  // A DPoP proof is bound to the URL it was made for, so it cannot be replayed from here.
  if ((!cookie && !authorization) || req.headers.dpop || /^dpop\s/i.test(authorization))
    return false;
  const key = crypto
    .createHash("sha256")
    .update(cookie + "\n" + authorization)
    .digest("hex");
  const hit = sessionCache.get(key);
  if (hit && hit > Date.now()) return true;
  sessionCache.delete(key);
  try {
    const res = await fetchImpl(cfg.t3Url + "/api/auth/session", {
      headers: { ...(cookie ? { cookie } : {}), ...(authorization ? { authorization } : {}) },
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (!res.ok) return false;
    const state = await res.json();
    const ok =
      state &&
      state.authenticated === true &&
      Array.isArray(state.scopes) &&
      state.scopes.includes("orchestration:operate");
    if (ok) {
      if (sessionCache.size > 200) sessionCache.clear();
      sessionCache.set(key, Date.now() + SESSION_TTL_MS);
    }
    return ok === true;
  } catch {
    return false;
  }
}

/** Files this bridge put on the OpenMausBot server, so a send can only name those. */
const uploads = new Map();
function noteUpload(file) {
  const now = Date.now();
  for (const [path, entry] of uploads) if (entry.until < now) uploads.delete(path);
  uploads.set(file.path, { ...file, until: now + UPLOAD_TTL_MS });
}

/** Picture names this bridge showed or stored, so /attachment serves nothing else. */
const pictures = new Set();
function notePicture(name) {
  if (pictures.size > 2000) pictures.clear();
  pictures.add(name);
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("File is too large."), { status: 413, expose: true }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** A name safe to put inside an attachment tag and show back. */
function cleanName(raw, fallback) {
  const name = String(raw || "")
    .replace(/[\u0000-\u001f"<>\\/]/g, "")
    .trim()
    .slice(0, 120);
  return !name || /^\.+$/.test(name) ? fallback : name;
}

async function omb(
  cfg,
  route,
  { method = "GET", body, raw, headers: extra, token, fetchImpl = fetch } = {},
) {
  const headers = { "content-type": "application/json", ...extra };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetchImpl(ombBase(cfg) + route, {
    method,
    headers,
    body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    throw Object.assign(new Error(`OpenMausBot answered ${res.status}`), {
      status: res.status === 401 ? 401 : 502,
      upstream: res.status,
    });
  }
  return data;
}

function readMap(cfg) {
  try {
    const data = JSON.parse(fs.readFileSync(cfg.mapFile, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function remember(cfg, threadKey, threadId) {
  const map = readMap(cfg);
  map[threadKey] = threadId;
  fs.mkdirSync(path.dirname(cfg.mapFile), { recursive: true, mode: 0o700 });
  const tmp = `${cfg.mapFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(map), { mode: 0o600 });
  fs.renameSync(tmp, cfg.mapFile);
}

/** One OpenMausBot conversation per T3 thread; the send id makes a retried create land on it. */
function conversationKey(threadKey) {
  return (
    "oz-lab-" + crypto.createHash("sha256").update(String(threadKey)).digest("hex").slice(0, 40)
  );
}

function stateOf(bot) {
  const activity = String(bot.activity || "");
  if (/fail|stall|error/i.test(activity)) return "stuck";
  if (bot.busy || activity === "working") return "working";
  if (bot.waitingForTeammates) return "waiting";
  if (bot.unread) return "done";
  return "idle";
}

/** Only what the panel shows; standing instructions, memory and settings never leave. */
function projectBot(bot) {
  return {
    id: String(bot.id),
    name: String(bot.name || ""),
    title: bot.title ? String(bot.title) : null,
    color: bot.color ? String(bot.color) : null,
    body: bot.mascotBody ? String(bot.mascotBody) : null,
    chiefOfStaff: bot.chiefOfStaff === true,
    state: stateOf(bot),
  };
}

function projectMessage(m) {
  for (const a of Array.isArray(m.attachments) ? m.attachments : [])
    if (a && a.kind === "image" && typeof a.path === "string") notePicture(path.basename(a.path));
  return {
    id: String(m.id),
    at: m.at ?? null,
    role: m.role === "user" ? "user" : "bot",
    text: typeof m.text === "string" ? m.text : "",
    queued: m.queued === true,
    attachments: (Array.isArray(m.attachments) ? m.attachments : [])
      .filter((a) => a && typeof a === "object")
      .slice(0, 12)
      .map((a) => ({
        id: String(a.id || ""),
        kind: a.kind === "image" || a.kind === "audio" ? a.kind : "file",
        name: cleanName(a.name, "file"),
        // Only the stored file's own name leaves, so an image can be fetched back through /attachment.
        image: a.kind === "image" && typeof a.path === "string" ? path.basename(a.path) : null,
      })),
  };
}

/** Chat lines only: tool steps, screens and cards stay in OpenMausBot. */
function chatMessages(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((m) => m && typeof m === "object" && !m.tool && m.kind !== "screen")
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant" || m.role === "bot") &&
        (m.text || (Array.isArray(m.attachments) && m.attachments.length > 0)),
    )
    .map(projectMessage);
}

function openUrl(cfg, botId, threadId) {
  if (!cfg.webUrl) return null;
  const url = new URL(cfg.webUrl + "/");
  url.searchParams.set("thread", threadId);
  url.searchParams.set("bot", botId);
  return url.href;
}

async function chiefOfStaffId(cfg, token, fetchImpl) {
  if (cfg.botId) return cfg.botId;
  const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
  const cos = (fleet && Array.isArray(fleet.bots) ? fleet.bots : []).find((b) => b.chiefOfStaff);
  if (!cos)
    throw Object.assign(new Error("No Chief of Staff bot on this server."), { status: 404, expose: true });
  return String(cos.id);
}

function needToken(cfg) {
  const token = readToken(cfg);
  if (!token)
    throw Object.assign(new Error("Not paired yet."), { status: 409, code: "not_paired", expose: true });
  return token;
}

/** Posts a line to the Chief of Staff's own conversation (the pairing code goes out this way). */
async function postToCos(cfg, text, fetchImpl = fetch) {
  const token = needToken(cfg);
  const botId = await chiefOfStaffId(cfg, token, fetchImpl);
  const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
  const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
  const threadId =
    bot && typeof bot.threadId === "string" && ID.test(bot.threadId) ? bot.threadId : null;
  if (!threadId) throw new Error("The Chief of Staff has no conversation yet.");
  await omb(cfg, `/api/bots/${encodeURIComponent(botId)}/messages`, {
    method: "POST",
    body: { text, threadId },
    token,
    fetchImpl,
  });
}

/** Handles /zem/omb/*; returns false for any other path. */
async function handle(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  const { pathname, searchParams } = new URL(req.url, "http://x");
  if (pathname !== "/zem/omb" && !pathname.startsWith("/zem/omb/")) return false;
  const cfg = config(env);
  req.zemCfg = cfg;
  const refused = refuse(cfg, req);
  if (refused) {
    reply(res, req, refused[0], { error: refused[1] });
    return true;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(cfg, req));
    res.end();
    return true;
  }
  const route = pathname.slice("/zem/omb".length) || "/";
  if (route === "/device/pair" && req.method === "POST") {
    // Open to anyone past the checks above, because the app has no session yet; the one-time
    // code is the credential, and wrong tries lock redeeming for a while.
    const body = await readBody(req).catch(() => ({}));
    const result = devices.redeem(cfg.devicesFile, body.code, body.label);
    if (result.ok) return (reply(res, req, 200, { token: result.token }), true);
    return result.reason === "locked"
      ? (reply(res, req, 429, { error: "Too many wrong codes. Try again later.", code: "locked" }),
        true)
      : (reply(res, req, 400, { error: "That code is wrong or has expired.", code: "bad_code" }),
        true);
  }
  if (req.headers["x-zem-omb-token"] !== undefined) {
    if (!devices.verify(cfg.devicesFile, String(req.headers["x-zem-omb-token"]))) {
      reply(res, req, 401, { error: "This device is no longer paired.", code: "bad_device" });
      return true;
    }
    const chatOnly =
      (route === "/health" && req.method === "GET") ||
      (route === "/cos" && (req.method === "GET" || req.method === "POST")) ||
      (route === "/upload" && req.method === "POST") ||
      (route.startsWith("/attachment/") && req.method === "GET");
    if (!chatOnly) {
      reply(res, req, 403, { error: "This device may only use the chat.", code: "device_scope" });
      return true;
    }
  } else if (!(await t3SessionOk(cfg, req, fetchImpl))) {
    reply(res, req, 401, { error: "Sign in to this Oz Lab address first.", code: "no_session" });
    return true;
  }
  try {
    if (route === "/health" && req.method === "GET") {
      return (reply(res, req, 200, { service: "zem-omb", paired: readToken(cfg) !== null }), true);
    }
    if (route === "/pair" && req.method === "POST") {
      const body = await readBody(req);
      const code = String(body.code || "")
        .replace(/[\s-]+/g, "")
        .toUpperCase();
      if (!/^[A-Z0-9]{6,40}$/.test(code)) {
        return (reply(res, req, 400, { error: "Paste the pairing code from OpenMausBot." }), true);
      }
      // OpenMausBot shows the code grouped with dashes; send it back the way the docs do.
      const data = await omb(cfg, "/api/auth/pair", {
        method: "POST",
        body: { code: String(body.code).replace(/\s+/g, ""), label: "Oz Lab (T3 Code)" },
        fetchImpl,
      });
      const token = data && (data.token || (data.session && data.session.token));
      if (typeof token !== "string" || !token.startsWith("omb_sess_")) {
        throw Object.assign(new Error("OpenMausBot did not return a session."), { status: 502, expose: true });
      }
      writeToken(cfg, token);
      return (reply(res, req, 200, { paired: true }), true);
    }
    if (route === "/pair" && req.method === "DELETE") {
      try {
        fs.unlinkSync(cfg.tokenFile);
      } catch {}
      return (reply(res, req, 200, { paired: false }), true);
    }
    if (route === "/fleet" && req.method === "GET") {
      const token = needToken(cfg);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bots = (fleet && Array.isArray(fleet.bots) ? fleet.bots : [])
        .filter((b) => !b.hidden)
        .map(projectBot);
      return (reply(res, req, 200, { bots }), true);
    }
    if (route === "/chat" && req.method === "GET") {
      const token = needToken(cfg);
      const threadKey = searchParams.get("thread") || "";
      if (!threadKey) return (reply(res, req, 400, { error: "thread is required" }), true);
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const known = readMap(cfg)[threadKey];
      const task = bot && known && (bot.tasks || []).find((t) => t.threadId === known);
      if (!task) {
        return (
          reply(res, req, 200, {
            bot: bot ? projectBot(bot) : null,
            threadId: null,
            messages: [],
            working: false,
            openUrl: null,
          }),
          true
        );
      }
      const page = await omb(
        cfg,
        `/api/threads/${encodeURIComponent(task.threadId)}/messages?limit=60`,
        { token, fetchImpl },
      );
      const working = task.busy === true || task.activity === "working" || task.working === true;
      return (
        reply(res, req, 200, {
          bot: projectBot(bot),
          threadId: task.threadId,
          messages: chatMessages(page && page.messages),
          working,
          waiting: task.waitingForTeammates === true,
          openUrl: openUrl(cfg, botId, task.threadId),
        }),
        true
      );
    }
    if (route === "/chat" && req.method === "POST") {
      const token = needToken(cfg);
      const body = await readBody(req);
      const threadKey = String(body.thread || "");
      const text = String(body.text || "").trim();
      const title = String(body.title || "")
        .trim()
        .slice(0, 60);
      if (!threadKey || !text) {
        return (reply(res, req, 400, { error: "thread and text are required" }), true);
      }
      if (text.length > MAX_TEXT)
        return (reply(res, req, 413, { error: "Message is too long." }), true);
      if (forgedTag(text) || forgedTag(title))
        return (reply(res, req, 400, { error: "That message cannot be sent." }), true);
      const sendId =
        typeof body.sendId === "string" && ID.test(body.sendId) ? body.sendId : undefined;
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const known = readMap(cfg)[threadKey];
      let threadId =
        bot && known && (bot.tasks || []).some((t) => t.threadId === known) ? known : null;
      if (!threadId) {
        const made = await omb(cfg, `/api/bots/${encodeURIComponent(botId)}/tasks`, {
          method: "POST",
          body: {
            title: `Oz Lab · ${title || "T3 thread"}`.slice(0, 80),
            sendId: conversationKey(threadKey),
          },
          token,
          fetchImpl,
        });
        threadId = made && made.task && made.task.threadId;
        if (typeof threadId !== "string" || !ID.test(threadId)) {
          throw Object.assign(new Error("OpenMausBot did not return a conversation."), {
            status: 502,
            expose: true,
          });
        }
        remember(cfg, threadKey, threadId);
      }
      const receipt = await omb(cfg, `/api/bots/${encodeURIComponent(botId)}/messages`, {
        method: "POST",
        body: { text, threadId, ...(sendId ? { sendId } : {}) },
        token,
        fetchImpl,
      });
      return (
        reply(res, req, 200, {
          threadId,
          queued: !!(receipt && receipt.queued),
          openUrl: openUrl(cfg, botId, threadId),
        }),
        true
      );
    }
    if (route === "/cos" && req.method === "GET") {
      // The Chief of Staff's own conversation: the same one OpenMausBot shows, not a copy.
      const token = needToken(cfg);
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const threadId =
        bot && typeof bot.threadId === "string" && ID.test(bot.threadId) ? bot.threadId : null;
      if (!bot || !threadId) {
        throw Object.assign(new Error("The Chief of Staff has no conversation yet."), {
          status: 404,
          expose: true,
        });
      }
      const page = await omb(
        cfg,
        `/api/threads/${encodeURIComponent(threadId)}/messages?limit=60`,
        {
          token,
          fetchImpl,
        },
      );
      const state = stateOf(bot);
      return (
        reply(res, req, 200, {
          bot: projectBot(bot),
          threadId,
          messages: chatMessages(page && page.messages),
          working: state === "working",
          waiting: state === "waiting",
          openUrl: openUrl(cfg, botId, threadId),
        }),
        true
      );
    }
    if (route === "/cos" && req.method === "POST") {
      const token = needToken(cfg);
      const body = await readBody(req);
      const text = String(body.text || "").trim();
      if (forgedTag(text))
        return (reply(res, req, 400, { error: "That message cannot be sent." }), true);
      const sendId =
        typeof body.sendId === "string" && ID.test(body.sendId) ? body.sendId : undefined;
      const asked = Array.isArray(body.attachments) ? body.attachments : [];
      if (asked.length > MAX_ATTACHMENTS)
        return (reply(res, req, 400, { error: "Too many files." }), true);
      const tags = [];
      for (const item of asked) {
        const known = item && typeof item.path === "string" ? uploads.get(item.path) : undefined;
        if (!known || known.until < Date.now()) {
          return (
            reply(res, req, 400, { error: "Attach files again; one is no longer available." }), true
          );
        }
        tags.push(
          `<${known.kind === "image" ? "attached-image" : "attached-file"} path="${known.path.replace(/"/g, "")}" name="${known.name}" />`,
        );
      }
      if (!text && tags.length === 0)
        return (reply(res, req, 400, { error: "text is required" }), true);
      const full = [text, ...tags].filter(Boolean).join("\n");
      if (full.length > MAX_TEXT)
        return (reply(res, req, 413, { error: "Message is too long." }), true);
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const threadId =
        bot && typeof bot.threadId === "string" && ID.test(bot.threadId) ? bot.threadId : null;
      if (!threadId) {
        throw Object.assign(new Error("The Chief of Staff has no conversation yet."), {
          status: 404,
          expose: true,
        });
      }
      const receipt = await omb(cfg, `/api/bots/${encodeURIComponent(botId)}/messages`, {
        method: "POST",
        body: { text: full, threadId, ...(sendId ? { sendId } : {}) },
        token,
        fetchImpl,
      });
      return (reply(res, req, 200, { threadId, queued: !!(receipt && receipt.queued) }), true);
    }
    if (route === "/upload" && req.method === "POST") {
      const token = needToken(cfg);
      const kind = searchParams.get("kind") === "image" ? "image" : "file";
      const type = String(req.headers["content-type"] || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (kind === "image" && !IMAGE_TYPES.has(type)) {
        return (reply(res, req, 415, { error: "Pictures must be PNG, JPEG, WebP or GIF." }), true);
      }
      const declared = Number(req.headers["content-length"] || 0);
      if (declared > MAX_UPLOAD)
        return (reply(res, req, 413, { error: "File is too large." }), true);
      const bytes = await readRaw(req, MAX_UPLOAD);
      if (bytes.length === 0) return (reply(res, req, 400, { error: "Empty file." }), true);
      const name = cleanName(searchParams.get("name"), kind === "image" ? "picture" : "file");
      const uploadId = "ozl" + crypto.randomBytes(12).toString("hex");
      const saved =
        kind === "image"
          ? await omb(cfg, `/api/attachments?uploadId=${uploadId}`, {
              method: "POST",
              raw: bytes,
              headers: { "content-type": type },
              token,
              fetchImpl,
            })
          : await omb(cfg, `/api/files?name=${encodeURIComponent(name)}&uploadId=${uploadId}`, {
              method: "POST",
              raw: bytes,
              headers: { "content-type": type || "application/octet-stream" },
              token,
              fetchImpl,
            });
      if (!saved || typeof saved.path !== "string" || saved.path.length > 4096) {
        throw Object.assign(new Error("OpenMausBot did not keep the file."), { status: 502, expose: true });
      }
      noteUpload({ path: saved.path, kind, name });
      if (kind === "image") notePicture(path.basename(saved.path));
      return (reply(res, req, 200, { path: saved.path, kind, name, size: bytes.length }), true);
    }
    if (route.startsWith("/attachment/") && req.method === "GET") {
      const token = needToken(cfg);
      const name = route.slice("/attachment/".length);
      if (!/^[\w.-]{1,160}$/.test(name) || name.startsWith(".")) {
        return (reply(res, req, 400, { error: "Bad file name." }), true);
      }
      if (!pictures.has(name)) return (reply(res, req, 404, { error: "No such picture." }), true);
      const upstream = await fetchImpl(ombBase(cfg) + "/api/attachments/" + name, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
        redirect: "error",
      });
      const type = String(upstream.headers.get("content-type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (!upstream.ok || !IMAGE_TYPES.has(type)) {
        return (reply(res, req, 404, { error: "No such picture." }), true);
      }
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.length > MAX_UPLOAD)
        return (reply(res, req, 413, { error: "Picture is too large." }), true);
      res.writeHead(200, {
        "content-type": type,
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox",
        ...corsHeaders(cfg, req),
      });
      res.end(bytes);
      return true;
    }
    reply(res, req, 404, { error: "No such bridge route." });
  } catch (error) {
    const status = error.status || 502;
    const message =
      error.upstream === 401 || error.upstream === 403
        ? "OpenMausBot refused the saved pairing. Pair again in Settings → Labs → Oz Lab."
        : error.name === "TimeoutError"
          ? "OpenMausBot did not answer in time."
          : error.expose
            ? error.message
            : "The bridge failed.";
    reply(res, req, status === 401 ? 409 : status, {
      error: message,
      ...(error.expose && error.code
        ? { code: error.code }
        : error.upstream === 401
          ? { code: "not_paired" }
          : {}),
    });
  }
  return true;
}

module.exports = {
  handle,
  postToCos,
  config,
  conversationKey,
  stateOf,
  projectBot,
  chatMessages,
  refuse,
  reply,
  corsHeaders,
};
