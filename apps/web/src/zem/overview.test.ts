import { describe, expect, it } from "vite-plus/test";

import {
  boardLinks,
  changeSummary,
  pullRequestChip,
  pullRequestStatus,
  relatedSummary,
  relatedWork,
  statusHeadline,
  uniqueTitle,
  type RelatedPullRequest,
  waitingElsewhere,
  pendingDecisions,
  todoProgress,
  type WaitingShell,
} from "./overview";

describe("pendingDecisions", () => {
  it("lists open approvals and questions with their text", () => {
    const decisions = pendingDecisions(
      [
        { id: "r1", kind: "command", status: "pending" },
        { id: "r2", kind: "user_input", status: "pending" },
        { id: "r3", kind: "command", status: "resolved" },
        { id: "r4", kind: "file_change", status: "pending" },
      ],
      [
        { type: "approval_request", requestId: "r1", prompt: "Run pnpm test\nmore", title: null },
        {
          type: "user_input_request",
          requestId: "r2",
          questions: [{ header: "Pick", question: "Ship to staging?" }],
        },
      ],
    );
    expect(decisions).toEqual([
      { id: "r1", kind: "approval", text: "Run pnpm test" },
      { id: "r2", kind: "question", text: "Ship to staging?" },
      { id: "r4", kind: "approval", text: "Approval needed" },
    ]);
  });
});

describe("todoProgress", () => {
  it("reads the latest list", () => {
    expect(todoProgress([])).toBeNull();
    expect(
      todoProgress([
        { type: "todo_list", steps: [{ text: "old", status: "pending" }] },
        {
          type: "todo_list",
          steps: [
            { text: "a", status: "completed" },
            { text: "b", status: "running" },
            { text: "c", status: "pending" },
          ],
        },
      ]),
    ).toEqual({ done: 1, total: 3, current: "b" });
  });
});

describe("changeSummary", () => {
  it("counts each file once and sums lines", () => {
    expect(
      changeSummary([
        { type: "file_change", fileName: "a.ts", additions: 3, deletions: 1 },
        { type: "file_change", fileName: "a.ts", additions: 2 },
        { type: "file_change", fileName: "b.ts", deletions: 4 },
        { type: "command_execution" },
      ]),
    ).toEqual({ files: 2, additions: 5, deletions: 5 });
  });
});

describe("boardLinks", () => {
  const board = "https://board.example.test/";
  it("returns nothing without a Board URL", () => {
    expect(boardLinks([{ role: "user", text: "https://x.test/?card=1" }], "")).toEqual([]);
  });
  it("finds cards on the Board origin, the first user message's as the thread's own", () => {
    const links = boardLinks(
      [
        { role: "user", text: "Pick up https://board.example.test/?card=abc." },
        { role: "assistant", text: "See https://board.example.test/oz?card=def and ?card=abc" },
        {
          role: "user",
          text: "also https://board.example.test/?card=abc https://evil.test/?card=x",
        },
        { role: "assistant", text: "https://board.example.test/?nope=1" },
      ],
      board,
    );
    expect(links.map(({ card, kind }) => ({ card, kind }))).toEqual([
      { card: "abc", kind: "card" },
      { card: "def", kind: "mention" },
    ]);
  });
});

describe("waitingElsewhere", () => {
  const shell = (id: string, patch: Partial<WaitingShell> = {}): WaitingShell => ({
    environmentId: "e",
    id,
    archivedAt: null,
    deletedAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    runtime: null,
    ...patch,
  });
  it("counts threads waiting on you, except the current one and archived ones", () => {
    expect(
      waitingElsewhere(
        [
          shell("a", { hasPendingApprovals: true }),
          shell("b", { hasPendingUserInput: true }),
          shell("c", { pendingGuestMessageCount: 2 }),
          shell("d", { hasPendingApprovals: true, archivedAt: "2026-01-01T00:00:00Z" }),
          shell("f"),
        ],
        (item) => item.id === "a",
      ).map((item) => item.id),
    ).toEqual(["b", "c"]);
  });
});

const pr = (over: Partial<RelatedPullRequest> & { number: number }): RelatedPullRequest => ({
  id: `acme/web#${over.number}`,
  repository: "acme/web",
  title: `PR ${over.number}`,
  state: "merged",
  isDraft: false,
  checks: null,
  review: null,
  mergeability: null,
  updatedAt: "2026-01-01T00:00:00Z",
  watched: false,
  ...over,
});

describe("relatedWork", () => {
  it("counts by state, puts open PRs that need him first, and folds duplicates", () => {
    const work = relatedWork([
      pr({ number: 1, updatedAt: "2026-01-05T00:00:00Z" }),
      pr({ number: 1, updatedAt: "2026-01-02T00:00:00Z" }),
      pr({ number: 2, state: "closed" }),
      pr({
        number: 3,
        state: "open",
        isDraft: true,
        review: "approved",
        watched: true,
        updatedAt: "2026-01-09T00:00:00Z",
      }),
      pr({ number: 4, state: "open", checks: "failing", updatedAt: "2026-01-03T00:00:00Z" }),
      pr({
        number: 5,
        repository: "acme/api",
        id: "acme/api#5",
        updatedAt: "2026-01-04T00:00:00Z",
      }),
    ]);
    expect([work.total, work.open, work.merged, work.closed]).toEqual([5, 2, 2, 1]);
    expect(work.top.map((item) => item.number)).toEqual([4, 3, 1]);
    expect(work.groups.map((group) => group.state)).toEqual(["open", "merged", "closed"]);
    expect(work.manyRepos).toBe(true);
    expect(work.watching).toBe(1);
    expect(work.needsYou.map((item) => item.number)).toEqual([4]);
    expect(relatedSummary(work)).toBe("5 PRs · 2 open · 2 merged · 1 closed");
  });
  it("ranks approved PRs below ones that still need review", () => {
    const work = relatedWork([
      pr({ number: 1, state: "open", review: "approved", updatedAt: "2026-01-09T00:00:00Z" }),
      pr({ number: 2, state: "open", review: "review-required" }),
    ]);
    expect(work.top.map((item) => item.number)).toEqual([2, 1]);
    expect(work.needsYou).toEqual([]);
  });
});

