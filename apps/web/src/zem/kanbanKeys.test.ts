import { describe, expect, it } from "vite-plus/test";

import { zemKanbanMove } from "./kanbanKeys";

describe("zemKanbanMove", () => {
  const counts = [2, 0, 4, 1];
  it("walks up and down a column and stops at its ends", () => {
    expect(zemKanbanMove(counts, { column: 2, row: 0 }, "ArrowDown")).toEqual({
      column: 2,
      row: 1,
    });
    expect(zemKanbanMove(counts, { column: 2, row: 3 }, "ArrowDown")).toBeNull();
    expect(zemKanbanMove(counts, { column: 2, row: 0 }, "ArrowUp")).toBeNull();
    expect(zemKanbanMove(counts, { column: 2, row: 1 }, "End")).toEqual({ column: 2, row: 3 });
    expect(zemKanbanMove(counts, { column: 2, row: 3 }, "Home")).toEqual({ column: 2, row: 0 });
  });
  it("skips empty columns and keeps the row when it can", () => {
    expect(zemKanbanMove(counts, { column: 0, row: 1 }, "ArrowRight")).toEqual({
      column: 2,
      row: 1,
    });
    expect(zemKanbanMove(counts, { column: 2, row: 3 }, "ArrowRight")).toEqual({
      column: 3,
      row: 0,
    });
    expect(zemKanbanMove(counts, { column: 2, row: 3 }, "ArrowLeft")).toEqual({
      column: 0,
      row: 1,
    });
    expect(zemKanbanMove(counts, { column: 3, row: 0 }, "ArrowRight")).toBeNull();
  });
  it("ignores other keys", () => {
    expect(zemKanbanMove(counts, { column: 0, row: 0 }, "a")).toBeNull();
  });
});
