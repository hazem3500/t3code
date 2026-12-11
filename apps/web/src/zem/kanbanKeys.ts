/** Oz Lab Kanban keyboard moves: arrows walk the cards like a grid, skipping empty columns. */

export interface ZemKanbanSpot {
  readonly column: number;
  readonly row: number;
}

/** Where a key moves focus from `at`, given how many cards each column holds; null to ignore it. */
export function zemKanbanMove(
  counts: ReadonlyArray<number>,
  at: ZemKanbanSpot,
  key: string,
): ZemKanbanSpot | null {
  const size = counts[at.column] ?? 0;
  switch (key) {
    case "ArrowDown":
      return at.row + 1 < size ? { column: at.column, row: at.row + 1 } : null;
    case "ArrowUp":
      return at.row > 0 ? { column: at.column, row: at.row - 1 } : null;
    case "Home":
      return size > 0 ? { column: at.column, row: 0 } : null;
    case "End":
      return size > 0 ? { column: at.column, row: size - 1 } : null;
    case "ArrowRight":
    case "ArrowLeft": {
      const step = key === "ArrowRight" ? 1 : -1;
      for (let column = at.column + step; column >= 0 && column < counts.length; column += step) {
        const count = counts[column] ?? 0;
        if (count > 0) return { column, row: Math.min(at.row, count - 1) };
      }
      return null;
    }
    default:
      return null;
  }
}
