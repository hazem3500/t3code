// Serves the Oz Lab frontend build next to a running T3 server.
// Page loads and built assets come from ZEM_DIST; every other request (API, WebSocket, OAuth,
// attachments) is piped unchanged to the T3 server, so auth and data stay the server's own.
// The server's own address keeps serving the bundled UI.
const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
// Optional: the OpenMausBot bridge under /zem/omb (off until ZEM_OMB_LOGINS is set).
let ombBridge = null;
try { ombBridge = require("./omb-bridge.cjs"); } catch {}
// Optional: the read-only Board backlog under /zem/board (same guard as the bridge).
let boardBridge = null;
try { boardBridge = require("./board-bridge.cjs"); } catch {}

const DIST = path.resolve(process.env.ZEM_DIST || path.join(__dirname, "dist"));
const PORT = Number(process.env.ZEM_PORT || 3774);
const HOST = process.env.ZEM_HOST || "127.0.0.1";
const UPSTREAM_PORT = Number(process.env.T3_PORT || 3773);
const UPSTREAM_HOST = process.env.T3_HOST || "127.0.0.1";
const BACKEND = ["/api", "/oauth", "/.well-known", "/ws", "/mcp"];
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2",
  ".woff": "font/woff", ".wasm": "application/wasm", ".txt": "text/plain", ".webp": "image/webp",
  ".jpg": "image/jpeg", ".map": "application/json",
};

const isBackend = (p) => BACKEND.some((b) => p === b || p.startsWith(b + "/"));

function staticFile(pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  const file = path.resolve(DIST, "." + decoded);
  if (!file.startsWith(DIST + path.sep)) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}

function send(res, file, req) {
  const ext = path.extname(file);
  const headers = { "content-type": TYPES[ext] || "application/octet-stream" };
  headers["cache-control"] = file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

function proxy(req, res) {
  const up = http.request(
    { host: UPSTREAM_HOST, port: UPSTREAM_PORT, method: req.method, path: req.url, headers: req.headers },
    (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); },
  );
  up.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end("T3 server unreachable"); });
  req.pipe(up);
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  if (ombBridge && (pathname === "/zem/omb" || pathname.startsWith("/zem/omb/"))) {
    ombBridge.handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
    return;
  }
  if (boardBridge && (pathname === "/zem/board" || pathname.startsWith("/zem/board/"))) {
    boardBridge.handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
    return;
  }
  if (!isBackend(pathname) && (req.method === "GET" || req.method === "HEAD")) {
    // Same rule as the T3 server's own static handler: a file from the build, else index.html.
    const file = staticFile(pathname);
    if (file) return send(res, file, req);
    if (!path.extname(pathname) || (req.headers.accept || "").includes("text/html")) {
      return send(res, path.join(DIST, "index.html"), req);
    }
  }
  proxy(req, res);
});

// WebSocket and other upgrades: replay the request head to the server, then pipe both ways.
server.on("upgrade", (req, socket, head) => {
  const up = net.connect(UPSTREAM_PORT, UPSTREAM_HOST, () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    up.write(raw + "\r\n");
    if (head && head.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});

if (!fs.existsSync(path.join(DIST, "index.html"))) {
  console.error(`No index.html in ${DIST}. Run scripts/zem/update-frontend.sh first.`);
  process.exit(1);
}
server.listen(PORT, HOST, () => console.log(`Oz Lab frontend on http://${HOST}:${PORT} from ${DIST}, T3 server ${UPSTREAM_HOST}:${UPSTREAM_PORT}`));
