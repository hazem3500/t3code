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
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const MAX_BODY = 64 * 1024;
const MAX_TEXT = 20_000;
const DESKTOP_ORIGIN = /^t3code(-dev)?:\/\//;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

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
    allowLoopback: env.ZEM_OMB_ALLOW_LOOPBACK === "1",
    tokenFile: env.ZEM_OMB_TOKEN_FILE || path.join(home, ".config", "oz-lab", "omb-token"),
    mapFile: env.ZEM_OMB_MAP_FILE || path.join(home, ".config", "oz-lab", "omb-threads.json"),
    listenFile: env.ZEM_OMB_LISTEN_FILE || path.join(home, ".openmausbot", "listen-url.json"),
    baseUrl: (env.ZEM_OMB_URL || "").replace(/\/+$/, ""),
    webUrl: (env.ZEM_OMB_WEB || "").replace(/\/+$/, ""),
    botId: env.ZEM_OMB_BOT || "",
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
  const host = req.headers["x-forwarded-host"] || req.headers.host || "";
  return host ? `https://${host}` : "";
}

function originAllowed(cfg, req, origin) {
  if (!origin) return true; // same-origin GET without Origin; X-Zem-Omb still required
  if (DESKTOP_ORIGIN.test(origin)) return true;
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
  if (req.method !== "OPTIONS" && req.headers["x-zem-omb"] !== "1") {
    return [400, "Missing X-Zem-Omb header."];
  }
  if (req.method === "OPTIONS") return null;
  const login = String(req.headers["tailscale-user-login"] || "").toLowerCase();
  if (login) return cfg.logins.includes(login) ? null : [403, "This tailnet login may not use the bridge."];
  const remote = req.socket && req.socket.remoteAddress;
  const loopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  if (cfg.allowLoopback && loopback) return null;
  return [403, "Open Oz Lab through the tailnet address to use the bridge."];
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  // A browser page always sends Origin on a cross-site request, so a missing one is the T3 Code
  // desktop app (it drops Origin on its preflight) or a non-browser client: allow any origin then.
  return {
    "access-control-allow-origin": origin || "*",
    "access-control-allow-methods": "GET, POST, DELETE",
    "access-control-allow-headers": "content-type, x-zem-omb",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

function reply(res, req, status, body) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    ...corsHeaders(req),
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
        reject(Object.assign(new Error("Body too large."), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("Body is not JSON."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

async function omb(cfg, route, { method = "GET", body, token, fetchImpl = fetch } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetchImpl(ombBase(cfg) + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `OpenMausBot answered ${res.status}`;
    throw Object.assign(new Error(String(message).slice(0, 300)), {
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
  return "oz-lab-" + crypto.createHash("sha256").update(String(threadKey)).digest("hex").slice(0, 40);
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
  return {
    id: String(m.id),
    at: m.at ?? null,
    role: m.role === "user" ? "user" : "bot",
    text: typeof m.text === "string" ? m.text : "",
    queued: m.queued === true,
  };
}

/** Chat lines only: tool steps, screens and cards stay in OpenMausBot. */
function chatMessages(raw) {
  return (Array.isArray(raw) ? raw : [])
    .filter((m) => m && typeof m === "object" && !m.tool && m.kind !== "screen")
    .filter((m) => (m.role === "user" || m.role === "assistant" || m.role === "bot") && m.text)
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
  if (!cos) throw Object.assign(new Error("No Chief of Staff bot on this server."), { status: 404 });
  return String(cos.id);
}

function needToken(cfg) {
  const token = readToken(cfg);
  if (!token) throw Object.assign(new Error("Not paired yet."), { status: 409, code: "not_paired" });
  return token;
}

/** Handles /zem/omb/*; returns false for any other path. */
async function handle(req, res, { env = process.env, fetchImpl = fetch } = {}) {
  const { pathname, searchParams } = new URL(req.url, "http://x");
  if (pathname !== "/zem/omb" && !pathname.startsWith("/zem/omb/")) return false;
  const cfg = config(env);
  const refused = refuse(cfg, req);
  if (refused) {
    reply(res, req, refused[0], { error: refused[1] });
    return true;
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    res.end();
    return true;
  }
  const route = pathname.slice("/zem/omb".length) || "/";
  try {
    if (route === "/health" && req.method === "GET") {
      return reply(res, req, 200, { service: "zem-omb", paired: readToken(cfg) !== null }), true;
    }
    if (route === "/pair" && req.method === "POST") {
      const body = await readBody(req);
      const code = String(body.code || "").replace(/[\s-]+/g, "").toUpperCase();
      if (!/^[A-Z0-9]{6,40}$/.test(code)) {
        return reply(res, req, 400, { error: "Paste the pairing code from OpenMausBot." }), true;
      }
      // OpenMausBot shows the code grouped with dashes; send it back the way the docs do.
      const data = await omb(cfg, "/api/auth/pair", {
        method: "POST",
        body: { code: String(body.code).replace(/\s+/g, ""), label: "Oz Lab (T3 Code)" },
        fetchImpl,
      });
      const token = data && (data.token || (data.session && data.session.token));
      if (typeof token !== "string" || !token.startsWith("omb_sess_")) {
        throw Object.assign(new Error("OpenMausBot did not return a session."), { status: 502 });
      }
      writeToken(cfg, token);
      return reply(res, req, 200, { paired: true }), true;
    }
    if (route === "/pair" && req.method === "DELETE") {
      try {
        fs.unlinkSync(cfg.tokenFile);
      } catch {}
      return reply(res, req, 200, { paired: false }), true;
    }
    if (route === "/fleet" && req.method === "GET") {
      const token = needToken(cfg);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bots = (fleet && Array.isArray(fleet.bots) ? fleet.bots : [])
        .filter((b) => !b.hidden)
        .map(projectBot);
      return reply(res, req, 200, { bots }), true;
    }
    if (route === "/chat" && req.method === "GET") {
      const token = needToken(cfg);
      const threadKey = searchParams.get("thread") || "";
      if (!threadKey) return reply(res, req, 400, { error: "thread is required" }), true;
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const known = readMap(cfg)[threadKey];
      const task = bot && known && (bot.tasks || []).find((t) => t.threadId === known);
      if (!task) {
        return reply(res, req, 200, {
          bot: bot ? projectBot(bot) : null,
          threadId: null,
          messages: [],
          working: false,
          openUrl: null,
        }), true;
      }
      const page = await omb(
        cfg,
        `/api/threads/${encodeURIComponent(task.threadId)}/messages?limit=60`,
        { token, fetchImpl },
      );
      const working = task.busy === true || task.activity === "working" || task.working === true;
      return reply(res, req, 200, {
        bot: projectBot(bot),
        threadId: task.threadId,
        messages: chatMessages(page && page.messages),
        working,
        waiting: task.waitingForTeammates === true,
        openUrl: openUrl(cfg, botId, task.threadId),
      }), true;
    }
    if (route === "/chat" && req.method === "POST") {
      const token = needToken(cfg);
      const body = await readBody(req);
      const threadKey = String(body.thread || "");
      const text = String(body.text || "").trim();
      const title = String(body.title || "").trim().slice(0, 60);
      if (!threadKey || !text) {
        return reply(res, req, 400, { error: "thread and text are required" }), true;
      }
      if (text.length > MAX_TEXT) return reply(res, req, 413, { error: "Message is too long." }), true;
      const sendId = typeof body.sendId === "string" && ID.test(body.sendId) ? body.sendId : undefined;
      const botId = await chiefOfStaffId(cfg, token, fetchImpl);
      const fleet = await omb(cfg, "/api/bots?messages=0", { token, fetchImpl });
      const bot = (fleet.bots || []).find((b) => String(b.id) === botId);
      const known = readMap(cfg)[threadKey];
      let threadId = bot && known && (bot.tasks || []).some((t) => t.threadId === known) ? known : null;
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
          throw Object.assign(new Error("OpenMausBot did not return a conversation."), { status: 502 });
        }
        remember(cfg, threadKey, threadId);
      }
      const receipt = await omb(cfg, `/api/bots/${encodeURIComponent(botId)}/messages`, {
        method: "POST",
        body: { text, threadId, ...(sendId ? { sendId } : {}) },
        token,
        fetchImpl,
      });
      return reply(res, req, 200, {
        threadId,
        queued: !!(receipt && receipt.queued),
        openUrl: openUrl(cfg, botId, threadId),
      }), true;
    }
    reply(res, req, 404, { error: "No such bridge route." });
  } catch (error) {
    const status = error.status || 502;
    const message =
      error.upstream === 401 || error.upstream === 403
        ? "OpenMausBot refused the saved pairing. Pair again in Settings → Labs → Oz Lab."
        : error.name === "TimeoutError"
          ? "OpenMausBot did not answer in time."
          : error.message || "The bridge failed.";
    reply(res, req, status === 401 ? 409 : status, {
      error: message,
      ...(error.code ? { code: error.code } : error.upstream === 401 ? { code: "not_paired" } : {}),
    });
  }
  return true;
}

module.exports = { handle, config, conversationKey, stateOf, projectBot, chatMessages, refuse, reply, corsHeaders };
