// node --test scripts/zem/omb-bridge.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { EventEmitter } = require("events");
const bridge = require("./omb-bridge.cjs");

function tmpEnv(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omb-bridge-"));
  return {
    dir,
    env: {
      ZEM_OMB_LOGINS: "me@example.com",
      ZEM_OMB_TOKEN_FILE: path.join(dir, "token"),
      ZEM_OMB_MAP_FILE: path.join(dir, "map.json"),
      ZEM_OMB_URL: "http://127.0.0.1:9",
      ZEM_OMB_WEB: "https://omb.example.ts.net:8444",
      ZEM_T3_URL: "http://t3.test",
      ...extra,
    },
  };
}

function request(method, url, { headers = {}, body, raw, remote = "127.0.0.1" } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = {
    host: "box.example.ts.net:8448",
    "x-zem-omb": "1",
    "tailscale-user-login": "me@example.com",
    cookie: "t3_session=good",
    ...headers,
  };
  req.socket = { remoteAddress: remote };
  req.destroy = () => {};
  process.nextTick(() => {
    if (raw !== undefined) req.emit("data", raw);
    else if (body !== undefined) req.emit("data", Buffer.from(JSON.stringify(body)));
    req.emit("end");
  });
  return req;
}

function response() {
  const res = { status: 0, headers: {}, body: "", headersSent: false };
  res.writeHead = (status, headers = {}) => {
    res.status = status;
    res.headers = headers;
    res.headersSent = true;
  };
  res.end = (chunk) => {
    res.body = chunk ? String(chunk) : "";
  };
  res.json = () => JSON.parse(res.body);
  return res;
}

const COS = {
  id: "cos-1",
  name: "Chief of Staff",
  chiefOfStaff: true,
  busy: false,
  activity: "idle",
  soul: "SECRET STANDING INSTRUCTIONS",
  threadId: "main-1",
  tasks: [],
};

function fakeOmb(state) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const call = {
      path: u.pathname + u.search,
      method: init.method || "GET",
      auth: init.headers && init.headers.authorization,
      body: init.body && typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      raw: Buffer.isBuffer(init.body) ? init.body : undefined,
      type: init.headers && init.headers["content-type"],
    };
    const json = (status, data) => ({
      ok: status < 400,
      status,
      text: async () => JSON.stringify(data),
      json: async () => data,
    });
    if (u.host === "t3.test") {
      const cookie = init.headers && init.headers.cookie;
      const scopes =
        cookie === "t3_session=read" ? ["orchestration:read"] : ["orchestration:operate"];
      return json(
        200,
        cookie && cookie.startsWith("t3_session=") && cookie !== "t3_session=bad"
          ? { authenticated: true, scopes }
          : { authenticated: false },
      );
    }
    calls.push(call);
    if (call.path === "/api/auth/pair") {
      return call.body.code === "ABCD-1234"
        ? json(200, { token: "omb_sess_abc" })
        : json(400, { error: "bad code" });
    }
    if (call.auth !== "Bearer omb_sess_abc") return json(401, { error: "no" });
    if (call.path === "/api/bots?messages=0") return json(200, { bots: state.bots });
    if (call.path === "/api/bots/cos-1/tasks" && call.method === "POST") {
      const task = {
        threadId: "omb-thread-1",
        title: call.body.title,
        busy: false,
        activity: "idle",
      };
      state.bots[0].tasks.push(task);
      return json(200, { task });
    }
    if (call.path === "/api/bots/cos-1/messages" && call.method === "POST") {
      return json(200, { message: { id: "m1", at: 1 } });
    }
    if (call.path.startsWith("/api/attachments?uploadId=ozl")) {
      return json(201, {
        path: "/data/attachments/pic-1.png",
        bytes: call.raw.length,
        mime: call.type,
      });
    }
    if (call.path.startsWith("/api/files?name=")) {
      return json(201, { path: "/data/files/report.pdf", bytes: call.raw.length });
    }
    if (call.path === "/api/attachments/pic-1.png") {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/png" }),
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      };
    }
    if (call.path === "/api/attachments/evil.svg") {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/svg+xml" }),
        arrayBuffer: async () => new Uint8Array([1]).buffer,
      };
    }
    if (call.path.startsWith("/api/threads/main-1/messages")) {
      return json(200, {
        messages: [
          { id: "1", role: "user", text: "morning" },
          {
            id: "2",
            role: "bot",
            text: "",
            attachments: [
              { id: "a", kind: "image", name: "chart.png", path: "/data/attachments/pic-1.png" },
            ],
          },
          {
            id: "3",
            role: "bot",
            text: "",
            attachments: [{ id: "b", kind: "audio", name: "note.webm", path: "/x/y.webm" }],
          },
        ],
      });
    }
    if (call.path.startsWith("/api/threads/omb-thread-1/messages")) {
      return json(200, {
        messages: [
          { id: "1", role: "user", text: "hi" },
          { id: "2", role: "assistant", text: "", tool: { name: "Bash" } },
          { id: "3", role: "assistant", text: "hello" },
          { id: "4", role: "assistant", kind: "screen", text: "x" },
        ],
      });
    }
    return json(404, { error: "unknown " + call.path });
  };
  return { fetchImpl, calls };
}

