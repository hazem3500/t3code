/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import * as DateTime from "effect/DateTime";

export type FleetState =
  | "Running"
  | "Waiting"
  | "Message"
  | "Input"
  | "Approval"
  | "Limited"
  | "Failed"
  | "Stopped"
  | "Done"
  | "Idle";

export interface FleetRef {
  readonly environmentId: string;
  readonly threadId: string;
}

export interface FleetMachineInput {
  readonly environmentId: string;
  readonly environmentLabel: string;
  readonly connectionState?: string | undefined;
  readonly isEnabled?: boolean | undefined;
}

export interface FleetProjectInput {
  readonly environmentId: string;
  readonly id: string | number;
  readonly title?: string | undefined;
  readonly isScratch?: boolean | undefined;
  readonly workspaceRoot?: string | undefined;
}

export interface FleetThreadInput {
  readonly environmentId: string;
  readonly id: string;
  readonly projectId: string | number;
  readonly title?: string | undefined;
  readonly updatedAt?: string | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly deletedAt?: string | null | undefined;
  readonly worktreePath?: string | null | undefined;
  readonly branch?: string | null | undefined;
  readonly providerInstanceId?: string | undefined;
  readonly modelSelection?:
    | { readonly instanceId?: string | undefined; readonly model?: string | undefined }
    | null
    | undefined;
  readonly latestRun?:
    | {
        readonly status?: string | undefined;
        readonly runId?: string | undefined;
        readonly startedAt?: string | null | undefined;
      }
    | null
    | undefined;
  readonly lineage?: { readonly parentThreadId?: string | null | undefined } | null | undefined;
  readonly delegatedFrom?: FleetRef | null | undefined;
  readonly linkedPullRequest?: unknown | undefined;
  readonly branchPullRequest?: unknown | undefined;
  readonly hasPendingApprovals?: boolean | undefined;
  readonly hasPendingUserInput?: boolean | undefined;
  readonly pendingSubagentRequest?: string | null | undefined;
  readonly runningSubagentCount?: number | undefined;
  readonly settledAt?: string | null | undefined;
  readonly settledOverride?: string | null | undefined;
  readonly snoozedUntil?: string | null | undefined;
  readonly source?:
    | {
        readonly pullRequests?: readonly unknown[] | undefined;
        readonly lastError?: string | null | undefined;
        readonly latestVisibleMessage?:
          | { readonly text?: string | null | undefined }
          | null
          | undefined;
      }
    | null
    | undefined;
}

export interface FleetSubagentInput {
  readonly id: string;
  readonly childThreadId?: string | null | undefined;
  readonly remoteChild?: FleetRef | null | undefined;
  readonly parentNodeId?: string | null | undefined;
  readonly runId?: string | null | undefined;
  readonly status?: string | null | undefined;
  readonly title?: string | null | undefined;
  readonly prompt?: string | null | undefined;
  readonly workflow?: { readonly name?: string | undefined } | null | undefined;
  readonly progress?: string | null | undefined;
  readonly result?: string | null | undefined;
  readonly model?: string | null | undefined;
  readonly modelSelection?: { readonly model?: string | undefined } | null | undefined;
  readonly updatedAt?: string | DateTime.Utc | null | undefined;
  readonly startedAt?: string | DateTime.Utc | null | undefined;
}

export interface FleetItem {
  readonly type?: string | null | undefined;
  readonly fileName?: string | null | undefined;
  readonly toolName?: string | null | undefined;
  readonly text?: string | null | undefined;
  readonly input?: unknown;
  readonly output?: unknown;
  readonly outputOmitted?: boolean | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
}

export interface FleetProjection {
  readonly visibleTurnItems?: readonly { readonly item?: FleetItem | undefined }[] | undefined;
  readonly subagents?: readonly FleetSubagentInput[] | undefined;
}

export interface FleetGraphInput {
  readonly machines: readonly FleetMachineInput[];
  readonly projects: readonly FleetProjectInput[];
  readonly threads: readonly FleetThreadInput[];
  readonly status: (thread: FleetThreadInput) => string | undefined;
}

export interface FleetNode {
  id: string;
  ref: FleetRef;
  env: string;
  host: string;
  parent: string | undefined | null;
  title: string;
  project: string;
  projectKey: string;
  cwd?: string | null | undefined;
  pr?: unknown | undefined;
  provider?: string | undefined;
  model: string;
  branch?: string | null | undefined;
  state: FleetState;
  attention: string | null;
  updated: number;
  started: number;
  subCount: number;
  open: boolean;
  run?: string | undefined;
  info: string;
  native?: boolean | undefined;
  ownerNodeId?: string | undefined;
  children: FleetNode[];
  context: boolean;
  ancestor?: FleetNode | undefined;
  x: number;
  y: number;
  w: number;
  h: number;
  color: number;
  frame?: string | null | undefined;
  topPort?: boolean | undefined;
}

