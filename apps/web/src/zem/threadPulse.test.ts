import { describe, expect, it } from "vite-plus/test";
import { mSource } from "gt-react";
import { activeOrderKeyAt } from "@t3tools/client-runtime/state/thread-sort";
import {
  isEmptyPulseDraft,
  orderPulseThreads,
  projectPrefixNames,
  pulseNeedsYouBySpace,
  PULSE_JUST_FINISHED_MS,
  pulseGroup,
  pulseLabel,
  pulseRow,
  shouldTidyPulsePin,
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
    const byStatus = (item: (typeof rows)[number]) =>
      pulseGroup(threadPulseStatus(item), item.updatedAt, Date.parse("2026-12-13T11:30:00Z"));
    expect(orderPulseThreads(rows, byStatus).map((item) => item.id)).toEqual([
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
    expect(orderPulseThreads([rows[0]!, arranged], () => "older")[0]?.id).toBe("arranged");
    expect(
      orderPulseThreads(
        [
          rows[0]!,
          {
            ...arranged,
            activeOrderAt: "2026-12-13T10:30:00Z",
            latestUserMessageAt: "2026-12-13T10:45:00Z",
          },
        ],
        () => "older",
      )[0]?.id,
    ).toBe("recent");
    const group = { old: "running", attention: "older", recent: "just-finished" } as const;
    expect(
      orderPulseThreads(rows, (item) => group[item.id as keyof typeof group] ?? "stuck").map(
        (item) => item.id,
      ),
    ).toEqual(["pin-a", "pin-b", "invalid-date", "old", "recent", "attention"]);
  });

  it("groups running work first and folds finished work into Just finished, then Older", () => {
    const now = Date.parse("2026-12-13T12:00:00Z");
    const ago = (ms: number) => new Date(now - ms).toISOString();
    expect(pulseGroup("running", ago(10 * PULSE_JUST_FINISHED_MS), now)).toBe("running");
    expect(pulseGroup("needs-you", ago(10 * PULSE_JUST_FINISHED_MS), now)).toBe("needs-you");
    expect(pulseGroup("stuck", null, now)).toBe("stuck");
    expect(pulseGroup("done", ago(60_000), now)).toBe("just-finished");
    expect(pulseGroup("pr-waiting", ago(PULSE_JUST_FINISHED_MS - 1), now)).toBe("just-finished");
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

    it("says why a thread needs you, from the state it already has", () => {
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
        status: "needs-you",
        group: "needs-you",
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
        "needs-you",
      );
      const failed = { ...settled, runtime: { status: "failed", activeRunId: null } } as never;
      expect(pulseRow(failed, base).group).toBe("needs-you");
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
      expect(pulseRow(limited, afterReset).group).toBe("needs-you");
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

    it("sends a struggling host's thread to Needs you", () => {
      expect(pulseRow(settled, { ...base, pressureNote: "Host is out of memory" })).toMatchObject({
        group: "needs-you",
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

  it("counts waiting threads per space exactly as the Needs you list lists them", () => {
    type Shell = Parameters<typeof pulseNeedsYouBySpace>[0][number];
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
        ...patch,
      }) as unknown as Shell;
    const shells = [
      shell("a"),
      shell("b", { archivedAt: "2026-12-01T00:00:00Z" }),
      shell("c", { hasPendingUserInput: false }),
      shell("d", { title: "..", hasPendingUserInput: true }),
      shell("e", { projectId: "hidden" }),
      shell("f", { hasPendingUserInput: false, id: "f" }),
      shell("g", { projectId: "q" }),
    ];
    const counts = pulseNeedsYouBySpace(shells, {
      delegatedUnderParent: new Set(),
      spaceOf: (item) => (item.projectId === "q" ? "work" : "personal"),
      hostStruggling: (item) => item.id === "f",
      listed: (item) => item.projectId !== "hidden",
    });
    // a and g wait, f's host is struggling; b is archived, c is idle, d is an empty draft, e is hidden.
    expect(counts).toEqual({ personal: 2, work: 1 });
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
});
