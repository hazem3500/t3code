// Oz Lab: read-only Board backlog, mounted by zem-web.js (copied next to it) under /zem/board/*.
//
// The Board is a GitHub Project. This asks GitHub from the server with the host's own token
// (ZEM_BOARD_TOKEN, else `gh auth token`), so the browser never holds one, and only answers with
// the few fields the Kanban shows. Same guard as the OpenMausBot bridge: a listed tailnet login,
// the X-Zem-Omb header and an allowed origin. Nothing here writes to the Board.
"use strict";
const { execFile } = require("child_process");
const omb = require("./omb-bridge.cjs");

const CACHE_MS = 60_000;
const PAGES = 5;
const PRIORITY_RANK = { Now: 0, Next: 1, Later: 2, Someday: 3 };

function config(env = process.env) {
  return {
    owner: env.ZEM_BOARD_OWNER || "hazem3500",
    number: Number(env.ZEM_BOARD_NUMBER || 16),
    token: env.ZEM_BOARD_TOKEN || "",
    status: (env.ZEM_BOARD_STATUS || "Backlog")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

function ghToken(cfg) {
  if (cfg.token) return Promise.resolve(cfg.token);
  return new Promise((resolve, reject) => {
    execFile("gh", ["auth", "token"], { timeout: 5000 }, (error, stdout) => {
      const token = String(stdout || "").trim();
      if (error || !token) reject(Object.assign(new Error("No GitHub token on this server."), { status: 503 }));
      else resolve(token);
    });
  });
}

const QUERY = `query($owner: String!, $number: Int!, $query: String!, $after: String) {
  user(login: $owner) { projectV2(number: $number) { items(first: 100, query: $query, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id updatedAt
      fieldValues(first: 30) { nodes {
        ... on ProjectV2ItemFieldSingleSelectValue { name field { ... on ProjectV2FieldCommon { name } } }
        ... on ProjectV2ItemFieldTextValue { text field { ... on ProjectV2FieldCommon { name } } }
      } }
      content { __typename
        ... on Issue { title url number state repository { nameWithOwner } }
        ... on PullRequest { title url number state repository { nameWithOwner } }
        ... on DraftIssue { title }
      }
    }
  } } }
}`;

/** One Board item as the Kanban needs it, or null when it is not a backlog card. */
function projectItem(item, wanted) {
  const fields = {};
  for (const value of (item.fieldValues && item.fieldValues.nodes) || []) {
    if (value && value.field && value.field.name) fields[value.field.name] = value.name ?? value.text ?? null;
  }
  const content = item.content || {};
  if (!wanted.includes(fields.Status)) return null;
  if (content.state && content.state !== "OPEN") return null;
  const title = String(content.title || fields.Title || "").trim();
  if (!title) return null;
  return {
    id: String(item.id),
    title: title.slice(0, 300),
    url: typeof content.url === "string" ? content.url : null,
    repo: content.repository ? content.repository.nameWithOwner : null,
    number: typeof content.number === "number" ? content.number : null,
    priority: fields.Priority || null,
    project: fields.Project || null,
    area: fields.Area || null,
    thread: fields["T3 thread"] || null,
    blockedBy: fields["Blocked by"] || null,
    updatedAt: item.updatedAt || null,
  };
}

function sortCards(cards) {
  const rank = (card) => PRIORITY_RANK[card.priority] ?? 4;
  return cards.sort(
    (a, b) => rank(a) - rank(b) || Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0),
  );
}

async function fetchBacklog(cfg, fetchImpl) {
  const token = await ghToken(cfg);
  const cards = [];
  let after = null;
  for (let page = 0; page < PAGES; page++) {
    const response = await fetchImpl("https://api.github.com/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "user-agent": "oz-lab" },
      body: JSON.stringify({
        query: QUERY,
        variables: { owner: cfg.owner, number: cfg.number, query: `status:${cfg.status.map((s) => JSON.stringify(s)).join(",")}`, after },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({}));
    const items = body && body.data && body.data.user && body.data.user.projectV2 && body.data.user.projectV2.items;
    if (!response.ok || !items) {
      throw Object.assign(new Error("GitHub didn't return the Board."), { status: 502 });
    }
    for (const node of items.nodes || []) {
      const card = projectItem(node, cfg.status);
      if (card) cards.push(card);
    }
    if (!items.pageInfo || !items.pageInfo.hasNextPage) break;
    after = items.pageInfo.endCursor;
  }
  return sortCards(cards);
}

let cache = null;

async function handle(req, res, { env = process.env, fetchImpl = fetch, now = Date.now } = {}) {
  const { pathname } = new URL(req.url, "http://x");
  if (pathname !== "/zem/board" && !pathname.startsWith("/zem/board/")) return false;
  const guard = omb.config(env);
  const refused = omb.refuse(guard, req);
  if (refused) return omb.reply(res, req, refused[0], { error: refused[1] }), true;
  if (req.method === "OPTIONS") {
    res.writeHead(204, omb.corsHeaders(req));
    res.end();
    return true;
  }
  const route = pathname.slice("/zem/board".length) || "/";
  if (route !== "/backlog" || req.method !== "GET") {
    return omb.reply(res, req, 404, { error: "Not found." }), true;
  }
  const cfg = config(env);
  try {
    if (!cache || now() - cache.at > CACHE_MS) {
      cache = { at: now(), cards: await fetchBacklog(cfg, fetchImpl) };
    }
    return omb.reply(res, req, 200, { cards: cache.cards, at: new Date(cache.at).toISOString() }), true;
  } catch (error) {
    cache = null;
    return omb.reply(res, req, error.status || 502, { error: error.message || "The Board didn't answer." }), true;
  }
}

function resetCache() {
  cache = null;
}

module.exports = { handle, config, projectItem, sortCards, resetCache };
