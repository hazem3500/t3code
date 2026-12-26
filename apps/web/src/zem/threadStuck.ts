import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  backgroundWorkHoldsCompletion,
  isPullRequestWatchTask,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";
import { msg, type Msg } from "gt-react";

/**
 * Stuck: stopped with work left. Read from the thread shell alone, so never while it needs the user,
 * runs or is settled. The quiet-wait rule borrows the 3-minute stall watchdog of imetn/t4code (MIT).
 */
export type StuckReason = string | Msg;
export type StuckKind = "failed" | "interrupted" | "dead-wait";
export interface ThreadStuck {
  readonly kind: StuckKind;
  readonly reason: StuckReason;
}

/** Older threads are history, not stuck work: they fold into Older. */
export const STUCK_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
/** How long a wait may show no thread activity before its background task counts as gone. */
export const STUCK_WAIT_QUIET_MS = 20 * 60 * 1000;

export type StuckThread = Pick<
  EnvironmentThreadShell,
  | "runtime"
  | "latestRun"
  | "latestUserMessageAt"
  | "updatedAt"
  | "archivedAt"
  | "settledOverride"
  | "settledAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "interactionMode"
  | "hasActionableProposedPlan"
> &
  Partial<
    Pick<
      EnvironmentThreadShell,
      | "pendingSubagentRequest"
      | "pendingGuestMessageCount"
      | "pendingBackgroundTasks"
      | "remoteWorking"
      | "runningSubagentCount"
      | "blockedOnThreadWait"
    >
  > & {
    readonly source: Pick<
      EnvironmentThreadShell["source"],
      "status" | "latestVisibleMessage" | "updatedAt"
    > &
      Partial<
        Pick<
          EnvironmentThreadShell["source"],
          | "lastError"
          | "lastErrorClass"
          | "usageLimitResetAt"
          | "latestRunStopRequested"
          | "pendingRuntimeRequest"
          | "activeRunId"
        >
      >;
  };

const ACTIVE_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

function ms(value: string | DateTime.Utc | null | undefined): number {
  if (!value) return Number.NaN;
  return typeof value === "string" ? Date.parse(value) : DateTime.toEpochMillis(value);
}

/** One short line of an error, as the agent's own words. */
export function shortError(error: string | null | undefined): string | null {
  const line = (error ?? "")
    .split("\n")
    .map((part) => part.replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!line) return null;
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line;
}

export function threadStuck(thread: StuckThread, nowMs: number): ThreadStuck | null {
  const { source } = thread;
  const settled =
    thread.archivedAt !== null ||
    thread.settledOverride === "settled" ||
    (thread.settledAt !== null && thread.settledOverride !== "active");
  const needsYou =
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    source.pendingRuntimeRequest != null ||
    (thread.interactionMode === "plan" && thread.hasActionableProposedPlan);
  const tasks = (thread.pendingBackgroundTasks ?? []).filter(
    (task) => !isPullRequestWatchTask(task),
  );
  const runtimeStatus = thread.runtime?.status ?? "idle";
  const running =
    ACTIVE_STATUSES.has(runtimeStatus) ||
    ACTIVE_STATUSES.has(source.status) ||
    thread.runtime?.activeRunId != null ||
    source.activeRunId != null ||
    thread.remoteWorking === true ||
    thread.blockedOnThreadWait === true ||
    (thread.runningSubagentCount ?? 0) > 0;
  if (settled || needsYou || running || tasks.some((task) => task.needsUserAction === true)) {
    return null;
  }
  const activityAt = ms(resolveThreadActivityTimestamp(thread));
  if (!Number.isFinite(activityAt) || nowMs - activityAt > STUCK_MAX_AGE_MS) return null;

  const runStatus = thread.latestRun?.status;
  const lastError = source.lastError ?? thread.runtime?.lastError ?? null;
  const errorClass = source.lastErrorClass ?? thread.runtime?.lastErrorClass ?? null;
  if (runStatus === "failed" || source.status === "failed" || runtimeStatus === "failed") {
    // A limit that lifts by itself is a wait, not a failure; the row says when.
    if (errorClass === "usage_limit") {
      const resetAt = ms(source.usageLimitResetAt ?? thread.runtime?.usageLimitResetAt);
      if (!Number.isFinite(resetAt) || resetAt > nowMs) return null;
    }
    const error = shortError(lastError);
    return {
      kind: "failed",
      reason: error ? msg`Run failed: ${{ error }}` : msg("Run failed"),
    };
  }

  const stopped = runStatus === "interrupted" || source.status === "interrupted";
  if (stopped && source.latestRunStopRequested !== true) {
    return { kind: "interrupted", reason: msg("Stopped unexpectedly") };
  }

  // A completed turn with a visible answer is a finished thread. Whatever the answer says it will
  // do next, and whatever task bookkeeping the shell still lists, the user takes it from here.
  const latest = source.latestVisibleMessage;
  if (runStatus === "completed" && latest?.role === "assistant" && latest.text.trim() !== "") {
    return null;
  }

  const quietSince = Math.max(
    activityAt,
    ms(source.updatedAt) || 0,
    ms(source.latestVisibleMessage?.updatedAt) || 0,
  );
  // The shell lists a task until the server sees it end, so a held wait that stays silent is
  // the closest sign that nothing is left behind it.
  if (backgroundWorkHoldsCompletion(tasks) && nowMs - quietSince > STUCK_WAIT_QUIET_MS) {
    return {
      kind: "dead-wait",
      reason: msg("Its background task has been silent for 20 minutes"),
    };
  }
  return null;
}