async function run(env, fetchImpl, method, url, opts) {
  const req = request(method, url, opts);
  const res = response();
  const handled = await bridge.handle(req, res, { env, fetchImpl });
  return { handled, res };
}

test("other paths are not handled", async () => {
  const { env } = tmpEnv();
  const { handled } = await run(env, fakeOmb({ bots: [] }).fetchImpl, "GET", "/api/x");
  assert.equal(handled, false);
});

test("bridge is off without ZEM_OMB_LOGINS", async () => {
  const { env } = tmpEnv({ ZEM_OMB_LOGINS: "" });
  const { res } = await run(env, fakeOmb({ bots: [] }).fetchImpl, "GET", "/zem/omb/health");
  assert.equal(res.status, 503);
});

test("refuses other logins, missing header, foreign origins and bare loopback", async () => {
  const { env } = tmpEnv();
  const f = fakeOmb({ bots: [] }).fetchImpl;
  let r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { "tailscale-user-login": "x@y.z" },
  });
  assert.equal(r.res.status, 403);
  r = await run(env, f, "GET", "/zem/omb/health", { headers: { "x-zem-omb": undefined } });
  assert.equal(r.res.status, 400);
  r = await run(env, f, "POST", "/zem/omb/pair", {
    headers: { origin: "https://evil.example" },
    body: {},
  });
  assert.equal(r.res.status, 403);
  r = await run(env, f, "GET", "/zem/omb/health", { headers: { "tailscale-user-login": "" } });
  assert.equal(r.res.status, 403);
});

test("allows same origin, desktop app origin and preflight", async () => {
  const { env } = tmpEnv();
  const f = fakeOmb({ bots: [] }).fetchImpl;
  let r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { origin: "https://box.example.ts.net:8448" },
  });
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.res.json(), { service: "zem-omb", paired: false });
  r = await run(env, f, "OPTIONS", "/zem/omb/chat", {
    headers: { origin: "t3code://app", "x-zem-omb": undefined, "tailscale-user-login": undefined },
  });
  assert.equal(r.res.status, 204);
  assert.equal(r.res.headers["access-control-allow-origin"], "t3code://app");
});

