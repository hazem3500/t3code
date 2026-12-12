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
      ...extra,
    },
  };
}

function request(method, url, { headers = {}, body, remote = "127.0.0.1" } = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = {
    host: "box.example.ts.net:8448",
    "x-zem-omb": "1",
    "tailscale-user-login": "me@example.com",
    ...headers,
  };
  req.socket = { remoteAddress: remote };
  req.destroy = () => {};
  process.nextTick(() => {
    if (body !== undefined) req.emit("data", Buffer.from(JSON.stringify(body)));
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
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const json = (status, data) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
    if (call.path === "/api/auth/pair") {
      return call.body.code === "ABCD-1234" ? json(200, { token: "omb_sess_abc" }) : json(400, { error: "bad code" });
    }
    if (call.auth !== "Bearer omb_sess_abc") return json(401, { error: "no" });
    if (call.path === "/api/bots?messages=0") return json(200, { bots: state.bots });
    if (call.path === "/api/bots/cos-1/tasks" && call.method === "POST") {
      const task = { threadId: "omb-thread-1", title: call.body.title, busy: false, activity: "idle" };
      state.bots[0].tasks.push(task);
      return json(200, { task });
    }
    if (call.path === "/api/bots/cos-1/messages" && call.method === "POST") {
      return json(200, { message: { id: "m1", at: 1 } });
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
  let r = await run(env, f, "GET", "/zem/omb/health", { headers: { "tailscale-user-login": "x@y.z" } });
  assert.equal(r.res.status, 403);
  r = await run(env, f, "GET", "/zem/omb/health", { headers: { "x-zem-omb": undefined } });
  assert.equal(r.res.status, 400);
  r = await run(env, f, "POST", "/zem/omb/pair", { headers: { origin: "https://evil.example" }, body: {} });
  assert.equal(r.res.status, 403);
  r = await run(env, f, "GET", "/zem/omb/health", { headers: { "tailscale-user-login": "" } });
  assert.equal(r.res.status, 403);
});

test("allows same origin, desktop app origin and preflight", async () => {
  const { env } = tmpEnv();
  const f = fakeOmb({ bots: [] }).fetchImpl;
  let r = await run(env, f, "GET", "/zem/omb/health", { headers: { origin: "https://box.example.ts.net:8448" } });
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.res.json(), { service: "zem-omb", paired: false });
  r = await run(env, f, "OPTIONS", "/zem/omb/chat", {
    headers: { origin: "t3code://app", "x-zem-omb": undefined, "tailscale-user-login": undefined },
  });
  assert.equal(r.res.status, 204);
  assert.equal(r.res.headers["access-control-allow-origin"], "t3code://app");
});

test("a request without Origin (the desktop app's preflight) gets a wildcard CORS answer", async () => {
  const { env } = tmpEnv();
  const f = fakeOmb({ bots: [] }).fetchImpl;
  let r = await run(env, f, "OPTIONS", "/zem/omb/health");
  assert.equal(r.res.status, 204);
  assert.equal(r.res.headers["access-control-allow-origin"], "*");
  assert.equal(r.res.headers["access-control-allow-methods"], "GET, POST, DELETE");
  assert.equal(r.res.headers["access-control-allow-headers"], "content-type, x-zem-omb");
  assert.equal(r.res.headers["access-control-max-age"], "600");
  r = await run(env, f, "GET", "/zem/omb/health");
  assert.equal(r.res.status, 200);
  assert.equal(r.res.headers["access-control-allow-origin"], "*");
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
  const { res } = await run(env, fakeOmb({ bots: [] }).fetchImpl, "GET", "/zem/omb/chat?thread=e:t");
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
  r = await run(env, fetchImpl, "POST", "/zem/omb/chat", { body: { thread: "env:t1", title: "Fix it", text: "help" } });
  assert.equal(r.res.status, 200);
  assert.equal(r.res.json().threadId, "omb-thread-1");
  assert.equal(r.res.json().openUrl, "https://omb.example.ts.net:8444/?thread=omb-thread-1&bot=cos-1");
  await run(env, fetchImpl, "POST", "/zem/omb/chat", { body: { thread: "env:t1", text: "again" } });
  assert.equal(calls.filter((c) => c.path === "/api/bots/cos-1/tasks").length, 1);
  const create = calls.find((c) => c.path === "/api/bots/cos-1/tasks");
  assert.equal(create.body.title, "Oz Lab · Fix it");
  assert.match(create.body.sendId, /^oz-lab-[0-9a-f]{40}$/);
  r = await run(env, fetchImpl, "GET", "/zem/omb/chat?thread=env:t1");
  const chat = r.res.json();
  assert.deepEqual(
    chat.messages.map((m) => [m.role, m.text]),
    [["user", "hi"], ["bot", "hello"]],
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
    [["Chief of Staff", "idle"], ["B", "working"], ["C", "waiting"], ["D", "stuck"], ["E", "done"]],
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
