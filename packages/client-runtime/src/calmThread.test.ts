import { describe, expect, it } from "vite-plus/test";

import { calmFoldLabel, calmWorkCounts } from "./calmThread.ts";

describe("calmThread", () => {
  it("counts commands and distinct changed files", () => {
    expect(
      calmWorkCounts([
        { itemType: "command_execution" },
        { itemType: "command_execution" },
        { itemType: "file_change", changedFiles: ["a.ts", "b.ts"] },
        { itemType: "file_change", changedFiles: ["a.ts"] },
        { itemType: "reasoning" },
      ]),
    ).toEqual({ commands: 2, files: 2 });
  });

  it("writes one plain line and skips what is zero", () => {
    expect(calmFoldLabel({ duration: "12m 3s", counts: { commands: 3, files: 4 } })).toBe(
      "Worked 12m 3s · ran 3 commands · changed 4 files",
    );
    expect(calmFoldLabel({ duration: null, counts: { commands: 1, files: 0 } })).toBe(
      "Worked · ran 1 command",
    );
    expect(calmFoldLabel({ duration: "4s", counts: { commands: 0, files: 0 } })).toBe("Worked 4s");
  });
});