export interface FleetHost {
  id: string;
  name: string;
  online: boolean;
}

export interface FleetGraph {
  hosts: FleetHost[];
  nodes: Map<string, FleetNode>;
}

export interface FleetGroup extends FleetHost {
  color: number;
  roots: FleetNode[];
  count: number;
}

export interface FilteredGraph {
  groups: FleetGroup[];
  links: [FleetNode, FleetNode][];
  visible: Map<string, FleetNode>;
  matches: number;
}

export type FleetScope = "live" | "24h" | "7d";

export const key = (env: string, id: string | number | readonly unknown[]) =>
  JSON.stringify([env, id]);
const refKey = (ref: FleetRef | null | undefined) =>
  ref ? key(ref.environmentId, ref.threadId) : undefined;
const time = (date: string | DateTime.Utc | undefined | null) =>
  DateTime.isDateTime(date) ? DateTime.toEpochMillis(date) : Date.parse(date ?? "") || 0;
const clean = (value: unknown) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

export const live = (s: string) =>
  ["Running", "Waiting", "Message", "Input", "Approval", "Limited"].includes(s);
const rank = (s: string) =>
  ["Input", "Approval", "Limited"].includes(s) ? 0 : live(s) ? 1 : s === "Failed" ? 2 : 3;

const SPECIAL_STATUS: Record<string, FleetState> = {
  approval: "Approval",
  input: "Input",
  request: "Message",
  limited: "Limited",
  preparing: "Running",
  working: "Running",
  waiting: "Waiting",
  failed: "Failed",
};
const RUN_STATUS: Record<string, FleetState> = {
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
  rolled_back: "Stopped",
  running: "Running",
  queued: "Running",
  waiting: "Waiting",
};
const SUBAGENT_STATUS: Record<string, FleetState> = {
  running: "Running",
  pending: "Running",
  waiting: "Waiting",
  completed: "Done",
  failed: "Failed",
  idle: "Idle",
};

function stateOf(t: FleetThreadInput, status: string | undefined): FleetState {
  const special = status ? SPECIAL_STATUS[status] : undefined;
  if (special) return special;
  const run = t.latestRun?.status ? RUN_STATUS[t.latestRun.status] : undefined;
  return run ?? (t.latestRun ? "Done" : "Idle");
}

function describe(item: FleetItem | undefined) {
  if (!item) return "";
  switch (item.type) {
    case "command_execution":
      return "Running a command";
    case "file_change":
      return "Editing " + (item.fileName?.split("/").pop() || "files");
    case "reasoning":
      return "Thinking…";
    case "dynamic_tool":
      return clean(item.toolName).replaceAll("_", " ");
    case "web_search":
      return "Searching the web";
    case "assistant_message":
      return clean(item.text);
    default:
      return "";
  }
}

const blank = { x: 0, y: 0, w: 0, h: 0, color: 0, children: [], context: false } as const;