test("CORS names only the exact desktop origins, never a wildcard", async () => {
  const { env } = tmpEnv();
  const f = fakeOmb({ bots: [] }).fetchImpl;
  let r = await run(env, f, "OPTIONS", "/zem/omb/health");
  assert.equal(r.res.status, 204);
  assert.equal(r.res.headers["access-control-allow-origin"], "t3code://app");
  assert.equal(r.res.headers["access-control-allow-methods"], "GET, POST, DELETE");
  assert.equal(
    r.res.headers["access-control-allow-headers"],
    "content-type, x-zem-omb, authorization, dpop",
  );
  assert.equal(r.res.headers["access-control-allow-credentials"], undefined);
  for (const origin of ["t3code://app", "t3code-dev://app"]) {
    r = await run(env, f, "GET", "/zem/omb/health", { headers: { origin } });
    assert.equal(r.res.status, 200);
    assert.equal(r.res.headers["access-control-allow-origin"], origin);
  }
  r = await run(env, f, "GET", "/zem/omb/health");
  assert.equal(r.res.status, 200);
  assert.equal(r.res.headers["access-control-allow-origin"], undefined);
  for (const origin of ["t3code://other", "t3code://app.evil", "t3code://evil", "null", "https://evil.example"]) {
    r = await run(env, f, "GET", "/zem/omb/health", { headers: { origin } });
    assert.equal(r.res.status, 403, origin);
    assert.equal(r.res.headers["access-control-allow-origin"], undefined, origin);
  }
  r = await run(env, f, "GET", "/zem/omb/health", { headers: { "tailscale-user-login": "x@y.z" } });
  assert.equal(r.res.status, 403);
});

test("pairing stores the token in a 600 file and never returns it", async () => {
  const { env } = tmpEnv();
  const { fetchImpl } = fakeOmb({ bots: [] });
  let r = await run(env, fetchImpl, "POST", "/zem/omb/pair", { body: { code: "nope" } });
  assert.equal(r.res.status, 400);
  r = await run(env, fetchImpl, "POST", "/zem/omb/pair", { body: { code: "ABCD-1234" } });
  assert.equal(r.res.status, 200);
  assert.doesNotMatch(r.res.body, /omb_sess_/);
  assert.equal(fs.readFileSync(env.ZEM_OMB_TOKEN_FILE, "utf8").trim(), "omb_sess_abc");
  assert.equal(fs.statSync(env.ZEM_OMB_TOKEN_FILE).mode & 0o777, 0o600);
  r = await run(env, fetchImpl, "DELETE", "/zem/omb/pair");
  assert.equal(fs.existsSync(env.ZEM_OMB_TOKEN_FILE), false);
});

test("chat before pairing says not_paired", async () => {
  const { env } = tmpEnv();
  const { res } = await run(
    env,
    fakeOmb({ bots: [] }).fetchImpl,
    "GET",
    "/zem/omb/chat?thread=e:t",
  );
  assert.equal(res.status, 409);
  assert.equal(res.json().code, "not_paired");
});

test("send creates one conversation per thread, reuses it, and reads chat lines only", async () => {
  const { env } = tmpEnv();
  fs.writeFileSync(env.ZEM_OMB_TOKEN_FILE, "omb_sess_abc\n", { mode: 0o600 });
  const state = { bots: [structuredClone(COS)] };
  const { fetchImpl, calls } = fakeOmb(state);
  let r = await run(env, fetchImpl, "GET", "/zem/omb/chat?thread=env:t1");
  assert.equal(r.res.json().threadId, null);
  r = await run(env, fetchImpl, "POST", "/zem/omb/chat", {
    body: { thread: "env:t1", title: "Fix it", text: "help" },
  });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.json().threadId, "omb-thread-1");
  assert.equal(
    r.res.json().openUrl,
    "https://omb.example.ts.net:8444/?thread=omb-thread-1&bot=cos-1",
  );
  await run(env, fetchImpl, "POST", "/zem/omb/chat", { body: { thread: "env:t1", text: "again" } });
  assert.equal(calls.filter((c) => c.path === "/api/bots/cos-1/tasks").length, 1);
  const create = calls.find((c) => c.path === "/api/bots/cos-1/tasks");
  assert.equal(create.body.title, "Oz Lab · Fix it");
  assert.match(create.body.sendId, /^oz-lab-[0-9a-f]{40}$/);
  r = await run(env, fetchImpl, "GET", "/zem/omb/chat?thread=env:t1");
  const chat = r.res.json();
  assert.deepEqual(
    chat.messages.map((m) => [m.role, m.text]),
    [
      ["user", "hi"],
      ["bot", "hello"],
    ],
  );
  assert.doesNotMatch(r.res.body, /SECRET/);
});

