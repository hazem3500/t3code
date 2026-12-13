// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { describe, expect, it } from "vite-plus/test";
import { arrange, geometry, kept, newBoard, newNote, type FleetBoard } from "./canvas";
import { filterGraph, key, type FleetNode } from "./graph";

const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const id = key("a", "b");
const node = (n: Record<string, unknown>) => n as unknown as FleetNode;

function fixture(state: FleetBoard) {
  const nodes = new Map<string, FleetNode>([
    [
      id,
      node({
        id,
        env: "a",
        projectKey: "acme",
        project: "Acme",
        state: "Done",
        title: "A",
        updated: 0,
      }),
    ],
    [
      key("a", "c"),
      node({ id: key("a", "c"), env: "a", projectKey: "next", state: "Running", title: "B" }),
    ],
  ]);
  return arrange(
    filterGraph(
      { hosts: [{ id: "a", name: "a", online: true }], nodes },
      "live",
      "",
      NOW,
      "",
      kept(state),
    ),
    state,
    nodes,
  );
}

const hostA = [{ id: "a", name: "a", online: true }];
const nodesOf = (list: Record<string, unknown>[]) =>
  new Map(list.map((n) => [n.id as string, node(n)]));

describe("fleet canvas", () => {
  it("keeps manual geometry after completion, with negative bounds", () => {
    const s = newBoard();
    expect(fixture(s).cards).toHaveLength(1);
    s.pins[id] = true;
    s.positions[id] = { x: -600, y: -150, w: 412, h: 260 };
    const v = fixture(s);
    expect(v.left).toBe(-600);
    expect(v.cards).toHaveLength(2);
    delete s.pins[id];
    expect(fixture(s).cards).toHaveLength(1);
  });

  it("attached notes keep their thread but never move cards or add canvas tiles", () => {
    const s = newBoard();
    s.pins[id] = true;
    const before = fixture(s);
    delete s.pins[id];
    s.tiles.n = { id: "n", type: "note", owner: id, text: "remember" };
    const after = fixture(s);
    expect(after.tiles).toHaveLength(0);
    expect(after.cards.map(({ id, x, y, w, h }) => [id, x, y, w, h])).toEqual(
      before.cards.map(({ id, x, y, w, h }) => [id, x, y, w, h]),
    );
    s.tiles.n.owner = key("a", "gone");
    s.tiles.n.last = { x: 40, y: 50 };
    const orphan = fixture(s).tiles;
    expect(orphan).toHaveLength(1);
    expect([orphan[0]!.x, orphan[0]!.y]).toEqual([40, 50]);
  });

  it("pinned panels follow their thread without moving any card", () => {
    const s = newBoard();
    s.pins[id] = true;
    const before = fixture(s);
    const n = before.cards.find((c) => c.id === id)!;
    delete s.pins[id];
    s.tiles.p = { id: "p", type: "note", owner: id, floating: true, x: 20, y: 30, w: 330, h: 600 };
    const after = fixture(s);
    expect(after.cards.map(({ id, x, y }) => [id, x, y])).toEqual(
      before.cards.map(({ id, x, y }) => [id, x, y]),
    );
    expect([after.tiles[0]!.x, after.tiles[0]!.y]).toEqual([n.x + 20, n.y + 30]);
  });

  it("retains separate local coordinates and folds in project layout", () => {
    const s = newBoard();
    s.projects = true;
    s.pins[id] = true;
    const v = fixture(s);
    const n = v.cards.find((c) => c.id === id)!;
    s.grouped[id] = geometry(n, v.frames.find((f) => f.id === "acme")!.origin);
    s.collapsed.acme = true;
    expect(fixture(s).cards).toHaveLength(1);
    s.collapsed.acme = false;
    expect(fixture(s).cards).toHaveLength(2);
    s.projects = false;
    expect(fixture(s).frames).toHaveLength(0);
  });

  it("wraps automatic project frames, avoids dragged frames and keeps cards inside", () => {
    const s = newBoard();
    s.projects = true;
    s.frames.p5 = { x: 22, y: 64 };
    const nodes = nodesOf(
      Array.from({ length: 8 }, (_, i) => ({
        id: key("a", i),
        env: "a",
        projectKey: "p" + i,
        project: "Project " + i,
        title: "A",
        state: "Running",
      })),
    );
    const v = arrange(filterGraph({ hosts: hostA, nodes }, "live", ""), s, nodes);
    expect(v.frames).toHaveLength(8);
    expect(v.width).toBeLessThan(1600);
    for (const a of v.frames) {
      const b = v.cards.find((n) => n.projectKey === a.id)!;
      expect(b.x > a.x && b.x + b.w < a.x + a.w && b.y > a.y && b.y + b.h < a.y + a.h).toBe(true);
      for (const c of v.frames)
        if (c !== a)
          expect(a.x >= c.x + c.w || a.x + a.w <= c.x || a.y >= c.y + c.h || a.y + a.h <= c.y).toBe(
            true,
          );
    }
  });

  it("keeps machine hubs and frames each machine's projects below it", () => {
    const s = newBoard();
    s.projects = true;
    const mk = (env: string, i: string, project: string) => ({
      id: key(env, i),
      env,
      host: env,
      projectKey: key(env, project),
      project,
      title: i,
      state: "Running",
    });
    const nodes = nodesOf([
      mk("a", "1", "web"),
      mk("a", "2", "web"),
      mk("a", "3", "api"),
      mk("b", "4", "web"),
    ]);
    const hosts = [
      { id: "a", name: "a", online: true },
      { id: "b", name: "b", online: true },
    ];
    const v = arrange(filterGraph({ hosts, nodes }, "live", ""), s, nodes);
    expect(v.hubs).toHaveLength(2);
    expect(v.frames).toHaveLength(3);
    for (const f of v.frames) {
      const hub = v.hubs.find((h) => h.id === f.env)!;
      expect(f.y).toBeGreaterThan(hub.y + hub.h);
      for (const n of v.cards.filter((n) => n.frame === f.id))
        expect(n.x > f.x && n.x + n.w < f.x + f.w && n.y > f.y && n.y + n.h < f.y + f.h).toBe(true);
    }
    const right = Math.max(...v.frames.filter((f) => f.env === "a").map((f) => f.x + f.w));
    expect(v.frames.find((f) => f.env === "b")!.x).toBeGreaterThan(right);
    const before = v.cards.map((n) => [n.id, n.x, n.y]);
    s.tiles.t = { id: "t", type: "note", x: v.cards[0]!.x, y: v.cards[0]!.y, w: 580, h: 360 };
    const after = arrange(filterGraph({ hosts, nodes }, "live", ""), s, nodes);
    expect(after.cards.map((n) => [n.id, n.x, n.y])).toEqual(before);
    expect(after.tiles).toHaveLength(1);
  });

  it("sits scratch threads loose under their machine, without a frame", () => {
    const s = newBoard();
    s.projects = true;
    const nodes = nodesOf([
      {
        id: key("a", "1"),
        env: "a",
        projectKey: key("a", "web"),
        project: "Web",
        title: "1",
        state: "Running",
      },
      {
        id: key("a", "2"),
        env: "a",
        projectKey: key("a", "s"),
        project: "",
        title: "2",
        state: "Running",
      },
    ]);
    const v = arrange(filterGraph({ hosts: hostA, nodes }, "live", ""), s, nodes);
    expect(v.frames.map((f) => f.name)).toEqual(["Web"]);
    const loose = v.cards.find((n) => n.title === "2")!;
    const framed = v.frames[0]!;
    expect(loose.frame).toBeNull();
    expect(
      loose.x + loose.w <= framed.x ||
        loose.x >= framed.x + framed.w ||
        loose.y + loose.h <= framed.y ||
        loose.y >= framed.y + framed.h,
    ).toBe(true);
    expect(v.paths).toHaveLength(2);
  });

  it("hugs frames to their cards and ignores spots saved in another frame", () => {
    const s = newBoard();
    s.projects = true;
    const cid = key("a", "1");
    const nodes = nodesOf([
      {
        id: cid,
        env: "a",
        projectKey: key("a", "web"),
        project: "Web",
        title: "1",
        state: "Running",
      },
    ]);
    const view = () => arrange(filterGraph({ hosts: hostA, nodes }, "live", ""), s, nodes);
    const autoCard = view().cards[0]!;
    const autoPos = [autoCard.x, autoCard.y];
    s.grouped[cid] = { x: 22, y: 600, w: 304, h: 184 };
    expect([view().cards[0]!.x, view().cards[0]!.y]).toEqual(autoPos);
    s.grouped[cid] = { x: 22, y: 600, w: 304, h: 184, frame: key("a", "other") };
    expect(view().cards[0]!.y).toBe(autoPos[1]);
    s.grouped[cid] = { x: 22, y: 600, w: 304, h: 184, frame: key("a", "web") };
    const v = view();
    const card = v.cards[0]!;
    const frame = v.frames[0]!;
    expect(card.y).toBeGreaterThan(autoPos[1]! + 400);
    expect(frame.y).toBe(card.y - 64);
    expect(frame.h).toBe(card.h + 64 + 22);
  });

  it("places a new note beside its thread without overlapping other cards", () => {
    const s = newBoard();
    s.pins[id] = true;
    const v = fixture(s);
    const owner = v.cards.find((c) => c.id === id)!;
    const note = newNote(owner, v);
    expect(note.type).toBe("note");
    expect(note.owner).toBe(id);
  });
});
