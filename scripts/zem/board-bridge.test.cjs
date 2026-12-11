// node --test scripts/zem/board-bridge.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("events");
const board = require("./board-bridge.cjs");

const ENV = { ZEM_OMB_LOGINS: "me@example.com", ZEM_BOARD_TOKEN: "test-token" };

function request(method, url, headers = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { host: "box.example.ts.net:8448", "x-zem-omb": "1", "tailscale-user-login": "me@example.com", ...headers };
  req.socket = { remoteAddress: "127.0.0.1" };
  return req;
}
function response() {
  const res = { status: 0, headers: {}, body: "" };
  res.writeHead = (status, headers) => { res.status = status; res.headers = headers || {}; res.headersSent = true; };
  res.end = (body) => { res.body = body || ""; };
  return res;
}
function item(id, title, fields, content = {}) {
  return {
    id, updatedAt: "2026-12-10T10:00:00Z",
    fieldValues: { nodes: Object.entries(fields).map(([name, value]) => ({ name: value, field: { name } })) },
    content: { __typename: "Issue", title, url: `https://github.com/o/r/issues/${id}`, number: 1, state: "OPEN", repository: { nameWithOwner: "o/r" }, ...content },
  };
}
const PAGE = { data: { user: { projectV2: { items: { pageInfo: { hasNextPage: false }, nodes: [
  item("a", "Later card", { Status: "Backlog", Priority: "Later" }),
  item("b", "Now card", { Status: "Backlog", Priority: "Now", Project: "oz-cal" }),
  item("c", "Doing card", { Status: "Doing", Priority: "Now" }),
  item("d", "Closed card", { Status: "Backlog" }, { state: "CLOSED" }),
] } } } } };

test("answers backlog cards, open only, Now first", async () => {
  board.resetCache();
  let calls = 0;
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(init.headers.authorization, "Bearer test-token");
    return { ok: true, json: async () => PAGE };
  };
  const res = response();
  await board.handle(request("GET", "/zem/board/backlog"), res, { env: ENV, fetchImpl });
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.deepEqual(body.cards.map((card) => card.title), ["Now card", "Later card"]);
  assert.equal(body.cards[0].project, "oz-cal");
  // Cached for a minute.
  await board.handle(request("GET", "/zem/board/backlog"), response(), { env: ENV, fetchImpl });
  assert.equal(calls, 1);
});

test("uses the bridge's guard", async () => {
  board.resetCache();
  const res = response();
  await board.handle(request("GET", "/zem/board/backlog", { "tailscale-user-login": "other@example.com" }), res, { env: ENV, fetchImpl: async () => assert.fail("no fetch") });
  assert.equal(res.status, 403);
  const noHeader = response();
  await board.handle(request("GET", "/zem/board/backlog", { "x-zem-omb": "" }), noHeader, { env: ENV });
  assert.equal(noHeader.status, 400);
});

test("says so when GitHub fails", async () => {
  board.resetCache();
  const res = response();
  await board.handle(request("GET", "/zem/board/backlog"), res, { env: ENV, fetchImpl: async () => ({ ok: false, json: async () => ({}) }) });
  assert.equal(res.status, 502);
});