test("fleet projects state and drops standing instructions", async () => {
  const { env } = tmpEnv();
  fs.writeFileSync(env.ZEM_OMB_TOKEN_FILE, "omb_sess_abc\n", { mode: 0o600 });
  const bots = [
    { ...COS },
    { id: "b", name: "B", busy: true, activity: "working", soul: "x" },
    { id: "c", name: "C", waitingForTeammates: true, activity: "idle" },
    { id: "d", name: "D", activity: "failed" },
    { id: "e", name: "E", activity: "idle", unread: true },
    { id: "h", name: "H", hidden: true },
  ];
  const { fetchImpl } = fakeOmb({ bots });
  const { res } = await run(env, fetchImpl, "GET", "/zem/omb/fleet");
  assert.deepEqual(
    res.json().bots.map((b) => [b.name, b.state]),
    [
      ["Chief of Staff", "idle"],
      ["B", "working"],
      ["C", "waiting"],
      ["D", "stuck"],
      ["E", "done"],
    ],
  );
  assert.doesNotMatch(res.body, /soul|SECRET/);
});

test("a revoked pairing tells the panel to pair again", async () => {
  const { env } = tmpEnv();
  fs.writeFileSync(env.ZEM_OMB_TOKEN_FILE, "omb_sess_revoked\n", { mode: 0o600 });
  const { fetchImpl } = fakeOmb({ bots: [COS] });
  const { res } = await run(env, fetchImpl, "GET", "/zem/omb/fleet");
  assert.equal(res.status, 409);
  assert.equal(res.json().code, "not_paired");
});

// ── T3 session ────────────────────────────────────────────────────────────────

test("every route needs a live T3 session with operate scope", async () => {
  const { env } = tmpEnv();
  const { fetchImpl, calls } = fakeOmb({ bots: [COS] });
  for (const [method, url] of [
    ["GET", "/zem/omb/health"],
    ["GET", "/zem/omb/fleet"],
    ["GET", "/zem/omb/cos"],
    ["POST", "/zem/omb/cos"],
    ["POST", "/zem/omb/upload?kind=image"],
    ["POST", "/zem/omb/pair"],
    ["GET", "/zem/omb/attachment/pic-1.png"],
  ]) {
    for (const headers of [
      { cookie: undefined },
      { cookie: "t3_session=bad" },
      { cookie: "t3_session=read" },
      { cookie: undefined, dpop: "proof", authorization: "DPoP tok" },
    ]) {
      const { res } = await run(env, fetchImpl, method, url, { headers, body: {} });
      assert.equal(res.status, 401, `${method} ${url} ${JSON.stringify(headers)}`);
      assert.equal(res.json().code, "no_session");
    }
  }
  assert.equal(calls.length, 0, "nothing reaches OpenMausBot without a session");
});

test("a bearer token is accepted when the T3 server accepts it", async () => {
  const { env } = tmpEnv();
  const f = async (url, init) =>
    new URL(url).host === "t3.test"
      ? {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: init.headers.authorization === "Bearer good",
            scopes: ["orchestration:operate"],
          }),
        }
      : fakeOmb({ bots: [] }).fetchImpl(url, init);
  let r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { cookie: undefined, authorization: "Bearer good" },
  });
  assert.equal(r.res.status, 200);
  r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { cookie: undefined, authorization: "Bearer nope" },
  });
  assert.equal(r.res.status, 401);
});

// ── T3 desktop app (no cookie: bearer or DPoP header) ────────────────────────

