import { describe, expect, it } from "vite-plus/test";

import {
  changeSummary,
  changeWords,
  deriveSideView,
  firstSentence,
  isPreviewUrl,
  latestHero,
  pendingDecisions,
  pullRequestStanding,
  todoProgress,
  type SideViewInput,
  type SideViewPullRequest,
} from "./threadSideView.ts";

const pr = (over: Partial<SideViewPullRequest> & { number: number }): SideViewPullRequest => ({
  key: `acme/web#${over.number}`,
  title: `PR ${over.number}`,
  state: "open",
  isDraft: false,
  checks: null,
  review: null,
  mergeability: null,
  updatedAt: "2026-01-01T00:00:00Z",
  ...over,
});

const input = (over: Partial<SideViewInput> = {}): SideViewInput => ({
  status: "ready",
  blockedOnThread: false,
  decisions: [],
  progress: null,
  goal: null,
  error: null,
  latestAssistantText: null,
  pullRequests: [],
  changes: { files: 0, additions: 0, deletions: 0, names: [] },
  hero: null,
  workers: 0,
  ...over,
});

describe("latestHero", () => {
  it("takes the newest image attachment", () => {
    expect(
      latestHero([
        { role: "user", text: "", attachments: [{ type: "image", id: "a", name: "old.png" }] },
        { role: "assistant", text: "done", attachments: [] },
        { role: "user", text: "", attachments: [{ type: "image", id: "b", name: "new.png" }] },
      ]),
    ).toEqual({ kind: "picture", picture: { kind: "attachment", id: "b", name: "new.png" } });
  });

  it("reads a markdown image link and a preview page", () => {
    expect(
      latestHero([{ role: "assistant", text: "Look: ![the page](https://img.test/a.png)" }]),
    ).toEqual({
      kind: "picture",
      picture: { kind: "url", url: "https://img.test/a.png", name: "the page" },
    });
    expect(
      latestHero([{ role: "assistant", text: "Live at http://localhost:5173/demo." }]),
    ).toEqual({ kind: "preview", url: "http://localhost:5173/demo" });
  });

  it("ignores ordinary links and files that are not images", () => {
    expect(
      latestHero([
        { role: "assistant", text: "See https://example.com/docs" },
        { role: "user", text: "", attachments: [{ type: "file", id: "f", name: "a.txt" }] },
      ]),
    ).toBeNull();
  });
});

describe("isPreviewUrl", () => {
  it("accepts local servers and preview hosts only", () => {
    expect(isPreviewUrl("http://127.0.0.1:3000")).toBe(true);
    expect(isPreviewUrl("https://abc.preview.example.test/x")).toBe(true);
    expect(isPreviewUrl("https://github.com/acme/web")).toBe(false);
    expect(isPreviewUrl("ftp://localhost")).toBe(false);
  });
});

describe("decisions, progress and changes", () => {
  it("lists open requests with their text", () => {
    expect(
      pendingDecisions(
        [
          { id: "r1", kind: "command", status: "pending" },
          { id: "r2", kind: "user_input", status: "pending" },
          { id: "r3", kind: "command", status: "resolved" },
        ],
        [
          { type: "approval_request", requestId: "r1", prompt: "Run the tests\nmore" },
          {
            type: "user_input_request",
            requestId: "r2",
            questions: [{ header: "Pick", question: "Ship it?" }],
          },
        ],
      ),
    ).toEqual([
      { id: "r1", kind: "approval", text: "Run the tests" },
      { id: "r2", kind: "question", text: "Ship it?" },
    ]);
  });

  it("finds the running step and the one after it", () => {
    expect(todoProgress([])).toBeNull();
    expect(
      todoProgress([
        {
          type: "todo_list",
          steps: [
            { text: "a", status: "completed" },
            { text: "b", status: "running" },
            { text: "c", status: "pending" },
          ],
        },
      ]),
    ).toEqual({ current: "b", next: "c" });
  });

  it("counts each file once, newest first", () => {
    const changes = changeSummary([
      { type: "file_change", fileName: "src/a.ts", additions: 3, deletions: 1 },
      { type: "file_change", fileName: "src/b.ts", additions: 1 },
      { type: "file_change", fileName: "src/a.ts", additions: 2 },
    ]);
    expect(changes).toEqual({ files: 2, additions: 6, deletions: 1, names: ["a.ts", "b.ts"] });
    expect(changeWords(changes)).toBe("Changed a.ts and b.ts");
    expect(changeWords({ ...changes, files: 5, names: ["a", "b", "c", "d", "e"] })).toBe(
      "Changed a, b and 3 more",
    );
  });
});