export function readGraph(
  input: FleetGraphInput,
  projections: ReadonlyMap<string, FleetProjection | undefined> = new Map(),
): FleetGraph {
  const hosts = input.machines
    .filter((m) => m.isEnabled !== false)
    .map((m) => ({
      id: m.environmentId,
      name: m.environmentLabel,
      online: m.connectionState === "connected",
    }));
  const names = new Map(hosts.map((m) => [m.id, m.name]));
  const labels = new Map(input.projects.map((p) => [key(p.environmentId, p.id), p]));
  const nodes = new Map<string, FleetNode>();
  for (const t of input.threads) {
    const env = t.environmentId;
    if (t.archivedAt || t.deletedAt || !names.has(env)) continue;
    const id = key(env, t.id);
    const ref = { environmentId: env, threadId: t.id };
    const projectKey = key(env, t.projectId);
    const project = labels.get(projectKey);
    const raw = t.source;
    const parent = t.lineage?.parentThreadId;
    const s = stateOf(t, input.status(t));
    const latest = projections.get(id)?.visibleTurnItems?.at(-1)?.item;
    const activity = live(s) ? describe(latest) : "";
    nodes.set(id, {
      ...blank,
      children: [],
      id,
      ref,
      env,
      host: names.get(env) ?? env,
      parent: parent ? key(env, parent) : refKey(t.delegatedFrom),
      title: clean(t.title) || "Untitled thread",
      project: project?.isScratch ? "" : project?.title || "",
      projectKey,
      cwd: t.worktreePath || project?.workspaceRoot,
      pr: t.linkedPullRequest || t.branchPullRequest || raw?.pullRequests?.at(-1),
      provider: t.modelSelection?.instanceId || t.providerInstanceId,
      model: clean(t.modelSelection?.model || t.providerInstanceId),
      branch: t.branch,
      state: s,
      attention: t.hasPendingApprovals
        ? "Approval requested"
        : t.hasPendingUserInput
          ? "Question awaiting your answer"
          : t.pendingSubagentRequest === "approval"
            ? "Subagent needs approval"
            : t.pendingSubagentRequest === "user_input"
              ? "Subagent has a question"
              : null,
      updated: time(t.updatedAt),
      started: time(t.latestRun?.startedAt),
      subCount: t.runningSubagentCount || 0,
      open:
        t.settledAt == null &&
        t.settledOverride !== "settled" &&
        !(Date.parse(t.snoozedUntil ?? "") > Date.now()),
      run: t.latestRun?.runId,
      info:
        activity ||
        clean(raw?.lastError && s === "Failed" ? raw.lastError : raw?.latestVisibleMessage?.text),
    });
  }
  for (const [id, projection] of projections) {
    const root = nodes.get(id);
    if (!root || !projection) continue;
    const ids = new Map<string, string>();
    for (const a of projection.subagents ?? []) {
      const child =
        refKey(a.remoteChild) || (a.childThreadId ? key(root.env, a.childThreadId) : undefined);
      const existing = child ? nodes.get(child) : undefined;
      if (child && existing) {
        ids.set(a.id, child);
        if (child !== id) existing.parent ||= id;
      } else ids.set(a.id, key(root.env, [root.ref.threadId, a.id]));
    }
    for (const a of projection.subagents ?? []) {
      const aid = ids.get(a.id)!;
      if (nodes.has(aid) || (a.runId && root.run && a.runId !== root.run)) continue;
      const s = (a.status && SUBAGENT_STATUS[a.status]) || "Stopped";
      nodes.set(aid, {
        ...root,
        children: [],
        id: aid,
        parent: (a.parentNodeId && ids.get(a.parentNodeId)) || id,
        native: true,
        attention: null,
        ownerNodeId: a.id,
        title: clean(a.title || a.workflow?.name || a.prompt) || "Subagent",
        info: clean(a.progress || a.result),
        state: live(s) && !live(root.state) ? "Idle" : s,
        updated: time(a.updatedAt) || root.updated,
        started: time(a.startedAt),
        model: clean(a.model || a.modelSelection?.model || root.model),
        subCount: 0,
      });
    }
  }
  return { hosts, nodes };
}

export function filterGraph(
  { hosts, nodes }: FleetGraph,
  scope: FleetScope,
  query: string,
  now = Date.now(),
  machine = "",
  pins: ReadonlySet<string> = new Set(),
): FilteredGraph {
  const keep = new Set<string>();
  const matches = new Set<string>();
  const q = query.trim().toLowerCase();
  const cutoff = now - (scope === "7d" ? 7 : 1) * 86400000;
  for (const n of nodes.values()) {
    if (machine && n.env !== machine) continue;
    if (!pins.has(n.id) && !live(n.state) && (scope === "live" || n.updated < cutoff)) continue;
    if (
      q &&
      ![n.title, n.project, n.model, n.branch, n.host, n.info].join(" ").toLowerCase().includes(q)
    )
      continue;
    matches.add(n.id);
    for (
      let p: FleetNode | undefined = n;
      p && !keep.has(p.id);
      p = p.parent ? nodes.get(p.parent) : undefined
    )
      keep.add(p.id);
  }
  const visible = new Map<string, FleetNode>(
    [...keep].map((id) => [id, { ...nodes.get(id)!, children: [], context: !matches.has(id) }]),
  );
  const groups: FleetGroup[] = hosts.map((h, i) => ({ ...h, color: i % 4, roots: [], count: 0 }));
  const byEnv = new Map(groups.map((g) => [g.id, g]));
  const links: [FleetNode, FleetNode][] = [];
  for (const n of visible.values()) {
    const host = byEnv.get(n.env)!;
    if (!n.context) host.count++;
    const parent = n.parent ? visible.get(n.parent) : undefined;
    if (parent && parent.env !== n.env) links.push([parent, n]);
    if (parent && parent.env === n.env && parent !== n) {
      let p: FleetNode | undefined = parent;
      while (p && p !== n) p = p.ancestor;
      if (!p) {
        n.ancestor = parent;
        parent.children.push(n);
        continue;
      }
    }
    host.roots.push(n);
  }
  for (const g of groups) {
    g.roots.sort(
      (a, b) =>
        rank(a.state) - rank(b.state) ||
        (live(a.state) ? a.started - b.started : b.updated - a.updated) ||
        a.id.localeCompare(b.id),
    );
  }
  const shown = groups.filter((g) => g.roots.length);
  shown.sort(
    (a, b) =>
      Number(b.roots.some((n) => live(n.state))) - Number(a.roots.some((n) => live(n.state))),
  );
  return { groups: shown, links, visible, matches: matches.size };
}