/** A stand-in for T3's /api/auth/session that records DPoP proofs the way T3 does (single use). */
function fakeT3Desktop() {
  const usedProofs = new Set();
  const seen = [];
  const sessions = {
    "Bearer good": { scopes: ["orchestration:operate"] },
    "Bearer read": { scopes: ["orchestration:read"] },
    "DPoP dtok": { scopes: ["orchestration:operate"], dpop: true },
  };
  return {
    seen,
    wrap(inner) {
      return async (url, init = {}) => {
        const u = new URL(url);
        if (u.host !== "t3.test") return inner(url, init);
        const h = init.headers || {};
        seen.push({ path: u.pathname, host: h.host, proto: h["x-forwarded-proto"], dpop: h.dpop });
        const session = sessions[h.authorization];
        const proof = h.dpop;
        const valid =
          session &&
          u.pathname === "/api/auth/session" &&
          (!session.dpop ||
            (proof && proof.startsWith("proof-") && h.host === "box.example.ts.net:8448" &&
              !usedProofs.has(proof)));
        if (session && session.dpop && proof) usedProofs.add(proof);
        return {
          ok: !!valid,
          status: valid ? 200 : 401,
          json: async () => (valid ? { authenticated: true, scopes: session.scopes } : {}),
        };
      };
    },
  };
}

const DESKTOP = { cookie: undefined, origin: "t3code://app" };

test("the desktop app gets in with its bearer token, and a revoked or read-only one does not", async () => {
  const { env } = tmpEnv();
  const t3 = fakeT3Desktop();
  const f = t3.wrap(fakeOmb({ bots: [] }).fetchImpl);
  let r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { ...DESKTOP, authorization: "Bearer good" },
  });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.headers["access-control-allow-origin"], "t3code://app");
  for (const authorization of ["Bearer revoked", "Bearer read"]) {
    r = await run(env, f, "GET", "/zem/omb/health", { headers: { ...DESKTOP, authorization } });
    assert.equal(r.res.status, 401, authorization);
    assert.equal(r.res.json().code, "no_session");
  }
});

test("the desktop app is refused from any other origin even with a good token", async () => {
  const { env } = tmpEnv();
  const t3 = fakeT3Desktop();
  const f = t3.wrap(fakeOmb({ bots: [] }).fetchImpl);
  for (const origin of ["https://evil.example", "t3code://evil", "null"]) {
    const r = await run(env, f, "GET", "/zem/omb/health", {
      headers: { ...DESKTOP, origin, authorization: "Bearer good" },
    });
    assert.equal(r.res.status, 403, origin);
  }
  assert.equal(t3.seen.length, 0, "T3 is never asked for a refused origin");
  const r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { ...DESKTOP, authorization: "Bearer good", "tailscale-user-login": "x@y.z" },
  });
  assert.equal(r.res.status, 403, "the tailnet login is still required");
});

test("a DPoP session is checked by T3 on every request, and a proof cannot be replayed", async () => {
  const { env } = tmpEnv();
  const t3 = fakeT3Desktop();
  const f = t3.wrap(fakeOmb({ bots: [] }).fetchImpl);
  const ask = (headers) =>
    run(env, f, "GET", "/zem/omb/health", { headers: { ...DESKTOP, ...headers } });
  let r = await ask({ authorization: "DPoP dtok", dpop: "proof-1" });
  assert.equal(r.res.status, 200);
  assert.deepEqual(t3.seen[0], {
    path: "/api/auth/session",
    host: "box.example.ts.net:8448",
    proto: "https",
    dpop: "proof-1",
  });
  r = await ask({ authorization: "DPoP dtok", dpop: "proof-1" });
  assert.equal(r.res.status, 401, "the same proof twice");
  r = await ask({ authorization: "DPoP dtok", dpop: "proof-2" });
  assert.equal(r.res.status, 200, "a fresh proof works again");
  const asked = t3.seen.length;
  r = await ask({ authorization: "DPoP dtok", dpop: "proof-3" });
  r = await ask({ authorization: "DPoP dtok", dpop: "proof-3" });
  assert.equal(t3.seen.length, asked + 2, "a DPoP answer is never cached");
  r = await ask({ authorization: "DPoP dtok", dpop: "forged" });
  assert.equal(r.res.status, 401);
});

