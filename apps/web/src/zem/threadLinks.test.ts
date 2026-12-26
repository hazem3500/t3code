import { describe, expect, it } from "vite-plus/test";

import { boardLinks, waitingElsewhere, type WaitingShell } from "./threadLinks";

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