describe("uniqueTitle", () => {
  it("drops the words a PR title shares with the thread title", () => {
    expect(uniqueTitle("Invoices: step 2 of the export", "Invoices: CSV export")).toBe(
      "Step 2 of the export",
    );
    expect(uniqueTitle("Oz Lab Kanban PR block: wrap titles", "Oz Lab Kanban")).toBe(
      "PR block: wrap titles",
    );
    expect(uniqueTitle("Invoices list", "Invoices: CSV export")).toBe("Invoices list");
    expect(uniqueTitle("Invoices: CSV export", "Invoices: CSV export")).toBe(
      "Invoices: CSV export",
    );
    expect(uniqueTitle("Anything", null)).toBe("Anything");
  });
});

describe("pullRequestChip", () => {
  it("gives one chip, and none for merged", () => {
    expect(pullRequestChip(pr({ number: 1 }))).toBeNull();
    expect(
      pullRequestChip(
        pr({
          number: 1,
          state: "open",
          isDraft: true,
          checks: "passing",
          review: "review-required",
          mergeability: "mergeable",
        }),
      ),
    ).toEqual({ label: "draft", tone: "plain" });
    expect(
      pullRequestChip(pr({ number: 1, state: "open", isDraft: true, checks: "failing" }))?.label,
    ).toBe("CI failing");
    expect(
      pullRequestChip(pr({ number: 1, state: "open", review: "review-required" }))?.label,
    ).toBe("needs review");
    expect(
      pullRequestChip(
        pr({ number: 1, state: "open", review: "approved", mergeability: "mergeable" }),
      ),
    ).toEqual({ label: "ready to merge", tone: "good" });
  });
});

describe("pullRequestStatus", () => {
  it("reads as one line, toned by its most pressing part", () => {
    const open = { number: 1, state: "open" } as const;
    expect(pullRequestStatus(pr({ ...open, isDraft: true, checks: "pending" }))).toEqual({
      text: "Draft · checks running",
      tone: "plain",
    });
    expect(
      pullRequestStatus(
        pr({ ...open, review: "approved", mergeability: "mergeable", checks: "passing" }),
      ),
    ).toEqual({ text: "Ready to merge", tone: "good" });
    expect(
      pullRequestStatus(pr({ ...open, review: "review-required", mergeability: "conflicting" })),
    ).toEqual({ text: "Needs review · conflicts", tone: "bad" });
    expect(pullRequestStatus(pr({ number: 1 }))).toEqual({ text: "Merged", tone: "plain" });
  });
});

describe("statusHeadline", () => {
  const base = {
    decisions: [],
    progress: null,
    latestAgentLine: null,
    error: null,
    work: { open: 0, watching: 0, needsYou: [], manyRepos: false },
    blockedOnThread: false,
  };
  it("names what an idle thread waits on instead of a vague line", () => {
    expect(
      statusHeadline({
        ...base,
        status: "waiting",
        work: { ...base.work, open: 38, watching: 38 },
      }),
    ).toEqual({
      chip: "Watching",
      tone: "plain",
      sentence: "Watching 38 open PRs until they merge or their checks finish.",
    });
    expect(
      statusHeadline({ ...base, status: "waiting", work: { ...base.work, open: 4, watching: 3 } })
        .sentence,
    ).toBe("Watching 3 of 4 open PRs until they merge or their checks finish.");
    expect(statusHeadline({ ...base, status: "waiting" }).chip).toBe("Idle");
    expect(statusHeadline({ ...base, status: "waiting", blockedOnThread: true }).sentence).toBe(
      "Waiting on another thread to finish.",
    );
  });
  it("names the PR he has to act on, from the same counts as the rows", () => {
    const work = relatedWork([
      pr({ number: 400, state: "open", checks: "failing", watched: true }),
      pr({ number: 401, state: "open", mergeability: "conflicting", watched: true }),
      pr({ number: 7, repository: "acme/api", id: "acme/api#7", state: "open", watched: true }),
    ]);
    expect(statusHeadline({ ...base, status: "waiting", work })).toEqual({
      chip: "Needs you",
      tone: "wait",
      sentence: "CI failing on web #400 (+1 more)",
    });
  });
  it("says the step a working thread is on, else its goal", () => {
    expect(statusHeadline({ ...base, status: "working", goal: "Ship it" }).sentence).toBe(
      "Ship it",
    );
    expect(
      statusHeadline({
        ...base,
        status: "working",
        goal: "Ship it",
        progress: { done: 1, total: 2, current: "Write tests" },
      }).sentence,
    ).toBe("Write tests");
  });
  it("puts his decision first", () => {
    const head = statusHeadline({
      ...base,
      status: "approval",
      decisions: [
        { id: "a", kind: "approval", text: "Run the migration" },
        { id: "b", kind: "question", text: "Archived too?" },
      ],
    });
    expect(head).toEqual({
      chip: "Needs you",
      tone: "wait",
      sentence: "Approve in chat: Run the migration (+1 more)",
    });
  });
});
