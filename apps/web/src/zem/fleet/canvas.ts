// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import {
  FRAME_HEAD,
  FRAME_PAD,
  H,
  HUB_HEIGHT,
  key,
  layout,
  layoutProjects,
  live,
  type FilteredGraph,
  type FleetFrame,
  type FleetHub,
  type FleetNode,
  type FleetPath,
} from "./graph";

import { randomUUID } from "../../lib/utils";

export const storageKey = "fleet.canvas.v1";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FleetTile extends Partial<Box> {
  id: string;
  type: string;
  owner?: string;
  text?: string;
  floating?: boolean;
  last?: { x: number; y: number };
  color?: number;
  tasks?: { id?: string; text: string; done: boolean }[];
  photos?: string[];
  url?: string;
  env?: string;
  cwd?: string;
  threadId?: string;
  terminalId?: string;
  deviceId?: string;
  hostId?: string;
}
export interface FrameSpot extends Box {
  frame?: string | null;
}
export interface FleetBoard {
  layout: 2;
  projects: boolean;
  pins: Record<string, boolean>;
  positions: Record<string, Box>;
  grouped: Record<string, FrameSpot>;
  frames: Record<string, { x: number; y: number }>;
  collapsed: Record<string, boolean>;
  tiles: Record<string, FleetTile>;
  previews: Record<string, string>;
}

export const newBoard = (): FleetBoard => ({
  layout: 2,
  projects: false,
  pins: {},
  positions: {},
  grouped: {},
  frames: {},
  collapsed: {},
  tiles: {},
  previews: {},
});

export function kept(state: FleetBoard) {
  const ids = new Set(Object.keys(state.pins));
  for (const tile of Object.values(state.tiles)) if (tile.owner) ids.add(tile.owner);
  for (const id of ids) {
    const [env, ref] = JSON.parse(id) as [string, unknown];
    if (Array.isArray(ref)) ids.add(key(env, ref[0] as string));
  }
  return ids;
}

