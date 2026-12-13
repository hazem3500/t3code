import { describe, expect, it } from "vitest";

import { acceptScreenshot, activity, contextBadge, previewURL } from "./panels";

describe("fleet panels", () => {
  it("only previews plain local addresses", () => {
    expect(previewURL("localhost:5173", "http://x")).toBe("http://localhost:5173/");
    expect(previewURL("http://127.0.0.1:3000/a", "http://x")).toBe("http://127.0.0.1:3000/a");
    expect(previewURL("example.com", "http://x")).toBeNull();
    expect(previewURL("localhost:1?a=1", "http://x")).toBeNull();
    expect(previewURL("u:p@localhost:1", "http://x")).toBeNull();
    expect(previewURL("localhost:8448", "http://localhost:8448")).toBeNull();
  });
  it("summarises recent thread activity", () => {
    expect(activity(undefined)).toBe("Waiting for session output…");
    expect(
      activity({
        visibleTurnItems: [
          { item: { type: "command_execution", input: "ls", output: "a" } },
          { item: { type: "file_change", fileName: "x.ts", additions: 2, deletions: 1 } },
          { item: { type: "assistant_message", text: "done" } },
        ],
      }),
    ).toBe("$ ls\na\n\n∆ x.ts  +2 −1\n\ndone");
  });
  it("shows context use and screenshot limits", () => {
    expect(contextBadge({ usedTokens: 50, maxTokens: 200 })?.label).toBe("Context 25%");
    expect(contextBadge({})).toBeNull();
    expect(acceptScreenshot({ type: "image/png", size: 10 })).toBe(true);
    expect(acceptScreenshot({ type: "image/gif", size: 10 })).toBe(false);
  });
});
