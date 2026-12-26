import { describe, expect, it } from "vite-plus/test";
import * as DateTime from "effect/DateTime";
import { mSource } from "gt-react";

import {
  promisedSentence,
  shortError,
  STUCK_MAX_AGE_MS,
  STUCK_WAIT_QUIET_MS,
  threadStuck,
  type StuckThread,
} from "./threadStuck";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const at = (ms: number) => DateTime.makeUnsafe(NOW - ms);

type Patch = Omit<Partial<StuckThread>, "source"> & { source?: Partial<StuckThread["source"]> };

function thread(patch: Patch = {}): StuckThread {
  const { source, ...rest } = patch;
  return {
    runtime: { status: "idle", activeRunId: null } as StuckThread["runtime"],
    latestRun: {
      runId: "run-1",
      status: "completed",
      requestedAt: ago(20 * MIN),
      startedAt: ago(19 * MIN),
      completedAt: ago(10 * MIN),
      assistantMessageId: null,
    } as StuckThread["latestRun"],
    latestUserMessageAt: ago(20 * MIN),
    updatedAt: ago(10 * MIN),
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    interactionMode: "default",
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    source: {
      status: "idle",
      updatedAt: at(10 * MIN),
      latestVisibleMessage: null,
      ...source,
    },
    ...rest,
  };
}

const run = (status: string, completedAt = ago(10 * MIN), requestedAt = ago(20 * MIN)) =>
  ({ runId: "run-1", status, requestedAt, completedAt }) as StuckThread["latestRun"];
const said = (text: string, when = at(10 * MIN)) => ({
  id: "m1" as never,
  role: "assistant" as const,
  text,
  updatedAt: when,
});
const reasonOf = (value: Patch) => {
  const stuck = threadStuck(thread(value), NOW);
  return stuck && { kind: stuck.kind, reason: mSource(stuck.reason as never) };
};