describe("pullRequestStanding", () => {
  it("puts the most pressing fact first", () => {
    expect(pullRequestStanding(pr({ number: 1, checks: "failing", review: "approved" }))).toBe(
      "failing",
    );
    expect(
      pullRequestStanding(pr({ number: 1, review: "approved", mergeability: "mergeable" })),
    ).toBe("ready");
    expect(pullRequestStanding(pr({ number: 1, isDraft: true }))).toBe("draft");
  });
});

describe("firstSentence", () => {
  it("strips markdown and keeps one sentence", () => {
    expect(firstSentence("**Done.** I changed the tabs.\n\n```ts\ncode\n```")).toBe("Done.");
    expect(firstSentence("   ")).toBeNull();
  });
});

describe("deriveSideView", () => {
  it("renders nothing for a plain chat", () => {
    expect(deriveSideView(input({ latestAssistantText: "Sure, here is the answer." }))).toBeNull();
  });

  it("asks for the answer when a question is open", () => {
    const model = deriveSideView(
      input({ status: "input", decisions: [{ id: "r", kind: "question", text: "Ship it?" }] }),
    );
    expect(model?.sentence).toBe("It is asking you: Ship it?");
    expect(model?.action).toEqual({ kind: "answer", label: "Answer" });
  });

  it("says what is happening and what is next while working", () => {
    const model = deriveSideView(
      input({
        status: "working",
        progress: { current: "Running the checks", next: "Open a pull request" },
        changes: { files: 2, additions: 1, deletions: 0, names: ["a.ts", "b.ts"] },
      }),
    );
    expect(model?.sentence).toBe("Working on running the checks. Next: open a pull request.");
    expect(model?.action).toBeNull();
  });

  it("offers merge on a ready pull request, with a quiet count line", () => {
    const model = deriveSideView(
      input({
        pullRequests: [
          pr({ number: 7, review: "approved", mergeability: "mergeable" }),
          pr({ number: 3, state: "merged" }),
        ],
        workers: 2,
      }),
    );
    expect(model?.sentence).toBe("Checks pass. Next: merge it.");
    expect(model?.action).toEqual({ kind: "merge", label: "Merge" });
    expect(model?.folded).toBe("2 pull requests · 2 helpers");
  });

  it("says what is done from the title when the thread has said nothing", () => {
    const model = deriveSideView(
      input({
        title: "CSV export",
        pullRequests: [pr({ number: 7, review: "approved", mergeability: "mergeable" })],
      }),
    );
    expect(model?.sentence).toBe("CSV export. Checks pass. Next: merge it.");
  });

  it("offers to continue after an error", () => {
    const model = deriveSideView(
      input({ status: "failed", error: "The build broke. Details follow." }),
    );
    expect(model?.sentence).toBe("It stopped: the build broke.");
    expect(model?.action?.kind).toBe("continue");
  });

  it("shows what changed when there is nothing to see", () => {
    const model = deriveSideView(
      input({
        latestAssistantText: "Updated the tab strip.",
        changes: { files: 1, additions: 4, deletions: 1, names: ["tabs.ts"] },
      }),
    );
    expect(model?.hero).toBeNull();
    expect(model?.changeWords).toBe("Changed tabs.ts");
    expect(model?.sentence).toBe("Updated the tab strip. Next: look over the changes.");
  });
});
