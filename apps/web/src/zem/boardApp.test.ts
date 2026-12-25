import { describe, expect, it } from "vite-plus/test";

import {
  zemBoardIsHome,
  zemBoardLinkTarget,
  zemBoardUrl,
  zemBoardIsSignIn,
  zemBoardSignInCss,
  zemBoardZoom,
  zemParseBoardMessage,
} from "./boardApp";

const ENV = "11111111-2222-4333-8444-555555555555";

describe("zemBoardUrl", () => {
  it("falls back to the Board when nothing usable is saved", () => {
    expect(zemBoardUrl("  ")).toBe("https://board.zem.cool/");
    expect(zemBoardUrl("javascript:alert(1)")).toBe("https://board.zem.cool/");
    expect(zemBoardUrl(" https://board.example.com ")).toBe("https://board.example.com/");
  });
});

describe("zemBoardIsHome", () => {
  it("is false on a sign-in page the Board redirected to", () => {
    expect(zemBoardIsHome("https://board.example.com", "https://board.example.com/oz/")).toBe(true);
    expect(zemBoardIsHome("https://board.example.com", "https://login.example.net/board")).toBe(
      false,
    );
    expect(zemBoardIsHome("https://board.example.com", "")).toBe(false);
  });
});

describe("zemParseBoardMessage", () => {
  it("reads the three messages the view sends", () => {
    expect(zemParseBoardMessage('zem-board-view:{"type":"close"}')).toEqual({ type: "close" });
    expect(zemParseBoardMessage('zem-board-view:{"type":"count","count":3}')).toEqual({
      type: "count",
      count: 3,
    });
    expect(
      zemParseBoardMessage('zem-board-view:{"type":"open","url":"https://example.com/a"}'),
    ).toEqual({ type: "open", url: "https://example.com/a" });
  });
  it("drops other console lines and bad values", () => {
    expect(zemParseBoardMessage("hello")).toBeNull();
    expect(zemParseBoardMessage("zem-board-view:{")).toBeNull();
    expect(zemParseBoardMessage('zem-board-view:{"type":"count","count":-1}')).toBeNull();
    expect(zemParseBoardMessage('zem-board-view:{"type":"count","count":"3"}')).toBeNull();
    expect(zemParseBoardMessage('zem-board-view:{"type":"open","url":7}')).toBeNull();
    expect(zemParseBoardMessage('zem-board-view:{"type":"reload"}')).toBeNull();
  });
});

describe("zemBoardLinkTarget", () => {
  it("opens the Board's thread links as threads, in the web and desktop forms", () => {
    for (const url of [
      `https://app.t3.codes/threads/${ENV}/mcp%3Ademo-thread`,
      `t3code://threads/${ENV}/mcp%3Ademo-thread`,
      `https://t3.zem.cool/threads/${ENV}/mcp%3Ademo-thread`,
    ]) {
      const target = zemBoardLinkTarget(url);
      expect(target?.kind, url).toBe("thread");
      if (target?.kind !== "thread") continue;
      expect(target.link.environmentId).toBe(ENV);
      expect(decodeURIComponent(target.link.threadId)).toBe("mcp:demo-thread");
    }
  });
  it("sends other web links outside and ignores everything else", () => {
    expect(zemBoardLinkTarget("https://example.com/pull/1")).toEqual({
      kind: "external",
      url: "https://example.com/pull/1",
    });
    expect(zemBoardLinkTarget("javascript:alert(1)")).toBeNull();
    expect(zemBoardLinkTarget("file:///etc/passwd")).toBeNull();
    expect(zemBoardLinkTarget("not a url")).toBeNull();
  });
});

describe("zemBoardZoom", () => {
  it("shrinks only the sign-in page, and only in a narrow panel", () => {
    expect(zemBoardZoom(true, 390)).toBe(1);
    expect(zemBoardZoom(false, 800)).toBe(1);
    expect(zemBoardZoom(false, 0)).toBe(1);
    expect(zemBoardZoom(false, 390)).toBe(0.78);
    expect(zemBoardZoom(false, 200)).toBe(0.6);
  });
});

describe("zemBoardIsSignIn", () => {
  it("knows the login provider's page and nothing else", () => {
    expect(zemBoardIsSignIn("https://demo.cloudflareaccess.com/cdn-cgi/access/login/x")).toBe(true);
    expect(zemBoardIsSignIn("https://board.example.com/oz/")).toBe(false);
    expect(zemBoardIsSignIn("https://cloudflareaccess.com.example.net/")).toBe(false);
    expect(zemBoardIsSignIn("nope")).toBe(false);
  });
});

describe("zemBoardSignInCss", () => {
  it("uses the app's colours and drops anything that is not a colour", () => {
    const css = zemBoardSignInCss("rgb(252, 252, 252)", "oklab(0 0 0 / 0.1)");
    expect(css).toContain("background: rgb(252, 252, 252) !important");
    expect(css).toContain("0 0 0 1px oklab(0 0 0 / 0.1)");
    expect(zemBoardSignInCss("red; } body { x: y", "red")).toContain("background: transparent");
  });
});
