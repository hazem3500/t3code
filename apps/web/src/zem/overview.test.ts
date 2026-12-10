import { describe, expect, it } from "vite-plus/test";

import {
  boardLinks,
  changeSummary,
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