test("a DPoP token without its proof, or a proof beside a bearer token, never reaches T3", async () => {
  const { env } = tmpEnv();
  const t3 = fakeT3Desktop();
  const f = t3.wrap(fakeOmb({ bots: [] }).fetchImpl);
  for (const headers of [
    { authorization: "DPoP dtok" },
    { authorization: "Bearer good", dpop: "proof-9" },
    { dpop: "proof-9" },
  ]) {
    const r = await run(env, f, "GET", "/zem/omb/health", { headers: { ...DESKTOP, ...headers } });
    assert.equal(r.res.status, 401, JSON.stringify(headers));
  }
  assert.equal(t3.seen.length, 0);
});

test("ZEM_OMB_PUBLIC_HOST decides the address T3 checks a proof against", async () => {
  const { env } = tmpEnv({ ZEM_OMB_PUBLIC_HOST: "box.example.ts.net:8448" });
  const t3 = fakeT3Desktop();
  const f = t3.wrap(fakeOmb({ bots: [] }).fetchImpl);
  const r = await run(env, f, "GET", "/zem/omb/health", {
    headers: { ...DESKTOP, host: "127.0.0.1:3774", authorization: "DPoP dtok", dpop: "proof-7" },
  });
  assert.equal(r.res.status, 200);
  assert.equal(t3.seen[0].host, "box.example.ts.net:8448");
});

// ── Chief of Staff conversation ───────────────────────────────────────────────

function paired(extra) {
  const t = tmpEnv(extra);
  fs.writeFileSync(t.env.ZEM_OMB_TOKEN_FILE, "omb_sess_abc\n", { mode: 0o600 });
  return t;
}

test("cos reads the bot's own conversation, with pictures and audio as attachments", async () => {
  const { env } = paired();
  const { fetchImpl, calls } = fakeOmb({ bots: [structuredClone(COS)] });
  const { res } = await run(env, fetchImpl, "GET", "/zem/omb/cos");
  const chat = res.json();
  assert.equal(chat.threadId, "main-1");
  assert.equal(chat.openUrl, "https://omb.example.ts.net:8444/?thread=main-1&bot=cos-1");
  assert.deepEqual(chat.messages[1].attachments, [
    { id: "a", kind: "image", name: "chart.png", image: "pic-1.png" },
  ]);
  assert.equal(chat.messages[2].attachments[0].kind, "audio");
  assert.equal(chat.messages[2].attachments[0].image, null);
  assert.doesNotMatch(res.body, /SECRET|\/data\/attachments/);
  assert.equal(
    calls.some((c) => c.path.includes("/tasks")),
    false,
    "no extra conversation is made",
  );
});