export const HUB_HEIGHT = 108;
export const W = 304;
export const H = 184;

export interface FleetPath {
  d: string;
  color: number;
  active?: boolean;
  remote?: boolean;
}
export interface FleetHub extends FleetGroup {
  x: number;
  y: number;
}
export interface FleetLayout {
  width: number;
  height: number;
  cards: FleetNode[];
  hubs: FleetHub[];
  paths: FleetPath[];
}

export function layout(graph: FilteredGraph): FleetLayout {
  const paths: FleetPath[] = [];
  const cards: FleetNode[] = [];
  const hubs: FleetHub[] = [];
  let x = 0;
  let height = 0;
  const line = (d: string, g: FleetGroup, active = false) =>
    paths.push({ d, color: g.color, active });
  const drop = (from: number[], to: number[], mid: number) =>
    `M${from[0]} ${from[1]} C${from[0]} ${mid} ${to[0]} ${mid} ${to[0]} ${to[1]}`;
  for (const g of graph.groups) {
    const count = g.roots.length;
    const fan = count <= 3 && (graph.groups.length === 1 || count === 1);
    const cols = fan ? count : count <= 3 ? 1 : Math.min(5, Math.ceil(Math.sqrt(count / 1.65)));
    const width = cols * (W + 56) - (fan ? 56 : 28);
    const cx = x + width / 2;
    hubs.push({ ...g, x: cx, y: 0 });
    const rows = Array<number>(cols).fill(HUB_HEIGHT + (fan ? 82 : 52));
    const lastJoint = Array<number>(cols).fill(HUB_HEIGHT + 51);
    const place = (n: FleetNode, left: number, top: number, depth: number): number => {
      Object.assign(n, { x: left, y: top, w: W - depth * 22, h: H, color: g.color });
      cards.push(n);
      let bottom = top + H;
      for (const child of n.children) {
        const y = bottom + 16;
        const indent = depth < 5 ? 22 : 0;
        const spine = left + indent - 11;
        line(
          `M${indent ? spine : left + 10} ${top + H} Q${spine} ${top + H} ${spine} ${top + H + 8} V${y + H / 2 - 10} q0 10 10 10 h1`,
          g,
          live(child.state),
        );
        bottom = place(child, left + indent, y, Math.min(depth + 1, 5));
      }
      return bottom;
    };
    for (const n of g.roots) {
      const col = rows.indexOf(Math.min(...rows));
      const y = rows[col]!;
      const left = x + (fan ? 0 : 28) + col * (W + 56);
      const bus = left - 24;
      const first = y === HUB_HEIGHT + 52;
      if (fan) {
        n.topPort = true;
        line(drop([cx, HUB_HEIGHT], [left + W / 2, y], HUB_HEIGHT + 41), g, live(n.state));
      } else {
        if (first) line(drop([cx, HUB_HEIGHT], [bus, HUB_HEIGHT + 51], HUB_HEIGHT + 26), g);
        line(`M${bus} ${lastJoint[col]} V${y + H / 2 - 17} q0 17 17 17 h7`, g, live(n.state));
      }
      const bottom = place(n, left, y, 0);
      rows[col] = bottom + 24;
      lastJoint[col] = y + H / 2 - 17;
      height = Math.max(height, bottom);
    }
    if (!count) height = Math.max(height, 154);
    x += width + 72;
  }
  for (const [a, b] of graph.links) {
    const forward = a.x < b.x;
    const start = forward ? a.x + a.w : a.x;
    const end = forward ? b.x : b.x + b.w;
    const mid = (start + end) / 2;
    paths.push({
      d: `M${start} ${a.y + H / 2} C${mid} ${a.y + H / 2} ${mid} ${b.y + H / 2} ${end} ${b.y + H / 2}`,
      remote: true,
      color: a.color,
    });
  }
  return { width: Math.max(1, x - 72), height: Math.max(1, height), cards, hubs, paths };
}

