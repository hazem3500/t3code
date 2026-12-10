import { describe, expect, it } from "vite-plus/test";

import {
  zemBuildThreadContext,
  zemComposeQuestion,
  zemOmbCandidates,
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
    ).toEqual(["https://box.example:8443", "https://box.example:8448", "http://127.0.0.1:3773"]);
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
});
