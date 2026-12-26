import { describe, expect, it } from "vite-plus/test";
import { mSource } from "gt-react";
import { activeOrderKeyAt } from "@t3tools/client-runtime/state/thread-sort";
import {
  isEmptyPulseDraft,
  orderPulseThreads,
  projectPrefixNames,
  pulseHold,
  pulseState,
  pulseWaitingBySpace,
  PULSE_JUST_FINISHED_MS,
  pulseGroup,
  pulseLabel,
  pulseRow,
  stripProjectPrefix,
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
      "waiting",
    );
    expect(threadPulseStatus(thread({ hasPendingUserInput: true }))).toBe("waiting");
    expect(threadPulseStatus(thread({ pendingGuestMessageCount: 1 }))).toBe("waiting");
    expect(
      threadPulseStatus(thread({ interactionMode: "plan", hasActionableProposedPlan: true })),
    ).toBe("waiting");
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

  it("orders the quiet lines by line, then recent activity", () => {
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
      row("attention", { hasPendingUserInput: true }),
      row("old"),
      row("invalid-date", { updatedAt: "invalid" }),
    ];
    const byStatus = (item: (typeof rows)[number]) =>
      pulseGroup(threadPulseStatus(item), item.updatedAt, Date.parse("2026-12-13T11:30:00Z"));
    expect(orderPulseThreads(rows, byStatus).map((item) => item.id)).toEqual([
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
    expect(orderPulseThreads([rows[0]!, arranged], () => "older")[0]?.id).toBe("arranged");
    const group = { old: "running", attention: "older", recent: "finished" } as const;
    expect(
      orderPulseThreads(rows, (item) => group[item.id as keyof typeof group] ?? "stuck").map(
        (item) => item.id,
      ),
    ).toEqual(["invalid-date", "old", "recent", "attention"]);
  });

  it("groups running work first and folds finished work into finished, then older", () => {
    const now = Date.parse("2026-12-13T12:00:00Z");
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(pulseGroup("running", ago(10 * PULSE_JUST_FINISHED_MS), now)).toBe("running");
    expect(pulseGroup("waiting", ago(10 * PULSE_JUST_FINISHED_MS), now)).toBe("waiting");
    expect(pulseGroup("stuck", null, now)).toBe("stuck");
    expect(pulseGroup("done", ago(60_000), now)).toBe("finished");
    expect(pulseGroup("pr-waiting", ago(PULSE_JUST_FINISHED_MS - 1), now)).toBe("finished");
    expect(pulseGroup("done", ago(PULSE_JUST_FINISHED_MS), now)).toBe("older");
    expect(pulseGroup("done", null, now)).toBe("older");
    expect(pulseGroup("done", "invalid", now)).toBe("older");
  });

  describe("row", () => {
    const settled = {
      ...thread(),
      source: { latestVisibleMessage: null, pendingRuntimeRequest: null },
    };
    const base = {
      prs: [],
      activityAt: "2026-12-13T11:59:00Z",
      nowMs: Date.parse("2026-12-13T12:00:00Z"),
    };
    const pr = { number: 12, repository: "owner/repo", state: "open" as const };
    const reason = (row: ReturnType<typeof pulseRow>) => row.reason?.text ?? null;

    it("says why a thread is waiting, from the state it already has", () => {
      expect(reason(pulseRow({ ...settled, hasPendingUserInput: true }, base))).toBe(
        "Asked you a question",
      );
      expect(reason(pulseRow({ ...settled, hasPendingApprovals: true }, base))).toBe(
        "Waiting for your approval",
      );
      expect(
        reason(
          pulseRow({ ...settled, interactionMode: "plan", hasActionableProposedPlan: true }, base),
        ),
      ).toBe("Plan waiting for approval");
      expect(pulseRow({ ...settled, hasPendingUserInput: true }, base)).toMatchObject({
        status: "waiting",
        group: "waiting",
      });
    });

    it("puts a stuck thread in Stuck, but never over running work or a question", () => {
      const stuck = { kind: "failed", reason: "Run failed: tests" } as const;
      expect(pulseRow(settled, base).group).not.toBe("stuck");
      expect(pulseRow(settled, { ...base, stuck })).toMatchObject({
        status: "stuck",
        group: "stuck",
        reason: { text: "Run failed: tests", failing: true },
      });
      expect(pulseRow({ ...settled, remoteWorking: true }, { ...base, stuck }).group).toBe(
        "running",
      );
      expect(pulseRow({ ...settled, hasPendingUserInput: true }, { ...base, stuck }).group).toBe(
        "waiting",
      );
      const failed = { ...settled, runtime: { status: "failed", activeRunId: null } } as never;
      // A failure is ours to fix, so it is never waiting on you.
      expect(pulseRow(failed, base)).toMatchObject({ status: "stuck", group: "stuck" });
      expect(pulseRow(failed, { ...base, stuck }).group).toBe("stuck");
    });

    it("puts a usage limit wait in Running when it lifts by itself", () => {
      const limited = {
        ...settled,
        runtime: {
          status: "failed",
          activeRunId: null,
          lastErrorClass: "usage_limit",
          usageLimitResetAt: "2026-12-13T14:30:00Z",
        },
      } as never;
      const afterReset = { ...base, nowMs: Date.parse("2026-12-13T15:00:00Z") };
      expect(pulseRow(limited, afterReset).group).toBe("stuck");
      expect(pulseRow(limited, afterReset).reason).toMatchObject({
        text: "Hit a usage limit",
        failing: true,
      });
      const waiting = pulseRow(limited, {
        ...base,
        nowMs: Date.parse("2026-12-13T12:00:00Z"),
        limitResetLabel: "14:30",
      });
      expect(waiting.status).toBe("running");
      expect(waiting.group).toBe("running");
      expect(waiting.reason).toMatchObject({ failing: false });
      expect(mSource(waiting.reason!.text as never)).toBe("Resumes 14:30");
    });

    it("puts a struggling host's thread in Stuck, not waiting", () => {
      expect(pulseRow(settled, { ...base, pressureNote: "Host is out of memory" })).toMatchObject({
        group: "stuck",
        reason: { text: "Host is out of memory", message: false },
      });
    });

    it("uses available assistant text and names pull requests without their number", () => {
      const text = (value: string, failing = false) =>
        expect.objectContaining({ text: value, failing });
      expect(
        pulseRow(settled, { ...base, assistantText: "\nFinished the sidebar.\nMore." }).reason,
      ).toEqual(text("Finished the sidebar."));
      expect(
        pulseRow(settled, { ...base, assistantText: "## Done\nMore detail." }).reason,
      ).toBeNull();
      expect(pulseRow(settled, { ...base, assistantText: "Done." }).reason).toBeNull();
      expect(pulseRow(settled, base).reason).toBeNull();
      expect(pulseRow(settled, { ...base, prs: [{ ...pr, state: "merged" }] }).reason).toEqual(
        text("PR merged"),
      );
      expect(pulseRow(settled, { ...base, prs: [pr], assistantText: "Finished." }).reason).toEqual(
        text("PR ready"),
      );
      expect(
        pulseRow(settled, { ...base, prs: [{ ...pr, checksState: "pending" }] }).reason,
      ).toEqual(text("PR checks running"));
      expect(
        pulseRow(settled, { ...base, prs: [{ ...pr, checksState: "failing" }] }).reason,
      ).toEqual(text("PR checks failing", true));
      const old = { ...pr, state: "merged" as const, linkedAt: "2026-12-11T10:00:00Z" };
      const newest = {
        ...old,
        number: 416,
        state: "closed" as const,
        linkedAt: "2026-12-13T10:00:00Z",
      };
      expect(pulseRow(settled, { ...base, prs: [old, newest] }).reason).toEqual(text("PR closed"));
      expect(pulseRow(settled, { ...base, prs: [old, newest, pr] }).reason).toEqual(
        text("PR ready"),
      );
      expect(
        pulseRow({ ...settled, remoteWorking: true }, { ...base, prs: [pr] }).reason,
      ).toBeNull();
    });
  });

  it("drops a leading project name that the project's logo already shows", () => {
    const atlas = ["Atlas"];
    expect(stripProjectPrefix("ATLAS: fix the sidebar", atlas)).toBe("Fix the sidebar");
    expect(stripProjectPrefix("atlas | review changes", atlas)).toBe("Review changes");
    expect(stripProjectPrefix("#Atlas | review changes", atlas)).toBe("Review changes");
    expect(stripProjectPrefix("Atlas - review changes", atlas)).toBe("Review changes");
    expect(stripProjectPrefix("ATLAS refresh the hero", atlas)).toBe("Refresh the hero");
    expect(stripProjectPrefix("Atlas", atlas)).toBe("Atlas");
    expect(stripProjectPrefix("Atlas:", atlas)).toBe("Atlas:");
    expect(stripProjectPrefix("Atlassian login", atlas)).toBe("Atlassian login");
    expect(stripProjectPrefix("Fix Atlas: later", atlas)).toBe("Fix Atlas: later");
    expect(stripProjectPrefix("Oz Lab: tidy up", ["Oz Lab"])).toBe("Tidy up");
    expect(stripProjectPrefix("Atlas.web: x", ["Atlas.web"])).toBe("X");
    expect(stripProjectPrefix("Other: x", atlas)).toBe("Other: x");
    expect(stripProjectPrefix("Atlas: x", [null])).toBe("Atlas: x");
    expect(stripProjectPrefix("  Atlas: x ", [])).toBe("Atlas: x");
  });

  it("drops the project's name, repo name or slug in any case, with any separator", () => {
    const names = projectPrefixNames(
      {
        title: "Atlas Site",
        workspaceRoot: "/home/me/code/atlas-site",
        repositoryIdentity: {
          canonicalKey: "github.com/acme/atlas-site",
          owner: "acme",
          name: "atlas-site",
        },
      },
      "ATLAS-SITE",
    );
    expect(names).toEqual(expect.arrayContaining(["atlas-site", "acme/atlas-site", "Atlas Site"]));
    for (const title of [
      "ATLAS-SITE fix footer",
      "atlas-site: fix footer",
      "Atlas-Site - fix footer",
      "atlas-site \u2013 fix footer",
      "atlas-site \u2014 fix footer",
      "atlas-site / fix footer",
      "atlas-site | fix footer",
      "atlas-site \u00b7 fix footer",
      "acme/atlas-site: fix footer",
      "Atlas Site: fix footer",
      "ATLAS-SITE:fix footer",
    ]) {
      expect(stripProjectPrefix(title, names)).toBe("Fix footer");
    }
    expect(stripProjectPrefix("atlas-site", names)).toBe("atlas-site");
    expect(stripProjectPrefix("Atlas-Site \u2014", names)).toBe("Atlas-Site \u2014");
    expect(stripProjectPrefix("atlas-sites: fix", names)).toBe("atlas-sites: fix");
    expect(projectPrefixNames(null, null)).toEqual([]);
  });

  it("counts waiting threads per space exactly as the waiting line lists them", () => {
    type Shell = Parameters<typeof pulseWaitingBySpace>[0][number];
    const shell = (id: string, patch: Record<string, unknown> = {}) =>
      ({
        ...thread({ hasPendingUserInput: true }),
        id,
        environmentId: "env",
        projectId: "p",
        title: `Thread ${id}`,
        archivedAt: null,
        lineage: { relationshipToParent: null },
        source: { latestVisibleMessage: null },
        settledOverride: null,
        snoozedUntil: null,
        snoozedAt: null,
        latestUserMessageAt: null,
        ...patch,
      }) as unknown as Shell;
    const nowMs = Date.parse("2026-12-26T12:00:00Z");
    const shells = [
      shell("a"),
      shell("b", { archivedAt: "2026-12-01T00:00:00Z" }),
      shell("c", { hasPendingUserInput: false }),
      shell("d", { title: "..", hasPendingUserInput: true }),
      shell("e", { projectId: "hidden" }),
      shell("f", { hasPendingUserInput: false, id: "f" }),
      shell("g", { projectId: "q" }),
      shell("h", {
        snoozedUntil: "2026-12-26T15:00:00Z",
        snoozedAt: "2026-12-26T11:30:00Z",
        pendingUserInputAt: "2026-12-26T11:00:00Z",
      }),
      shell("i", { settledOverride: "settled" }),
      shell("j", { hasPendingUserInput: false, runtime: { status: "failed", activeRunId: null } }),
    ];
    const counts = pulseWaitingBySpace(shells, {
      delegatedUnderParent: new Set(),
      spaceOf: (item) => (item.projectId === "q" ? "work" : "personal"),
      hostStruggling: (item) => item.id === "f",
      listed: (item) => item.projectId !== "hidden",
      nowMs,
    });
    // a and g ask a question. b is archived, c is idle, d is an empty draft, e is hidden, f's host
    // struggles, h is snoozed, i is settled and j only failed.
    expect(counts).toEqual({ personal: 1, work: 1 });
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
    expect(pulseLabel(named("New thread", "user", "Fix the login\nredirect"), ["web"])).toEqual({
      title: "Fix the login redirect",
    });
    expect(pulseLabel(named("New thread", "assistant", "On it."), ["web"])).toEqual({
      title: null,
    });
    expect(pulseLabel(named(" "), ["web"]).title).toBeNull();
    expect(pulseLabel(named("Checkout: fix the total"), ["Checkout"]).title).toBe("Fix the total");
    expect(pulseLabel(named("Checkout: fix the total"), []).title).toBe("Checkout: fix the total");
  });

  it("hides threads nobody named or wrote in", () => {
    const shell = (title: string, withMessage = false) => ({
      title,
      source: {
        latestVisibleMessage: withMessage
          ? ({ role: "user", text: "hi" } as NonNullable<
              Parameters<typeof isEmptyPulseDraft>[0]["source"]["latestVisibleMessage"]
            >)
          : null,
      },
    });
    expect(isEmptyPulseDraft(shell(".."))).toBe(true);
    expect(isEmptyPulseDraft(shell("   "))).toBe(true);
    expect(isEmptyPulseDraft(shell(""))).toBe(true);
    expect(isEmptyPulseDraft(shell("New thread"))).toBe(true);
    expect(isEmptyPulseDraft(shell("..", true))).toBe(false);
    expect(isEmptyPulseDraft(shell("Fix the login"))).toBe(false);
    expect(isEmptyPulseDraft(shell("2"))).toBe(false);
  });

  describe("what the user put off beats what a thread is doing", () => {
    const nowMs = Date.parse("2026-12-26T12:00:00Z");
    const when = "2026-12-26T11:00:00Z";
    const snoozed = {
      ...thread(),
      snoozedUntil: "2026-12-26T15:00:00Z",
      snoozedAt: when,
      latestUserMessageAt: "2026-12-26T10:00:00Z",
      settledOverride: null,
      pinnedAt: null,
      source: { latestVisibleMessage: null, pendingRuntimeRequest: null },
    };
    const failure = {
      runtime: {
        status: "failed",
        activeRunId: null,
        lastErrorClass: "usage_limit",
        usageLimitResetAt: "2026-12-26T14:00:00Z",
        updatedAt: "2026-12-26T11:30:00Z",
      },
      latestRun: { status: "failed", completedAt: "2026-12-26T11:30:00Z" },
    };
    const states = {
      question: { hasPendingUserInput: true, pendingUserInputAt: "2026-12-26T10:30:00Z" },
      failed: failure,
      "failed on a usage limit after it was snoozed": failure,
      running: { remoteWorking: true },
      finished: {},
      pinned: { pinnedAt: "2026-12-20T00:00:00Z", pinOrderKey: "a" },
    };
    const state = (patch: object) =>
      pulseState({ ...snoozed, ...patch } as never, {
        nowMs,
        activityAt: "2026-12-26T11:55:00Z",
      });

    it.each(Object.entries(states))(
      "keeps a snoozed thread out of every line but Later: %s",
      (_name, patch) => {
        expect(state(patch)).toMatchObject({ group: "later", hold: "later" });
      },
    );
    it.each(Object.entries(states))(
      "keeps a settled thread out of every line but older: %s",
      (_name, patch) => {
        expect(
          state({ ...patch, snoozedUntil: null, snoozedAt: null, settledOverride: "settled" }),
        ).toMatchObject({ status: "done", group: "older", hold: "settled" });
      },
    );

    it("lets settled win over a snooze", () => {
      expect(pulseHold({ ...snoozed, settledOverride: "settled" } as never, nowMs)).toBe("settled");
    });

    it("brings a thread back at its time, or when the user writes in it", () => {
      expect(pulseHold(snoozed as never, nowMs)).toBe("later");
      expect(pulseHold(snoozed as never, Date.parse("2026-12-26T15:00:00Z"))).toBeNull();
      expect(
        pulseHold({ ...snoozed, latestUserMessageAt: "2026-12-26T11:30:00Z" } as never, nowMs),
      ).toBeNull();
    });

    it("brings a thread back when it asks something new, not for a question it already had", () => {
      const asked = { hasPendingUserInput: true };
      expect(
        pulseHold(
          { ...snoozed, ...asked, pendingUserInputAt: "2026-12-26T10:30:00Z" } as never,
          nowMs,
        ),
      ).toBe("later");
      expect(
        pulseHold(
          { ...snoozed, ...asked, pendingUserInputAt: "2026-12-26T11:45:00Z" } as never,
          nowMs,
        ),
      ).toBeNull();
      expect(pulseHold({ ...snoozed, hasPendingApprovals: true } as never, nowMs)).toBeNull();
    });
  });
});