test("cos send goes to the main thread, only with files the bridge uploaded", async () => {
  const { env } = paired();
  const { fetchImpl, calls } = fakeOmb({ bots: [structuredClone(COS)] });
  let r = await run(env, fetchImpl, "POST", "/zem/omb/upload?kind=image&name=chart%22.png", {
    raw: Buffer.from("png-bytes"),
    headers: { "content-type": "image/png" },
  });
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.res.json(), {
    path: "/data/attachments/pic-1.png",
    kind: "image",
    name: "chart.png",
    size: 9,
  });
  r = await run(env, fetchImpl, "POST", "/zem/omb/upload?kind=file&name=report.pdf", {
    raw: Buffer.from("pdf"),
    headers: { "content-type": "application/pdf" },
  });
  assert.equal(r.res.json().path, "/data/files/report.pdf");

  r = await run(env, fetchImpl, "POST", "/zem/omb/cos", {
    body: {
      text: "see these",
      sendId: "oz-1",
      attachments: [{ path: "/data/attachments/pic-1.png" }, { path: "/data/files/report.pdf" }],
    },
  });
  assert.equal(r.res.status, 200);
  const sent = calls.find((c) => c.path === "/api/bots/cos-1/messages");
  assert.equal(sent.body.threadId, "main-1");
  assert.equal(sent.body.sendId, "oz-1");
  assert.equal(
    sent.body.text,
    'see these\n<attached-image path="/data/attachments/pic-1.png" name="chart.png" />\n<attached-file path="/data/files/report.pdf" name="report.pdf" />',
  );

  r = await run(env, fetchImpl, "POST", "/zem/omb/cos", {
    body: { text: "read this", attachments: [{ path: "/home/someone/.ssh/id_ed25519" }] },
  });
  assert.equal(r.res.status, 400);
  assert.equal(calls.filter((c) => c.path === "/api/bots/cos-1/messages").length, 1);
});

test("upload refuses non-image pictures, empty and oversized bodies", async () => {
  const { env } = paired();
  const { fetchImpl } = fakeOmb({ bots: [COS] });
  let r = await run(env, fetchImpl, "POST", "/zem/omb/upload?kind=image", {
    raw: Buffer.from("x"),
    headers: { "content-type": "image/svg+xml" },
  });
  assert.equal(r.res.status, 415);
  r = await run(env, fetchImpl, "POST", "/zem/omb/upload?kind=file", { raw: Buffer.alloc(0) });
  assert.equal(r.res.status, 400);
  r = await run(env, fetchImpl, "POST", "/zem/omb/upload?kind=file", {
    raw: Buffer.from("x"),
    headers: { "content-length": String(26 * 1024 * 1024) },
  });
  assert.equal(r.res.status, 413);
});

test("pictures come back as images only, and an <img> needs no custom header", async () => {
  const { env } = paired();
  const { fetchImpl } = fakeOmb({ bots: [COS] });
  let r = await run(env, fetchImpl, "GET", "/zem/omb/attachment/pic-1.png", {
    headers: { "x-zem-omb": undefined },
  });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.headers["content-type"], "image/png");
  assert.equal(r.res.headers["content-security-policy"], "sandbox");
  r = await run(env, fetchImpl, "GET", "/zem/omb/attachment/evil.svg", {
    headers: { "x-zem-omb": undefined },
  });
  assert.equal(r.res.status, 404);
  r = await run(env, fetchImpl, "GET", "/zem/omb/attachment/..%2Fsecret", {
    headers: { "x-zem-omb": undefined },
  });
  assert.ok(r.res.status === 400 || r.res.status === 404);
  // The tailnet login is still required without the header.
  r = await run(env, fetchImpl, "GET", "/zem/omb/attachment/pic-1.png", {
    headers: { "x-zem-omb": undefined, "tailscale-user-login": "x@y.z" },
  });
  assert.equal(r.res.status, 403);
});

test("the bridge never logs message text, file names or credentials", async () => {
  const { env } = paired();
  const { fetchImpl } = fakeOmb({ bots: [structuredClone(COS)] });
  const seen = [];
  const originals = {};
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    originals[k] = console[k];
    console[k] = (...a) => seen.push(a.join(" "));
  }
  try {
    await run(env, fetchImpl, "POST", "/zem/omb/cos", { body: { text: "TOP SECRET WORDS" } });
    await run(env, fetchImpl, "POST", "/zem/omb/cos", {
      body: { text: "x", attachments: [{ path: "/nope" }] },
    });
    await run(env, fetchImpl, "GET", "/zem/omb/cos", { headers: { cookie: "t3_session=bad" } });
  } finally {
    Object.assign(console, originals);
  }
  assert.deepEqual(seen, []);
});