export const FRAME_PAD = 22;
export const FRAME_HEAD = 64;
const hash = (id: string) => [...id].reduce((i, c) => (31 * i + c.charCodeAt(0)) >>> 0, 0) % 4;

export interface FleetFrame {
  id: string;
  env: string;
  loose: boolean;
  name: string;
  host: string;
  color: number;
  folded: boolean;
  active: boolean;
  count: number;
  members: FleetNode[];
  w: number;
  h: number;
  x: number;
  y: number;
  pad: number;
  head: number;
}
export interface FleetProjectLayout {
  width: number;
  height: number;
  hubs: FleetHub[];
  frames: FleetFrame[];
  cards: FleetNode[];
}

export function layoutProjects(
  graph: FilteredGraph,
  collapsed: Record<string, boolean> = {},
): FleetProjectLayout {
  const hubs: FleetHub[] = [];
  const frames: FleetFrame[] = [];
  const cards: FleetNode[] = [];
  let x = 0;
  let height = 0;
  const count = (n: FleetNode): number => 1 + n.children.reduce((s, c) => s + count(c), 0);
  const active = (n: FleetNode): boolean => live(n.state) || n.children.some(active);
  for (const g of graph.groups) {
    const blocks = new Map<string, FleetNode[]>();
    for (const n of g.roots) {
      if (!blocks.has(n.projectKey)) blocks.set(n.projectKey, []);
      blocks.get(n.projectKey)!.push(n);
    }
    const list: FleetFrame[] = [...blocks].map(([id, roots]) => {
      const loose = !roots[0]!.project;
      const pad = loose ? 0 : FRAME_PAD;
      const head = loose ? 0 : FRAME_HEAD;
      const folded = !loose && !!collapsed[id];
      const color = hash(id);
      const members: FleetNode[] = [];
      const cols = folded
        ? 1
        : roots.length <= 2
          ? roots.length
          : Math.min(3, Math.ceil(Math.sqrt(roots.length / 1.3)));
      const heights = Array<number>(cols).fill(0);
      const place = (n: FleetNode, left: number, top: number, depth: number): number => {
        Object.assign(n, {
          x: left,
          y: top,
          w: W - depth * 22,
          h: H,
          color: loose ? g.color : color,
          frame: loose ? null : id,
        });
        members.push(n);
        let bottom = top + H;
        for (const c of n.children)
          bottom = place(c, left + (depth < 5 ? 22 : 0), bottom + 16, Math.min(depth + 1, 5));
        return bottom;
      };
      if (!folded)
        for (const n of roots) {
          const col = heights.indexOf(Math.min(...heights));
          heights[col] = place(n, col * (W + 24), heights[col]!, 0) + 24;
        }
      const inner = folded ? 0 : Math.max(...heights) - 24;
      return {
        id,
        env: g.id,
        loose,
        name: roots[0]!.project,
        host: g.name,
        color,
        folded,
        active: roots.some(active),
        count: roots.reduce((s, n) => s + count(n), 0),
        members,
        w: loose ? cols * (W + 24) - 24 : Math.max(348, cols * (W + 24) - 24 + 2 * pad),
        h: folded ? 54 : inner + head + pad,
        x: 0,
        y: 0,
        pad,
        head,
      };
    });
    const wrap = Math.max(1100, ...list.map((b) => b.w));
    let rx = 0;
    let ry = HUB_HEIGHT + 64;
    let rowH = 0;
    let width = 0;
    for (const b of list) {
      if (rx && rx + b.w > wrap) {
        rx = 0;
        ry += rowH + 32;
        rowH = 0;
      }
      b.x = x + rx;
      b.y = ry;
      for (const n of b.members) {
        n.x += b.x + b.pad;
        n.y += b.y + b.head;
      }
      rx += b.w + 32;
      rowH = Math.max(rowH, b.h);
      width = Math.max(width, rx - 32);
      height = Math.max(height, ry + b.h);
      frames.push(b);
      cards.push(...b.members);
    }
    width = Math.max(width, 294);
    hubs.push({ ...g, x: x + width / 2, y: 0 });
    x += width + 96;
  }
  return { width: Math.max(1, x - 96), height: Math.max(1, height), hubs, frames, cards };
}
