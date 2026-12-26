import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import {
  activeOrderKeyAt,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import type { PullRequestSummary } from "@t3tools/contracts/pullRequest";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { threadTitleTextFromPrompt } from "@t3tools/client-runtime/operations";
import { markdownPlainText } from "../components/chat/timelineMinimapItems";
import { msg, type Msg } from "gt-react";
import type { ThreadStuck } from "./threadStuck";

/** What a thread is doing. "stuck" comes from `threadStuck` (zem/threadStuck.ts). */
export type ThreadPulseStatus = "needs-you" | "stuck" | "running" | "pr-waiting" | "done";
export const THREAD_PULSE_LABEL = {
  "needs-you": msg("Needs you"),
  stuck: msg("Stuck"),
  running: msg("Running"),
  "pr-waiting": msg("PR waiting"),
  done: msg("Done"),
} as const;

/** The groups the list shows under Pinned, top to bottom. */
export type PulseGroup = "needs-you" | "stuck" | "running" | "just-finished" | "older";
export const THREAD_PULSE_GROUPS = [
  "needs-you",
  "stuck",
  "running",
  "just-finished",
  "older",
] as const satisfies readonly PulseGroup[];
export const PULSE_GROUP_LABEL = {
  "needs-you": msg("Needs you"),
  stuck: msg("Stuck"),
  running: msg("Running"),
  "just-finished": msg("Just finished"),
  older: msg("Older"),
} as const;

/** A finished thread stays under "Just finished" for this long, then folds into Older. */
export const PULSE_JUST_FINISHED_MS = 3 * 60 * 60 * 1000;

export function pulseGroup(
  status: ThreadPulseStatus,
  activityAt: string | null,
  nowMs: number,
): PulseGroup {
  if (status === "needs-you" || status === "stuck" || status === "running") return status;
  const at = activityAt === null ? Number.NaN : Date.parse(activityAt);
  return Number.isFinite(at) && nowMs - at < PULSE_JUST_FINISHED_MS ? "just-finished" : "older";
}

export type PulsePullRequest = Pick<ThreadPullRequestLink, "number" | "repository"> & {
  readonly state: "open" | "closed" | "merged";
  readonly checksState?: PullRequestSummary["checksState"];
  readonly stateKnown?: boolean;
  readonly linkedAt?: string;
};

function pulsePullRequests(
  thread: Pick<EnvironmentThreadShell, "pullRequests">,
): PulsePullRequest[] {
  return thread.pullRequests
    .filter((link) => link.source !== "stack-dismissed")
    .map((link) => ({
      ...link,
      state: link.snapshot?.state ?? "open",
      checksState: link.snapshot?.checksState,
    }));
}

export type PulseThread = ThreadListStatusInput &
  Pick<
    EnvironmentThreadShell,
    "interactionMode" | "hasActionableProposedPlan" | "runningSubagentCount" | "pullRequests"
  > & {
    readonly latestRun?: EnvironmentThreadShell["latestRun"];
    readonly source?: Partial<Pick<EnvironmentThreadShell["source"], "usageLimitResetAt">>;
  };

type PulseActivityThread = PulseThread &
  Pick<
    EnvironmentThreadShell,
    "pinnedAt" | "pinOrderKey" | "latestUserMessageAt" | "latestRun" | "updatedAt"
  > & {
    readonly activeOrderKey?: string | null;
    readonly activeOrderAt?: string | null;
  };

export function pulseOrderKey(thread: PulseActivityThread): string {
  const activity = resolveThreadActivityTimestamp(thread);
  const timestamp = activity === null ? 0 : Date.parse(activity);
  const arrangedAt = thread.activeOrderAt == null ? NaN : Date.parse(thread.activeOrderAt);
  return thread.activeOrderKey && arrangedAt >= timestamp
    ? thread.activeOrderKey
    : activeOrderKeyAt(timestamp);
}

/** A usage limit that lifts by itself is the thread waiting its turn, not something for the user. */
function waitsForLimit(thread: PulseThread, nowMs: number): boolean {
  if (resolveThreadListStatus(thread) !== "limited") return false;
  const resetAt = thread.source?.usageLimitResetAt ?? thread.runtime?.usageLimitResetAt ?? null;
  return resetAt !== null && Date.parse(resetAt) > nowMs;
}

export function threadPulseStatus(
  thread: PulseThread,
  prs: ReadonlyArray<PulsePullRequest> = pulsePullRequests(thread),
  stuck: ThreadStuck | null = null,
  nowMs: number = Date.now(),
): ThreadPulseStatus {
  const status = resolveThreadListStatus(thread);
  if (["approval", "input", "request", "offline"].includes(status)) return "needs-you";
  const working =
    (thread.runtime !== null &&
      ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status) &&
      thread.runtime.activeRunId !== null) ||
    thread.remoteWorking ||
    (thread.runningSubagentCount ?? 0) > 0;
  if (stuck && !working) return "stuck";
  if (!working && waitsForLimit(thread, nowMs)) return "running";
  if (["failed", "limited"].includes(status)) return "needs-you";
  if (working) return "running";
  if (
    thread.latestRun?.status === "failed" ||
    (thread.interactionMode === "plan" && thread.hasActionableProposedPlan)
  )
    return "needs-you";
  return prs.some((pr) => pr.state === "open") ? "pr-waiting" : "done";
}

