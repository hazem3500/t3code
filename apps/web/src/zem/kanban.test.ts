import { describe, expect, it } from "vite-plus/test";

import {
  zemBuildKanban,
  zemFindBoardLink,
  zemKanbanColumn,
  zemKanbanIsRunning,
  zemPrimaryPr,
  zemPrSignals,
  type ZemKanbanPr,
  type ZemKanbanThread,
} from "./kanban";

const NOW = new Date("2026-12-10T12:00:00Z");

function thread(patch: Partial<Record<keyof ZemKanbanThread, unknown>> = {}): ZemKanbanThread {
  return {
    id: "t1",
    environmentId: "e1",
    projectId: "p1",
    title: "A thread",
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "t1" },
    archivedAt: null,
    deletedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    remoteWorking: false,
    pendingBackgroundTasks: [],
    settledOverride: null,
    settledAt: null,
    snoozedUntil: null,
    updatedAt: "2026-12-10T11:00:00Z",
    createdAt: "2026-12-10T10:00:00Z",
    latestRun: null,
    pullRequests: [],
    branchPullRequest: null,
    linkedPullRequest: null,
    runningSubagentCount: 0,
    ...patch,
  } as unknown as ZemKanbanThread;
}

const running = { status: "running", activeRunId: "r1", updatedAt: "2026-12-10T11:00:00Z" };

function pr(state: string, extra: Record<string, unknown> = {}) {
  return {
    host: "github.com",
    repository: "hazem3500/notes",
    number: 12,
    url: "https://github.com/hazem3500/notes/pull/12",
    source: "created",
    linkedAt: "2026-12-10T10:00:00Z",
    snapshot: {
      state,
      title: "Fix",
      headBranch: "fix",
      baseBranch: "main",
      isDraft: false,
      updatedAt: null,
      syncedAt: "2026-12-10T10:00:00Z",
      ...extra,
    },
    stack: null,
  };
}

describe("zemKanbanColumn", () => {
  it("puts a running agent in Working", () => {
    expect(zemKanbanColumn(thread({ runtime: running }), NOW)?.column).toBe("working");
  });

  it("puts approvals and questions in Waiting on you, even while running", () => {
    expect(
      zemKanbanColumn(thread({ runtime: running, hasPendingApprovals: true }), NOW),
    ).toMatchObject({ column: "waiting", reason: "Needs your approval" });
    expect(zemKanbanColumn(thread({ hasPendingUserInput: true }), NOW)?.reason).toBe(
      "Asked you a question",
    );
  });

  it("puts an idle thread with an open PR in review, with the PR's state as the reason", () => {
    expect(
      zemKanbanColumn(thread({ pullRequests: [pr("open", { checksState: "failing" })] }), NOW),
    ).toMatchObject({ column: "review", reason: "Checks failing" });
  });

  it("keeps a running thread in Working even when its PR is open", () => {
    expect(
      zemKanbanColumn(thread({ runtime: running, pullRequests: [pr("open")] }), NOW)?.column,
    ).toBe("working");
  });

  it("puts settled threads and merged PRs in Done", () => {
    expect(
      zemKanbanColumn(
        thread({ settledOverride: "settled", settledAt: "2026-12-09T12:00:00Z" }),
        NOW,
      ),
    ).toMatchObject({ column: "done", reason: "Marked done" });
    expect(
      zemKanbanColumn(
        thread({ pullRequests: [pr("merged", { mergedAt: "2026-12-10T09:00:00Z" })] }),
        NOW,
      ),
    ).toMatchObject({ column: "done", reason: "PR merged" });
  });

  it("drops Done threads older than a week", () => {
    expect(
      zemKanbanColumn(
        thread({ settledOverride: "settled", settledAt: "2026-11-20T12:00:00Z" }),
        NOW,
      ),
    ).toBeNull();
  });

  it("puts an idle, unsettled thread without a PR in Waiting on you", () => {
    expect(zemKanbanColumn(thread(), NOW)?.column).toBe("waiting");
  });

  it("hides archived, snoozed and worker threads", () => {
    expect(zemKanbanColumn(thread({ archivedAt: "2026-12-10T00:00:00Z" }), NOW)).toBeNull();
    expect(zemKanbanColumn(thread({ snoozedUntil: "2026-12-11T00:00:00Z" }), NOW)).toBeNull();
    expect(
      zemKanbanColumn(
        thread({
          lineage: { parentThreadId: "t0", relationshipToParent: "subagent", rootThreadId: "t0" },
        }),
        NOW,
      ),
    ).toBeNull();
  });
});

