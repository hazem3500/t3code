import { describe, expect, it } from "vite-plus/test";

import {
  zemBuildThreadContext,
  zemComposeQuestion,
  zemIsChatNoise,
  ZEM_OMB_DEFAULT_BRIDGE,
  zemOmbCandidates,
  zemParseAttachmentTags,
  zemStripContext,
} from "./omb";

describe("zem omb client", () => {
  it("uses only the saved bridge when one is set", () => {
    expect(
      zemOmbCandidates({
        saved: "https://box.example:8448/settings",
        pageOrigin: "http://localhost:3774",
        environmentUrls: ["https://other.example"],
      }),
    ).toEqual(["https://box.example:8448"]);
  });

  it("tries the page, then each environment and its :8448 sibling", () => {
    expect(
      zemOmbCandidates({
        saved: "",
        pageOrigin: "t3code://app",
        environmentUrls: ["https://box.example:8443/", null, "http://127.0.0.1:3773"],
      }),
    ).toEqual([
      "https://box.example:8443",
      "https://box.example:8448",
      "http://127.0.0.1:3773",
      ZEM_OMB_DEFAULT_BRIDGE,
    ]);
  });

  it("reads websocket environment URLs as their http origins", () => {
    expect(
      zemOmbCandidates({
        saved: "",
        pageOrigin: null,
        environmentUrls: ["wss://box.example:8446/ws", "ws://127.0.0.1:3773"],
      }),
    ).toEqual([
      "https://box.example:8446",
      "https://box.example:8448",
      "http://127.0.0.1:3773",
      ZEM_OMB_DEFAULT_BRIDGE,
    ]);
  });

  it("falls back to the default bridge with nothing else to try", () => {
    expect(
      zemOmbCandidates({ saved: "", pageOrigin: "t3code://app", environmentUrls: [] }),
    ).toEqual([ZEM_OMB_DEFAULT_BRIDGE]);
  });

  it("skips a saved override when asked to look again", () => {
    expect(
      zemOmbCandidates({
        saved: "https://stale.example",
        pageOrigin: null,
        environmentUrls: [],
        ignoreSaved: true,
      }),
    ).toEqual([ZEM_OMB_DEFAULT_BRIDGE]);
  });

  it("hides OpenMausBot's digest lines from the chat", () => {
    const line = (text: string) => ({ id: "1", role: "bot" as const, text });
    expect(
      zemIsChatNoise(line("[digest] · no tool activity observed in this turn · reply: Ok")),
    ).toBe(true);
    expect(zemIsChatNoise(line("Ok"))).toBe(false);
  });

  it("builds a short context with the last six chat messages", () => {
    const messages = Array.from({ length: 9 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      text: `m${index} ${"x".repeat(index === 8 ? 700 : 1)}`,
    }));
    const context = zemBuildThreadContext({
      title: "Fix login",
      branch: "zem/login",
      pullRequest: { number: 12, url: "https://github.com/o/r/pull/12" },
      messages: [...messages, { role: "system", text: "hidden" }],
    });
    expect(context).toContain("Thread: Fix login");
    expect(context).toContain("Branch: zem/login");
    expect(context).toContain("PR: #12 https://github.com/o/r/pull/12");
    expect(context).not.toContain("m2 ");
    expect(context).toContain("- Agent: m3 x");
    expect(context).not.toContain("hidden");
    expect(context.split("\n").at(-1)?.length).toBeLessThan(620);
  });

  it("puts the question under the context", () => {
    expect(zemComposeQuestion(" hi ", null)).toBe("hi");
    expect(zemComposeQuestion("hi", "[ctx]")).toBe("[ctx]\n\n[Question]\nhi");
    const sent = zemComposeQuestion(
      "why?",
      zemBuildThreadContext({ title: "t", branch: null, messages: [] }),
    );
    expect(zemStripContext(sent)).toBe("why?");
    expect(zemStripContext("plain")).toBe("plain");
  });

  it("adds the thread state to the context", () => {
    expect(
      zemBuildThreadContext({
        title: "Demo",
        branch: null,
        state: "Your turn: the agent finished",
        project: "Acme",
      }),
    ).toBe(
      "[Context from Oz Lab (T3 Code)]\nThread: Demo\nProject: Acme\nState: Your turn: the agent finished",
    );
  });

  it("pulls attachment tags out of a message", () => {
    expect(
      zemParseAttachmentTags(
        'see these\n<attached-image path="/data/a/pic-1.png" name="chart.png" />\n<attached-file path="/data/f/r.pdf" name="r.pdf" />',
      ),
    ).toEqual({
      text: "see these",
      attachments: [
        { id: "tag-0", kind: "image", name: "chart.png", image: "pic-1.png" },
        { id: "tag-1", kind: "file", name: "r.pdf", image: null },
      ],
    });
  });
});