export function shouldTidyPulsePin(
  before: { status: ThreadPulseStatus; knownOpen: boolean },
  status: ThreadPulseStatus,
  keepPinned: boolean,
): boolean {
  return (
    !keepPinned &&
    status === "done" &&
    before.status !== "done" &&
    (before.status !== "pr-waiting" || before.knownOpen)
  );
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * The title without a leading project name, for rows that show the project's logo: "Atlas: x",
 * "#Atlas | x", "Atlas - x" and "Atlas x" all become "X". A title that is only the name stays whole.
 */
export function stripProjectPrefix(
  title: string,
  projectNames: readonly (string | null)[],
): string {
  const full = title.trim();
  for (const name of projectNames
    .map((item) => item?.trim() ?? "")
    .toSorted((a, b) => b.length - a.length)) {
    if (name === "") continue;
    const match = new RegExp(
      `^#?\\s*${escapeRegExp(name)}(?:\\s*[:|\\-\\u2013\\u2014]+\\s*|\\s+)(?=\\S)`,
      "iu",
    ).exec(full);
    if (match) {
      const rest = full.slice(match[0].length);
      return rest.charAt(0).toLocaleUpperCase() + rest.slice(1);
    }
  }
  return full;
}

/** A row's name. An unnamed thread goes by the user's words; with none, `title` is null. */
export function pulseLabel(
  thread: Pick<EnvironmentThreadShell, "title"> & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
  projectNames: readonly (string | null)[],
): { title: string | null } {
  const name = thread.title.trim();
  if (name !== "" && name !== "New thread") {
    return { title: stripProjectPrefix(name, projectNames) };
  }
  const latest = thread.source.latestVisibleMessage;
  const words = latest?.role === "user" ? threadTitleTextFromPrompt(latest.text) : "";
  return { title: words || null };
}

/** A thread nobody named or wrote in (a ".." placeholder, a blank title, no messages) is not worth a row. */
export function isEmptyPulseDraft(
  thread: Pick<EnvironmentThreadShell, "title"> & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
): boolean {
  const title = thread.title.trim();
  const unnamed = title === "" || title === "New thread" || !/[\p{L}\p{N}]/u.test(title);
  return unnamed && thread.source.latestVisibleMessage == null;
}

/** The line under a title: why it needs you (or is stuck), or a quiet note on how it ended. */
export type PulseReason =
  | {
      readonly text: string | Msg;
      readonly failing: boolean;
      /** Our own copy, which the row translates. */
      readonly message: true;
    }
  | {
      /** The thread's own words. */
      readonly text: string;
      readonly failing: boolean;
      readonly message: false;
    };
const copy = (text: string | Msg, failing = false): PulseReason => ({
  text,
  failing,
  message: true,
});

const PR_REASON = {
  failing: msg("PR checks failing"),
  pending: msg("PR checks running"),
  ready: msg("PR ready"),
  merged: msg("PR merged"),
  closed: msg("PR closed"),
} as const;

function needsYouReason(thread: PulseThread): PulseReason {
  const status = resolveThreadListStatus(thread);
  switch (status) {
    case "approval":
      return copy(msg("Waiting for your approval"));
    case "input":
      return copy(msg("Asked you a question"));
    case "request":
      return copy(msg("A guest message is waiting"));
    case "limited":
      return copy(msg("Hit a usage limit"), true);
    case "offline":
      return copy(msg("Machine is offline"), true);
    case "failed":
      return copy(msg("The run failed"), true);
    default:
      return thread.latestRun?.status === "failed"
        ? copy(msg("The run failed"), true)
        : copy(msg("Plan waiting for approval"));
  }
}

/** One row of the list: its state, its group and the line under the title. */
export interface PulseRow {
  readonly status: ThreadPulseStatus;
  readonly group: PulseGroup;
  readonly reason: PulseReason | null;
}

export function pulseRow(
  thread: PulseThread & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
  options: {
    readonly prs: ReadonlyArray<PulsePullRequest>;
    readonly activityAt: string | null;
    readonly nowMs: number;
    readonly assistantText?: string | null;
    /** Set when the thread stopped with work left (`threadStuck`). */
    readonly stuck?: ThreadStuck | null;
    /** When a usage limit lifts, as a time of day; the row says it waits instead of failing. */
    readonly limitResetLabel?: string | null;
    /** A host that is struggling puts its thread in Needs you. */
    readonly pressureNote?: string | null;
  },
): PulseRow {
  const line = (value: string) =>
    value
      .trim()
      .split("\n")
      .find((part) => part.trim())
      ?.trim() ?? null;
  const status = options.pressureNote
    ? "needs-you"
    : threadPulseStatus(thread, options.prs, options.stuck ?? null, options.nowMs);
  const limitWait =
    status === "running" &&
    !options.pressureNote &&
    options.limitResetLabel != null &&
    resolveThreadListStatus(thread) === "limited";
  const group = pulseGroup(status, options.activityAt, options.nowMs);
  if (options.pressureNote) {
    return {
      status,
      group,
      reason: { text: options.pressureNote, failing: false, message: false },
    };
  }
  if (status === "stuck" && options.stuck) {
    return { status, group, reason: { text: options.stuck.reason, failing: true, message: true } };
  }
  if (limitWait) {
    const time = options.limitResetLabel;
    return { status, group, reason: copy(msg`Resumes ${{ time }}`) };
  }
  if (status === "needs-you") {
    return { status, group, reason: needsYouReason(thread) };
  }
  if (status === "running") return { status, group, reason: null };
  const newest = options.prs.toSorted((a, b) => (b.linkedAt ?? "").localeCompare(a.linkedAt ?? ""));
  const pr = newest.find((item) => item.state === "open") ?? newest[0];
  if (pr) {
    if (pr.state !== "open") return { status, group, reason: copy(PR_REASON[pr.state]) };
    const checks =
      pr.checksState === "failing" || pr.checksState === "pending" ? pr.checksState : null;
    return {
      status,
      group,
      reason: copy(PR_REASON[checks ?? "ready"], checks === "failing"),
    };
  }
  const latest = thread.source.latestVisibleMessage;
  const assistantLine = line(
    latest?.role === "assistant" ? latest.text : (options.assistantText ?? ""),
  );
  const plain = assistantLine ? markdownPlainText(assistantLine.slice(0, 1_500)).trim() : "";
  return {
    status,
    group,
    reason:
      !plain || /^done[.!]?$/i.test(plain) ? null : { text: plain, failing: false, message: false },
  };
}

export function orderPulseThreads<T extends PulseActivityThread>(
  threads: readonly T[],
  groupOf: (thread: T) => PulseGroup,
): T[] {
  return threads.toSorted((a, b) => {
    if (a.pinnedAt !== null || b.pinnedAt !== null) {
      if (a.pinnedAt === null) return 1;
      if (b.pinnedAt === null) return -1;
      return (a.pinOrderKey ?? a.pinnedAt).localeCompare(b.pinOrderKey ?? b.pinnedAt);
    }
    const group = THREAD_PULSE_GROUPS.indexOf(groupOf(a)) - THREAD_PULSE_GROUPS.indexOf(groupOf(b));
    return group || pulseOrderKey(a).localeCompare(pulseOrderKey(b));
  });
}