describe("zemPrimaryPr", () => {
  it("prefers an open PR over a merged one", () => {
    const merged = { ...pr("merged"), number: 30 };
    const open = { ...pr("open"), number: 12 };
    expect(zemPrimaryPr(thread({ pullRequests: [merged, open] }))?.number).toBe(12);
  });

  it("falls back to the branch PR with an unknown state", () => {
    expect(
      zemPrimaryPr(
        thread({
          branchPullRequest: { projectId: "p1", repository: "r", number: 4, url: "u" },
        }),
      ),
    ).toMatchObject({ number: 4, state: null });
  });
});

describe("zemBuildKanban", () => {
  it("counts running worker threads on their parent card", () => {
    const parent = thread({ id: "p", runtime: running });
    const worker = thread({
      id: "w",
      runtime: running,
      lineage: { parentThreadId: "p", relationshipToParent: "subagent", rootThreadId: "p" },
    });
    const board = zemBuildKanban([parent, worker], NOW);
    expect(board.working).toHaveLength(1);
    expect(board.working[0]?.workers).toBe(1);
  });

  it("applies the space filter", () => {
    const work = thread({ id: "a", projectId: "work" });
    const personal = thread({ id: "b", projectId: "home" });
    const board = zemBuildKanban([work, personal], NOW, (t) => t.projectId === "work");
    expect(board.waiting.map((card) => card.thread.id)).toEqual(["a"]);
  });
});

describe("zemFindBoardLink", () => {
  it("finds a Board card link on the configured Board and trims punctuation", () => {
    expect(
      zemFindBoardLink(
        "Decision is on https://board.example.com/?card=42.",
        "https://board.example.com/",
      ),
    ).toBe("https://board.example.com/?card=42");
  });

  it("ignores other hosts, links without a card, and an unset Board", () => {
    expect(
      zemFindBoardLink("see https://other.example.com/?card=1", "https://b.example.com"),
    ).toBeNull();
    expect(
      zemFindBoardLink("see https://b.example.com/settings", "https://b.example.com"),
    ).toBeNull();
    expect(zemFindBoardLink("see https://b.example.com/?card=1", "")).toBeNull();
  });
});

describe("zemKanbanIsRunning", () => {
  it("is true only for a working card whose agent runs", () => {
    expect(zemKanbanIsRunning({ column: "working", reason: "Agent running" })).toBe(true);
    expect(zemKanbanIsRunning({ column: "working", reason: "Starting up" })).toBe(true);
    expect(zemKanbanIsRunning({ column: "working", reason: "Waiting on another thread" })).toBe(
      false,
    );
    expect(zemKanbanIsRunning({ column: "working", reason: "Reconnecting" })).toBe(false);
    expect(zemKanbanIsRunning({ column: "done", reason: "Agent running" })).toBe(false);
  });
});

describe("zemPrSignals", () => {
  const base: ZemKanbanPr = {
    number: 7,
    url: "https://github.com/example/acme/pull/7",
    state: "open",
    isDraft: false,
    checks: null,
    review: null,
    closedAt: null,
    title: "Change",
    additions: 10,
    deletions: 2,
    mergeability: null,
  };
  it("lists the worst news first", () => {
    const signals = zemPrSignals({
      ...base,
      checks: "failing",
      review: "approved",
      mergeability: "conflicting",
    });
    expect(signals.map((signal) => signal.label)).toEqual(["Conflicts", "Checks fail", "Approved"]);
  });
  it("says checks are running and a review is needed", () => {
    const signals = zemPrSignals({ ...base, checks: "pending", review: "review-required" });
    expect(signals.map((signal) => [signal.label, signal.tone])).toEqual([
      ["Checks running", "wait"],
      ["Needs review", "quiet"],
    ]);
  });
  it("shows nothing for merged or closed PRs", () => {
    expect(zemPrSignals({ ...base, state: "merged", checks: "failing" })).toEqual([]);
    expect(zemPrSignals({ ...base, state: "closed" })).toEqual([]);
  });
  it("reads title, size and mergeability from the snapshot", () => {
    const pr = zemPrimaryPr({
      pullRequests: [
        {
          number: 9,
          url: "https://github.com/example/acme/pull/9",
          source: "created",
          snapshot: {
            state: "open",
            title: "CSV export",
            isDraft: false,
            additions: 120,
            deletions: 8,
            mergeability: "conflicting",
          },
        },
      ],
    } as unknown as ZemKanbanThread);
    expect(pr).toMatchObject({ title: "CSV export", additions: 120, deletions: 8 });
    expect(pr?.mergeability).toBe("conflicting");
  });
});