export function geometry({ x, y, w, h }: Box, origin = { x: 0, y: 0 }): Box {
  return { x: x - origin.x, y: y - origin.y, w, h };
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w + 12 && b.x < a.x + a.w + 12 && a.y < b.y + b.h + 12 && b.y < a.y + a.h + 12;

function clearBelow(box: Box, used: readonly Box[]) {
  let other: Box | undefined;
  while ((other = used.find((b) => overlaps(box, b)))) box.y = other.y + other.h + 20;
}

export function bounds(items: readonly Box[]) {
  if (!items.length) return { left: 0, top: 0, width: 1, height: 1 };
  const left = Math.min(...items.map((b) => b.x));
  const top = Math.min(...items.map((b) => b.y));
  return {
    left,
    top,
    width: Math.max(...items.map((b) => b.x + b.w)) - left,
    height: Math.max(...items.map((b) => b.y + b.h)) - top,
  };
}

export const NOTE_SIZE = [300, 232] as const;

export function newNote(
  owner: Box & { id: string },
  surface: {
    cards: readonly (Box & { fixed?: boolean })[];
    tiles: readonly Box[];
    hubs: readonly Box[];
  },
): FleetTile & Box {
  const [w, h] = NOTE_SIZE;
  const box = { x: owner.x + owner.w + 34, y: owner.y, w, h };
  const used = [...surface.cards, ...surface.tiles, ...surface.hubs];
  const options = [
    box,
    { ...box, x: owner.x, y: owner.y + owner.h + 32 },
    { ...box, x: owner.x - w - 34 },
    { ...box, x: owner.x, y: owner.y - h - 32 },
  ];
  const fixed = [...surface.tiles, ...surface.hubs, ...surface.cards.filter((n) => n.fixed)];
  const target =
    options.find((b) => !used.some((a) => overlaps(a, b))) ||
    options.find((b) => !fixed.some((a) => overlaps(a, b))) ||
    box;
  clearBelow(target, fixed);
  return { id: randomUUID(), type: "note", owner: owner.id, text: "", ...geometry(target, owner) };
}

export interface FleetEdge extends FleetPath {
  remote: boolean;
  active: boolean;
}

type Rect = Box & { color?: number };

function edge(a: Rect, b: Rect, active: boolean, remote = false): FleetEdge {
  const ax = a.x + a.w / 2;
  const bx = b.x + b.w / 2;
  const ay = a.y + a.h / 2;
  const by = b.y + b.h / 2;
  const dx = Math.sign(bx - ax);
  const dy = Math.sign(by - ay);
  const midX = (ax + (dx * a.w) / 2 + bx - (dx * b.w) / 2) / 2;
  const midY = (ay + (dy * a.h) / 2 + by - (dy * b.h) / 2) / 2;
  return {
    color: a.color ?? 0,
    active,
    remote,
    d:
      Math.abs(ay - by) >= (a.h + b.h) / 2
        ? `M${ax} ${ay + (dy * a.h) / 2} C${ax} ${midY} ${bx} ${midY} ${bx} ${by - (dy * b.h) / 2}`
        : `M${ax + (dx * a.w) / 2} ${ay} C${midX} ${ay} ${midX} ${by} ${bx - (dx * b.w) / 2} ${by}`,
  };
}

function freeTiles(state: FleetBoard, allNodes: ReadonlyMap<string, FleetNode>, query: string) {
  const tiles: (FleetTile & Box)[] = [];
  const q = query.toLowerCase();
  for (const tile of Object.values(state.tiles)) {
    if (tile.floating) continue;
    if (tile.owner && (tile.type !== "note" || allNodes.has(tile.owner) || !tile.last)) continue;
    if (q && tile.type === "note" && !tile.text?.toLowerCase().includes(q)) continue;
    tiles.push({ x: 0, y: 0, w: 0, h: 0, ...tile, color: 3, ...(tile.owner ? tile.last : null) });
  }
  return tiles;
}

function pinnedTiles(
  state: FleetBoard,
  allNodes: ReadonlyMap<string, FleetNode>,
  index: ReadonlyMap<string, FleetNode>,
) {
  const tiles: (FleetTile & Box)[] = [];
  for (const tile of Object.values(state.tiles)) {
    if (!tile.floating || !tile.owner) continue;
    const owner = index.get(tile.owner);
    const base = { x: 0, y: 0, w: 0, h: 0, ...tile };
    if (owner)
      tiles.push({
        ...base,
        x: owner.x + (tile.x ?? 0),
        y: owner.y + (tile.y ?? 0),
        color: owner.color,
      });
    else if (!allNodes.has(tile.owner) && tile.last)
      tiles.push({ ...base, ...tile.last, color: 3 });
  }
  return tiles;
}

export interface FleetSurface {
  cards: FleetNode[];
  hubs: (FleetHub & Box)[];
  frames: (Omit<FleetFrame, "members"> & { origin: { x: number; y: number } })[];
  tiles: (FleetTile & Box)[];
  paths: FleetPath[];
  left: number;
  top: number;
  width: number;
  height: number;
}

function finish(
  cards: FleetNode[],
  hubs: (FleetHub & Box)[],
  frames: FleetSurface["frames"],
  tiles: FleetSurface["tiles"],
  paths: FleetPath[],
): FleetSurface {
  const index = new Map(cards.map((n) => [n.id, n]));
  for (const t of tiles) {
    const owner = t.owner ? index.get(t.owner) : undefined;
    if (owner) paths.push(edge(owner, t, true));
  }
  return { cards, hubs, frames, tiles, paths, ...bounds([...cards, ...hubs, ...frames, ...tiles]) };
}

const hubBox = (g: FleetHub): FleetHub & Box => ({ ...g, x: g.x - 147, w: 294, h: HUB_HEIGHT });

export function arrange(
  graph: FilteredGraph,
  state: FleetBoard,
  allNodes: ReadonlyMap<string, FleetNode>,
  query = "",
): FleetSurface {
  if (state.projects) return arrangeProjects(graph, state, allNodes, query);
  const base = layout(graph);
  const cards: FleetNode[] = [];
  const paths: FleetPath[] = [];
  const hubs = base.hubs.map(hubBox);
  const free = freeTiles(state, allNodes, query);
  let changed = false;
  const occupied: Box[] = [...hubs];
  const place = (n: FleetNode & { fixed?: boolean }, saved?: Box) => {
    n.h = H;
    if (saved) {
      if (n.x !== saved.x || n.y !== saved.y || n.w !== saved.w || n.h !== saved.h) changed = true;
      Object.assign(n, saved);
      n.fixed = true;
    } else if (changed) {
      const initial = n.y;
      clearBelow(n, occupied);
      if (initial !== n.y) changed = true;
    }
    occupied.push(n);
    cards.push(n);
  };
  for (const n of base.cards) if (state.positions[n.id]) place(n, state.positions[n.id]);
  for (const n of base.cards) if (!state.positions[n.id]) place(n);
  const index = new Map(cards.map((n) => [n.id, n]));
  const hosts = new Map(hubs.map((h) => [h.id, h]));
  if (!changed) paths.push(...base.paths);
  else
    for (const n of cards) {
      const parent: (Rect & { env?: string }) | undefined =
        (n.parent ? index.get(n.parent) : undefined) || hosts.get(n.env);
      if (parent && parent !== n) {
        n.topPort = parent.y + parent.h <= n.y;
        paths.push(edge(parent, n, live(n.state), !!parent.env && parent.env !== n.env));
      }
    }
  const tiles = [...free, ...pinnedTiles(state, allNodes, index)];
  return finish(cards, hubs, [], tiles, paths);
}

function arrangeProjects(
  graph: FilteredGraph,
  state: FleetBoard,
  allNodes: ReadonlyMap<string, FleetNode>,
  query: string,
): FleetSurface {
  const base = layoutProjects(graph, query ? {} : state.collapsed);
  const hubs = base.hubs.map(hubBox);
  const cards: FleetNode[] = [];
  const frames: FleetSurface["frames"] = [];
  const paths: FleetPath[] = [];
  const taken: Box[] = [...hubs];
  const order = [...base.frames].sort(
    (a, b) => Number(!!state.frames[b.id]) - Number(!!state.frames[a.id]),
  );
  for (const f of order) {
    const manual = !f.loose ? state.frames[f.id] : undefined;
    const origin = f.loose ? { x: 0, y: 0 } : manual ? { ...manual } : { x: f.x, y: f.y };
    for (const n of f.members as (FleetNode & { fixed?: boolean })[]) {
      const spot = state.grouped[n.id];
      const saved = spot && spot.frame === (f.loose ? null : f.id) ? spot : null;
      if (saved) {
        Object.assign(n, { x: origin.x + saved.x, y: origin.y + saved.y, w: saved.w, h: saved.h });
        n.fixed = true;
      } else if (!f.loose) {
        n.x += origin.x - f.x;
        n.y += origin.y - f.y;
      }
    }
    const rect: Box = { x: f.x, y: f.y, w: f.w, h: f.h };
    if (f.loose) {
      const auto = (f.members as (FleetNode & { fixed?: boolean })[]).filter((n) => !n.fixed);
      if (auto.length) {
        const area = bounds(auto);
        const box = { x: area.left, y: area.top, w: area.width, h: area.height };
        const before = box.y;
        clearBelow(box, taken);
        for (const n of auto) n.y += box.y - before;
      }
      taken.push(...f.members);
      cards.push(...f.members);
      continue;
    }
    Object.assign(rect, { x: origin.x, y: origin.y });
    if (f.members.length) {
      const a = bounds(f.members);
      rect.x = a.left - FRAME_PAD;
      rect.y = a.top - FRAME_HEAD;
      rect.w = Math.max(348, a.width + 2 * FRAME_PAD);
      rect.h = a.height + FRAME_HEAD + FRAME_PAD;
    }
    if (!manual) {
      const before = rect.y;
      clearBelow(rect, taken);
      const dy = rect.y - before;
      origin.y += dy;
      for (const n of f.members) n.y += dy;
    }
    taken.push(rect);
    const { members: _members, ...rest } = f;
    frames.push({ ...rest, origin, ...rect });
    cards.push(...f.members);
  }
  const index = new Map(cards.map((n) => [n.id, n]));
  const hosts = new Map(hubs.map((h) => [h.id, h]));
  for (const f of frames) {
    const hub = hosts.get(f.env);
    if (hub) paths.push({ ...edge(hub, f, f.active), color: hub.color });
  }
  for (const n of cards) {
    const parent: (Rect & { env?: string }) | undefined | false =
      (n.parent ? index.get(n.parent) : undefined) || (!n.frame && hosts.get(n.env));
    if (parent && parent !== n) {
      n.topPort = parent.y + parent.h <= n.y;
      paths.push(edge(parent, n, live(n.state), !!parent.env && parent.env !== n.env));
    }
  }
  const tiles = [...freeTiles(state, allNodes, query), ...pinnedTiles(state, allNodes, index)];
  return finish(cards, hubs, frames, tiles, paths);
}
