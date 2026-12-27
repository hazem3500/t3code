/**
 * Oz Lab: a throwaway T3 with invented sample data, for trying and picturing Stage without anyone's
 * real threads. Starts T3's own showcase fixture server in its own data folder, prints a sign-in
 * link, then serves the web app against it on PORT (as `oz-boat dev` provides). The web app starts
 * first, so a preview host that picks the first open port finds it; a relay port bridges it to the
 * fixture server, whose own port is only known once it is up.
 *
 *   node scripts/zem/sample/stage-sample.ts [data-dir]
 */
// oxlint-disable effecttsgo/node-builtin-import -- a dev-only launcher script
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { issuePairingCredential, startShowcaseEnvironments } from "../../mobile-showcase.ts";
import {
  SHOWCASE_ENVIRONMENTS,
  SHOWCASE_PROJECTS,
} from "../../mobile-showcase-environment.ts";

// Outside the checkout, so syncing the checkout never touches the sample data.
const rootDir = NodePath.resolve(process.argv[2] ?? NodePath.join(NodeOS.homedir(), ".zem-sample"));
const webPort = Number(process.env.PORT ?? 5733);
const children: NodeChildProcess.ChildProcess[] = [];
const stop = () => {
  for (const child of children) child.kill("SIGTERM");
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

const RELAY_PORT = 41_777;
await NodeFSP.rm(rootDir, { recursive: true, force: true });

const web = NodeChildProcess.spawn("vp", ["dev", "--host", "0.0.0.0", "--port", String(webPort)], {
  cwd: NodePath.resolve("apps/web"),
  stdio: "inherit",
  env: {
    ...process.env,
    T3CODE_PORT: String(RELAY_PORT),
    T3CODE_HOST: "127.0.0.1",
    T3CODE_SINGLE_ORIGIN_DEV: "1",
    T3CODE_DEV_ALLOWED_HOSTS: process.env.OZ_BOAT_PREVIEW_HOST ?? "",
  },
});
children.push(web);
web.on("exit", stop);

const [environment] = await startShowcaseEnvironments(
  rootDir,
  (server) => children.push(server),
  // One environment holding every showcase project, so the list shows several projects and states.
  [{ ...SHOWCASE_ENVIRONMENTS[0], projectIds: SHOWCASE_PROJECTS.map((project) => project.id) }],
);
if (!environment) throw new Error("The sample server did not start.");
const serverPort = environment.port;
NodeNet.createServer((socket) => {
  const upstream = NodeNet.connect(serverPort, "127.0.0.1");
  socket.pipe(upstream).pipe(socket);
  socket.on("error", () => upstream.destroy());
  upstream.on("error", () => socket.destroy());
}).listen(RELAY_PORT, "127.0.0.1");
const previewUrl = process.env.OZ_BOAT_PREVIEW_URL ?? `http://127.0.0.1:${webPort}/`;
process.stdout.write(`sample server on ${environment.port}\n`);
// Each sign-in link works once; a few spares let fresh browsers sign in to this throwaway server.
for (let index = 0; index < 8; index += 1) {
  const signIn = new URL(previewUrl);
  signIn.hash = new URLSearchParams([
    ["token", await issuePairingCredential(environment.baseDir)],
  ]).toString();
  process.stdout.write(`sign in: ${signIn.toString()}\n`);
}