describe("stuck threads", () => {
  it("flags a failed run with its short error, one line", () => {
    expect(
      reasonOf({
        latestRun: run("failed"),
        source: { status: "failed", lastError: "  Build exploded\nat line 12\nmore" },
      }),
    ).toEqual({ kind: "failed", reason: "Run failed: Build exploded" });
    expect(reasonOf({ latestRun: run("failed") })).toEqual({
      kind: "failed",
      reason: "Run failed",
    });
    expect(shortError("x".repeat(200))).toHaveLength(80);
  });

  it("treats a usage limit that lifts by itself as waiting, not stuck", () => {
    const limited = {
      latestRun: run("failed"),
      source: { status: "failed", lastErrorClass: "usage_limit" },
    } as const;
    expect(
      reasonOf({
        ...limited,
        source: { ...limited.source, usageLimitResetAt: ago(-MIN) as never },
      }),
    ).toBeNull();
    expect(reasonOf(limited)).toBeNull();
    expect(
      reasonOf({ ...limited, source: { ...limited.source, usageLimitResetAt: ago(MIN) as never } }),
    ).toMatchObject({ kind: "failed" });
  });

  it("flags a run that was interrupted without a stop request", () => {
    expect(reasonOf({ latestRun: run("interrupted") })).toEqual({
      kind: "interrupted",
      reason: "Stopped unexpectedly",
    });
    expect(
      reasonOf({ latestRun: run("interrupted"), source: { latestRunStopRequested: true } }),
    ).toBeNull();
  });

  describe("an unkept promise", () => {
    const stuckOn = (text: string, patch: Patch = {}) =>
      reasonOf({ ...patch, source: { latestVisibleMessage: said(text), ...patch.source } });

    it.each([
      ["Tests are running now. I'll check the results and report back."],
      ["The build is started. Waiting for it to finish."],
      ["Pushed the fix. Once it finishes I will merge."],
      ["Let me look at the logs."],
      ["Now checking the deploy."],
      ["Here is what I found so far:"],
      ["Working on it…"],
      ["Done with part one. Next I'll wire up the sidebar."],
    ])("flags %j", (text) => {
      expect(stuckOn(text)).toMatchObject({ kind: "promised" });
    });

    it.each([
      ["All done. The sidebar now groups threads by state."],
      ["Fixed the bug in the parser and added a test. Let me know if you want more."],
      ["I'll leave it here if you'd like to review first."],
      ["Should I go ahead and merge it?"],
      ["Tests pass after checking the logs."],
      ["Feel free to ask if you need anything else."],
      ["Opened the PR and it is ready to merge."],
    ])("leaves %j alone", (text) => {
      expect(stuckOn(text)).toBeNull();
    });

    it("quotes the first 50 characters of that sentence", () => {
      const long =
        "Done with the first part of the change. Next I'll rework the whole sidebar grouping and its tests.";
      expect(stuckOn(long)?.reason).toBe(
        'Said "Next I\'ll rework the whole sidebar grouping and…" and stopped',
      );
      expect(promisedSentence("**Next** I'll `try` it")).toBe("Next I'll try it");
    });

    it("waits a minute, and skips the user's messages, live tasks and stopped runs", () => {
      const text = "Let me look at the logs.";
      expect(
        stuckOn(text, { source: { latestVisibleMessage: said(text, at(30_000)) } }),
      ).toBeNull();
      expect(
        reasonOf({
          source: { latestVisibleMessage: { ...said(text), role: "user" } },
        }),
      ).toBeNull();
      expect(
        stuckOn(text, {
          pendingBackgroundTasks: [{ kind: "monitor", taskId: "pull-request-watch:1" }],
        }),
      ).toBeNull();
      expect(stuckOn(text, { latestRun: run("cancelled") })).toBeNull();
    });
  });

  describe("a wait with nothing behind it", () => {
    const task = { kind: "background_task", taskId: "t1" } as const;
    const quiet = { updatedAt: at(STUCK_WAIT_QUIET_MS + MIN) };

    it("flags an idle thread whose held task stays silent for over three minutes", () => {
      expect(reasonOf({ pendingBackgroundTasks: [task], source: quiet })).toEqual({
        kind: "dead-wait",
        reason: "Waiting on a background task that is no longer running",
      });
      expect(
        reasonOf({
          pendingBackgroundTasks: [{ kind: "command", taskId: "t2", awaited: true }],
          source: quiet,
        }),
      ).toMatchObject({ kind: "dead-wait" });
    });

    it("leaves a fresh wait, a dev server, a pull request watch and a user-action wait", () => {
      const freshRun = run("completed", ago(MIN));
      const fresh = { updatedAt: at(MIN) };
      expect(
        reasonOf({
          latestRun: freshRun,
          latestUserMessageAt: ago(MIN),
          pendingBackgroundTasks: [task],
          source: fresh,
        }),
      ).toBeNull();
      expect(
        reasonOf({ pendingBackgroundTasks: [{ kind: "command", taskId: "dev" }], source: quiet }),
      ).toBeNull();
      expect(
        reasonOf({
          pendingBackgroundTasks: [
            { kind: "monitor", taskId: "pull-request-watch:7", awaited: true },
          ],
          source: quiet,
        }),
      ).toBeNull();
      expect(
        reasonOf({
          pendingBackgroundTasks: [{ ...task, needsUserAction: true }],
          source: quiet,
        }),
      ).toBeNull();
    });
  });

  describe("never stuck", () => {
    const failed = { latestRun: run("failed"), source: { status: "failed" } } as const;

    it("while work or a person is involved", () => {
      expect(reasonOf({ ...failed, hasPendingApprovals: true })).toBeNull();
      expect(reasonOf({ ...failed, hasPendingUserInput: true })).toBeNull();
      expect(reasonOf({ ...failed, pendingGuestMessageCount: 1 })).toBeNull();
      expect(
        reasonOf({ ...failed, interactionMode: "plan", hasActionableProposedPlan: true }),
      ).toBeNull();
      expect(reasonOf({ ...failed, runningSubagentCount: 1 })).toBeNull();
      expect(reasonOf({ ...failed, remoteWorking: true })).toBeNull();
      expect(
        reasonOf({
          runtime: { status: "running", activeRunId: "run-2" } as StuckThread["runtime"],
          latestRun: run("failed"),
        }),
      ).toBeNull();
    });

    it("once settled or archived, or when old", () => {
      expect(reasonOf({ ...failed, settledOverride: "settled" })).toBeNull();
      expect(reasonOf({ ...failed, settledAt: ago(MIN) as never })).toBeNull();
      expect(
        reasonOf({ ...failed, settledAt: ago(MIN) as never, settledOverride: "active" }),
      ).toMatchObject({
        kind: "failed",
      });
      expect(reasonOf({ ...failed, archivedAt: ago(MIN) as never })).toBeNull();
      const old = ago(STUCK_MAX_AGE_MS + MIN);
      expect(
        reasonOf({
          ...failed,
          latestRun: run("failed", old, old),
          latestUserMessageAt: old,
          updatedAt: old,
        }),
      ).toBeNull();
    });

    it("for a thread that simply finished", () => {
      expect(reasonOf({})).toBeNull();
    });
  });
});
