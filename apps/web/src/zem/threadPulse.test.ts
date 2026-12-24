import { describe, expect, it } from "vite-plus/test";
import { activeOrderKeyAt } from "@t3tools/client-runtime/state/thread-sort";
import {
  orderPulseThreads,
  pulseLabel,
  pulseTagsDiffer,
  pulseTitle,
  pulseSubtitle,
  shouldTidyPulsePin,
  threadPulseStatus,
  type PulseThread,
} from "./threadPulse";

function thread(patch: Partial<PulseThread> = {}): PulseThread {
  return {
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    runtime: null,
    interactionMode: "default",
    hasActionableProposedPlan: false,
    pullRequests: [],
    pendingBackgroundTasks: [],
    ...patch,
  };
}

describe("status sidebar", () => {
  it("puts actionable requests ahead of background work", () => {
    expect(threadPulseStatus(thread({ hasPendingApprovals: true, remoteWorking: true }))).toBe(
      "needs-you",
    );
    expect(threadPulseStatus(thread({ hasPendingUserInput: true }))).toBe("needs-you");
    expect(threadPulseStatus(thread({ pendingGuestMessageCount: 1 }))).toBe("needs-you");
    expect(
      threadPulseStatus(thread({ interactionMode: "plan", hasActionableProposedPlan: true })),
    ).toBe("needs-you");
    expect(threadPulseStatus(thread({ runningSubagentCount: 1 }))).toBe("running");
    expect(
      threadPulseStatus(
        thread({
          interactionMode: "plan",
          hasActionableProposedPlan: true,
          runningSubagentCount: 1,
        }),
      ),
    ).toBe("running");
    expect(threadPulseStatus(thread({ pendingBackgroundTasks: undefined }))).toBe("done");
    expect(threadPulseStatus(thread({ blockedOnThreadWait: true, remoteWorking: true }))).toBe(
      "running",
    );
  });

  it("settles only when work and open pull requests are gone", () => {
    const pr = { number: 12, repository: "owner/repo", state: "open" as const };
    expect(threadPulseStatus(thread({ remoteWorking: true }), [pr])).toBe("running");
    expect(threadPulseStatus(thread(), [pr])).toBe("pr-waiting");
    expect(threadPulseStatus(thread(), [{ ...pr, state: "merged" }])).toBe("done");
    expect(threadPulseStatus(thread(), [{ ...pr, state: "closed" }])).toBe("done");
    expect(threadPulseStatus(thread())).toBe("done");
  });

  it("does not mistake idle or stale waiting state for an active turn", () => {
    const runtime = {
      status: "idle" as const,
      activeRunId: null,
      providerInstanceId: "claudeAgent",
      providerName: null,
      lastError: null,
      updatedAt: "2026-12-13T10:00:00Z",
    } as NonNullable<PulseThread["runtime"]>;
    const pr = { number: 12, repository: "owner/repo", state: "open" as const };
    expect(threadPulseStatus(thread({ runtime }))).toBe("done");
    expect(threadPulseStatus(thread({ runtime }), [pr])).toBe("pr-waiting");
    expect(threadPulseStatus(thread({ runtime: { ...runtime, status: "waiting" } }))).toBe("done");
    expect(threadPulseStatus(thread({ blockedOnThreadWait: true }))).toBe("done");
    const watch = {
      taskId: "pull-request-watch:github.com/owner/repo#12",
      description: "Watching pull request #12",
      awaited: true,
      kind: "monitor",
    } as NonNullable<PulseThread["pendingBackgroundTasks"]>[number];
    expect(threadPulseStatus(thread({ runtime, pendingBackgroundTasks: [watch] }), [pr])).toBe(
      "pr-waiting",
    );
    expect(
      threadPulseStatus(
        thread({
          runtime: {
            ...runtime,
            status: "running",
            activeRunId: "run:active" as NonNullable<typeof runtime.activeRunId>,
          },
        }),
      ),
    ).toBe("running");
  });

  it("tidies only observed completion transitions and respects Undo", () => {
    expect(shouldTidyPulsePin({ status: "done", knownOpen: false }, "done", false)).toBe(false);
    expect(shouldTidyPulsePin({ status: "running", knownOpen: false }, "done", false)).toBe(true);
    expect(shouldTidyPulsePin({ status: "pr-waiting", knownOpen: false }, "done", false)).toBe(
      false,
    );
    expect(shouldTidyPulsePin({ status: "pr-waiting", knownOpen: true }, "done", false)).toBe(true);
    expect(shouldTidyPulsePin({ status: "running", knownOpen: false }, "done", true)).toBe(false);
    expect(shouldTidyPulsePin({ status: "running", knownOpen: false }, "needs-you", false)).toBe(
      false,
    );
  });

  it("keeps native pin slots, then status groups, then recent activity", () => {
    const row = (id: string, patch = {}) => ({
      ...thread(),
      id,
      pinnedAt: null,
      pinOrderKey: null,
      latestUserMessageAt: null,
      latestRun: null,
      updatedAt: "2026-12-13T10:00:00Z",
      ...patch,
    });
    const rows = [
      row("recent", { updatedAt: "2026-12-13T11:00:00Z" }),
      row("pin-b", { pinnedAt: "2026-12-13", pinOrderKey: "b" }),
      row("attention", { hasPendingUserInput: true }),
      row("old"),
      row("pin-a", { pinnedAt: "2026-12-13", pinOrderKey: "a" }),
      row("invalid-date", { updatedAt: "invalid" }),
    ];
    expect(orderPulseThreads(rows).map((item) => item.id)).toEqual([
      "pin-a",
      "pin-b",
      "attention",
      "recent",
      "old",
      "invalid-date",
    ]);
    expect(rows[0]?.id).toBe("recent");
    const arranged = row("arranged", {
      activeOrderKey: activeOrderKeyAt(Date.parse("2026-12-13T11:30:00Z")),
      activeOrderAt: "2026-12-13T12:00:00Z",
    });
    expect(orderPulseThreads([rows[0]!, arranged])[0]?.id).toBe("arranged");
    expect(
      orderPulseThreads([
        rows[0]!,
        {
          ...arranged,
          activeOrderAt: "2026-12-13T10:30:00Z",
          latestUserMessageAt: "2026-12-13T10:45:00Z",
        },
      ])[0]?.id,
    ).toBe("recent");
    const status = { old: "running", attention: "done", recent: "done" } as const;
    expect(
      orderPulseThreads(rows, (item) => status[item.id as keyof typeof status] ?? "pr-waiting").map(
        (item) => item.id,
      ),
    ).toEqual(["pin-a", "pin-b", "old", "invalid-date", "recent", "attention"]);
  });

  it("uses available assistant text without inventing an empty subtitle", () => {
    const settled = {
      ...thread(),
      source: { latestVisibleMessage: null, pendingRuntimeRequest: null },
    };
    const text = (value: string, failing = false) => ({ kind: "text", text: value, failing });
    expect(pulseSubtitle(settled, [], null, "\nFinished the sidebar.\nMore detail.")).toEqual(
      text("Finished the sidebar."),
    );
    expect(pulseSubtitle(settled, [], null, "## Done\nMore detail.")).toBeNull();
    expect(pulseSubtitle(settled, [], null, "Done.")).toBeNull();
    expect(
      pulseSubtitle(settled, [{ number: 342, repository: "owner/repo", state: "merged" }]),
    ).toEqual(text("#342 merged"));
    expect(pulseSubtitle(settled, [], null, "  \n ")).toBeNull();
    expect(pulseSubtitle(settled, [])).toBeNull();
    const pr = { number: 12, repository: "owner/repo", state: "open" as const };
    expect(pulseSubtitle(settled, [pr], null, "Finished.")).toEqual(text("#12 open"));
    const old = { ...pr, state: "merged" as const, linkedAt: "2026-12-11T10:00:00Z" };
    const newest = { ...old, number: 416, linkedAt: "2026-12-13T10:00:00Z" };
    expect(pulseSubtitle(settled, [old, newest])).toEqual(text("#416 merged"));
    expect(pulseSubtitle(settled, [old, newest, { ...pr, checksState: "passing" }])).toEqual(
      text("#12 checks passing"),
    );
    expect(pulseSubtitle(settled, [{ ...pr, checksState: "failing" }])).toEqual(
      text("#12 checks failing", true),
    );
    expect(
      pulseSubtitle({ ...settled, remoteWorking: true }, [pr], null, "Half a sentence"),
    ).toEqual({ kind: "running" });
    expect(
      pulseSubtitle(
        { ...settled, hasPendingUserInput: true },
        [pr],
        "Which approach should I use?\nMore detail.",
        "Finished.",
      ),
    ).toEqual(text("Which approach should I use?"));
  });

  it("shortens only clear short prefixes and preserves the original input", () => {
    expect(pulseTitle("repo: fix the sidebar")).toEqual({ title: "Fix the sidebar", tag: "repo" });
    expect(pulseTitle("Work | review changes")).toEqual({ title: "Review changes", tag: "Work" });
    expect(pulseTitle("#Oz Lab | review changes")).toEqual({
      title: "Review changes",
      tag: "Oz Lab",
    });
    expect(pulseTitle("https://example.test")).toEqual({
      title: "https://example.test",
      tag: null,
    });
    expect(pulseTitle("A prefix far too long to be a tag: keep it").title).toBe(
      "A prefix far too long to be a tag: keep it",
    );
  });

  it("names an unnamed thread by the user's words, if there are any", () => {
    const named = (title: string, role?: "user" | "assistant", text = "") => ({
      title,
      source: {
        latestVisibleMessage: role
          ? ({ role, text } as NonNullable<
              Parameters<typeof pulseLabel>[0]["source"]["latestVisibleMessage"]
            >)
          : null,
      },
    });
    expect(pulseLabel(named("New thread", "user", "Fix the login\nredirect"), "web")).toEqual({
      title: "Fix the login redirect",
      tag: "web",
    });
    expect(pulseLabel(named("New thread", "assistant", "On it."), "web")).toEqual({
      title: null,
      tag: null,
    });
    expect(pulseLabel(named(" "), "web").title).toBeNull();
    expect(pulseLabel(named("Fix the login"), "web").tag).toBe("web");
    expect(pulseLabel(named("Checkout: fix the total"), "web").tag).toBe("Checkout");
  });

  it("drops a tag that every row repeats", () => {
    expect(pulseTagsDiffer(["web", "Web", null])).toBe(false);
    expect(pulseTagsDiffer(["web", "api"])).toBe(true);
  });
});
