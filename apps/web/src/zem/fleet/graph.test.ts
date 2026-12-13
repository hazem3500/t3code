// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { describe, expect, it } from "vite-plus/test";
import {
  H,
  filterGraph,
  key,
  layout,
  readGraph,
  type FleetProjection,
  type FleetThreadInput,
} from "./graph";

const now = Date.parse("2026-12-10T12:00:00.000Z");
type Row = Partial<FleetThreadInput> & { s?: string };

function load(rows: Row[], details = new Map<string, FleetProjection>()) {
  return readGraph(
    {
      machines: ["A", "B", "C"].map((environmentId) => ({
        environmentId,
        environmentLabel: environmentId,
        connectionState: "connected",
      })),
      projects: [{ environmentId: "A", id: 1, title: "Example" }],
      threads: rows.map((r) => ({
        environmentId: "A",
        projectId: 1,
        id: "root",
        title: "Root",
        updatedAt: new Date(now).toISOString(),
        latestRun: { status: "running", runId: "current" },
        ...r,
      })),
      status: (t) => (t as Row).s || "working",
    },
    details,
  );
}

describe("fleet graph", () => {
  it("shows native siblings, nested agents and shell-backed children once", () => {
    const data = load(
      [{}, { id: "child", lineage: { parentThreadId: "root" } }],
      new Map([
        [
          key("A", "root"),
          {
            subagents: [
              { id: "one", childThreadId: "child" },
              { id: "two", title: "Nested", parentNodeId: "one", status: "running" },
              { id: "three", runId: "previous" },
            ],
          },
        ],
      ]),
    );
    const graph = filterGraph(data, "live", "Nested");
    expect(graph.matches).toBe(1);
    expect(data.nodes.size).toBe(3);
    expect(graph.groups).toHaveLength(1);
    const result = layout(graph);
    expect(result.cards.map((n) => n.title)).toEqual(["Root", "Root", "Nested"]);
    expect(result.cards[2]!.ref.threadId).toBe("root");
    expect(result.cards[2]!.parent).toBe(key("A", "child"));
  });

  it("keeps distinct thread ids and a remote edge for cross-machine delegation", () => {
    const data = load([
      { s: "ready", latestRun: { status: "completed" } },
      { environmentId: "B", delegatedFrom: { environmentId: "A", threadId: "root" } },
    ]);
    const result = layout(filterGraph(data, "live", "", now, "B"));
    expect(result.hubs).toHaveLength(2);
    expect(result.paths.filter((p) => p.remote)).toHaveLength(1);
    expect(result.cards[0]!.id).not.toBe(result.cards[1]!.id);
  });

  it("applies scope, search, hidden hosts and archived threads", () => {
    const d = load([
      { id: "archived", archivedAt: "yesterday" },
      {
        s: "ready",
        latestRun: { status: "completed" },
        updatedAt: new Date(now - 2 * 86400000).toISOString(),
      },
      { id: "waiting", s: "approval" },
    ]);
    expect(filterGraph(d, "24h", "", now).matches).toBe(1);
    expect(filterGraph(d, "7d", "Example", now).matches).toBe(2);
    expect(filterGraph(d, "7d", "", now, "C").matches).toBe(0);
    expect(filterGraph(d, "live", "", now).visible.get(key("A", "waiting"))!.state).toBe(
      "Approval",
    );
  });

  it("lays out 96 rows with a cycle and repeated ids without overlaps", () => {
    const rows = Array.from({ length: 96 }, (_, i) => ({
      id: String(i % 48),
      environmentId: i < 48 ? "A" : "B",
      lineage: { parentThreadId: i % 48 === 0 ? "1" : i % 3 === 0 ? null : String((i % 48) - 1) },
    }));
    const { cards, paths } = layout(filterGraph(load(rows), "live", ""));
    expect(cards).toHaveLength(96);
    for (const [i, a] of cards.entries())
      for (const b of cards.slice(i + 1))
        expect(Math.abs(a.y - b.y) >= H || a.x + a.w <= b.x || b.x + b.w <= a.x).toBe(true);
    expect(paths.every((p) => !p.d.includes("NaN"))).toBe(true);
  });

  it("attention follows explicit questions and approvals and excludes mirrored native children", () => {
    const { nodes } = load(
      [
        { s: "approval", pendingSubagentRequest: "approval" },
        { id: "question", s: "input", hasPendingUserInput: true },
        { id: "limit", s: "limited" },
        { id: "guest", s: "request" },
        { id: "old", s: "input" },
      ],
      new Map([[key("A", "root"), { subagents: [{ id: "one", status: "running" }] }]]),
    );
    expect([...nodes.values()].filter((n) => n.attention).map((n) => n.ref.threadId)).toEqual([
      "root",
      "question",
    ]);
    expect(nodes.get(key("A", "guest"))!.state).toBe("Message");
  });
});
