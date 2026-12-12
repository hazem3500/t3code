#!/usr/bin/env node
// Oz Lab project logos: copies the Board's project icon set (hazem3500/oz-board, apps/web/ui/project-icons) into this
// folder, so both apps show the same logo per project from one source. Monograms are skipped: T3 draws its own letter
// tile. Run after the Board refreshes its icons:
//   node apps/web/src/zem/project-logos/sync.mjs <path to an oz-board checkout>
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

const board = process.argv[2];
if (!board) {
  console.error("usage: sync.mjs <oz-board checkout>");
  process.exit(2);
}
const here = new URL(".", import.meta.url).pathname;
const icons = NodePath.join(board, "apps/web/ui/project-icons");
const index = JSON.parse(await NodeFSP.readFile(NodePath.join(icons, "index.json"), "utf8"));
const now = JSON.parse(
  await NodeFSP.readFile(NodePath.join(board, "apps/web/now-projects.json"), "utf8"),
);

for (const file of await NodeFSP.readdir(here))
  if (file.endsWith(".png")) await NodeFSP.rm(NodePath.join(here, file));
const slugs = [];
for (const [slug, icon] of Object.entries(index.icons)) {
  if (icon.source === "monogram") continue;
  await NodeFSP.copyFile(NodePath.join(icons, icon.file), NodePath.join(here, `${slug}.png`));
  slugs.push(slug);
}
const names = Object.fromEntries(
  Object.entries(now.projects ?? {})
    .filter(([slug]) => slugs.includes(slug))
    .map(([slug, p]) => [slug, p.name]),
);
const repos = Object.fromEntries(
  Object.entries(now.repos ?? {}).filter(([, slug]) => slugs.includes(slug)),
);
const out = {
  source: "hazem3500/oz-board apps/web/ui/project-icons",
  generated: index.generated,
  slugs: slugs.sort(),
  names,
  repos,
};
await NodeFSP.writeFile(NodePath.join(here, "logos.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(`${slugs.length} logos`);
