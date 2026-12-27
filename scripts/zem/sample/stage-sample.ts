/**
 * Oz Lab: a throwaway T3 with invented sample data, for trying and picturing Stage without anyone's
 * real threads. Starts T3's own showcase fixture server in its own data folder, prints a sign-in
 * link, then serves the web app against it on PORT (as `oz-boat dev` provides).
 *
 *   node scripts/zem/sample/stage-sample.ts [data-dir]
 */
// oxlint-disable effecttsgo/node-builtin-import -- a dev-only launcher script
import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";
import * as NodeProcess from "node:process";

import { issuePairingCredential, startShowcaseEnvironments } from "../../mobile-showcase.ts";
import { SHOWCASE_ENVIRONMENTS } from "../../mobile-showcase-environment.ts";

const rootDir = NodePath.resolve(NodeProcess.argv[2] ?? ".zem-sample");
const webPort = Number(NodeProcess.env.PORT ?? 5733);
const children: NodeChildProcess.ChildProcess[] = [];
const stop = () => {
  for (const child of children) child.kill("SIGTERM");
  NodeProcess.exit(0);
};
NodeProcess.on("SIGINT", stop);
NodeProcess.on("SIGTERM", stop);

const [environment] = await startShowcaseEnvironments(
  rootDir,
  (server) => children.push(server),
  SHOWCASE_ENVIRONMENTS.slice(0, 1),
);
if (!environment) throw new Error("The sample server did not start.");
const credential = await issuePairingCredential(environment.baseDir);
const previewUrl = NodeProcess.env.OZ_BOAT_PREVIEW_URL ?? `http://127.0.0.1:${webPort}/`;
const signIn = new URL(previewUrl);
signIn.hash = new URLSearchParams([["token", credential]]).toString();
NodeProcess.stdout.write(`sample server on ${environment.port}\nsign in: ${signIn.toString()}\n`);

const web = NodeChildProcess.spawn("vp", ["dev", "--host", "0.0.0.0", "--port", String(webPort)], {
  cwd: NodePath.resolve("apps/web"),
  stdio: "inherit",
  env: {
    ...NodeProcess.env,
    T3CODE_PORT: String(environment.port),
    T3CODE_HOST: "127.0.0.1",
    T3CODE_SINGLE_ORIGIN_DEV: "1",
    T3CODE_DEV_ALLOWED_HOSTS: NodeProcess.env.OZ_BOAT_PREVIEW_HOST ?? "",
  },
});
children.push(web);
web.on("exit", stop);
