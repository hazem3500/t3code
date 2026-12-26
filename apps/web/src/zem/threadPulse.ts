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
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { msg, type Msg } from "gt-react";
import { zemLogoNames } from "./projectLogos";
import type { ThreadStuck } from "./threadStuck";

/** What a thread is doing. "stuck" comes from `threadStuck` (zem/threadStuck.ts). */
export type ThreadPulseStatus = "waiting" | "stuck" | "running" | "pr-waiting" | "done";
export const THREAD_PULSE_LABEL = {
  waiting: msg("Waiting"),
  stuck: msg("Stuck"),
  running: msg("Running"),
  "pr-waiting": msg("PR waiting"),
  done: msg("Done"),
} as const;

/**
 * The quiet lines under Now, top to bottom. "later" is the thread's own hold (snoozed), "older" the
 * long tail of finished work; the rest follow what the thread is doing.
 */
export type PulseGroup = "waiting" | "stuck" | "running" | "finished" | "later" | "older";
export const THREAD_PULSE_GROUPS = [
  "waiting",
  "stuck",
  "running",
  "finished",
  "later",
  "older",
] as const satisfies readonly PulseGroup[];

/** What follows a quiet line's count: "8 running", "3 finished", "4 for later". */
export const QUIET_LINE_LABEL = {
  waiting: msg("waiting"),
  stuck: msg("stuck"),
  running: msg("running"),
  finished: msg("finished"),
  later: msg("for later"),
  older: msg("older"),
} as const;

/** A finished thread stays under "finished" for this long, then folds into older. */
export const PULSE_JUST_FINISHED_MS = 3 * 60 * 60 * 1000;

export function pulseGroup(
  status: ThreadPulseStatus,
  activityAt: string | null,
  nowMs: number,
): PulseGroup {
  if (status === "waiting" || status === "stuck" || status === "running") return status;
  const at = activityAt === null ? Number.NaN : Date.parse(activityAt);
  return Number.isFinite(at) && nowMs - at < PULSE_JUST_FINISHED_MS ? "finished" : "older";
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
  // Waiting is only a real question or approval. A failure, a limit or an offline machine is not.
  if (["approval", "input", "request"].includes(status)) return "waiting";
  const working =
    (thread.runtime !== null &&
      ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status) &&
      thread.runtime.activeRunId !== null) ||
    thread.remoteWorking ||
    (thread.runningSubagentCount ?? 0) > 0;
  if (stuck && !working) return "stuck";
  if (!working && waitsForLimit(thread, nowMs)) return "running";
  if (["failed", "limited", "offline"].includes(status)) return "stuck";
  if (working) return "running";
  if (thread.interactionMode === "plan" && thread.hasActionableProposedPlan) return "waiting";
  if (thread.latestRun?.status === "failed") return "stuck";
  return prs.some((pr) => pr.state === "open") ? "pr-waiting" : "done";
}

/**
 * What the user did with a thread that overrides what it is doing: put it off until later, or
 * settled it. A held thread is never waiting, stuck or running in the list, whatever it does.
 */
export type PulseHold = "later" | "settled";
export type PulseHoldThread = Partial<
  Pick<
    EnvironmentThreadShell,
    "settledOverride" | "snoozedUntil" | "snoozedAt" | "latestUserMessageAt"
  >
> &
  Partial<
    Pick<
      EnvironmentThreadShell,
      | "hasPendingApprovals"
      | "hasPendingUserInput"
      | "pendingSubagentRequest"
      | "pendingGuestMessageCount"
      | "pendingUserInputAt"
    >
  > & { readonly source?: Pick<EnvironmentThreadShell["source"], "pendingRuntimeRequest"> };

export function pulseHold(thread: PulseHoldThread, nowMs: number): PulseHold | null {
  if (thread.settledOverride === "settled") return "settled";
  const until = thread.snoozedUntil == null ? Number.NaN : Date.parse(thread.snoozedUntil);
  if (!(until > nowMs)) return null;
  // The user writing in it ends the snooze. A failure or a finished run does not: a snoozed thread
  // stays out of the way until its time, unless it asks something new.
  const wrote =
    thread.snoozedAt != null &&
    thread.latestUserMessageAt != null &&
    Date.parse(thread.latestUserMessageAt) > Date.parse(thread.snoozedAt);
  if (wrote) return null;
  const asks = !effectiveSnoozed(
    {
      hasPendingApprovals: false,
      hasPendingUserInput: false,
      ...thread,
      runtime: null,
      session: null,
      latestRun: null,
      latestTurn: null,
    },
    { now: new Date(nowMs).toISOString() },
  );
  return asks ? null : "later";
}

/** A row's state and the quiet line it lists under, with the user's own holds applied first. */
export function pulseState(
  thread: PulseThread & PulseHoldThread,
  options: {
    readonly prs?: ReadonlyArray<PulsePullRequest>;
    readonly stuck?: ThreadStuck | null;
    readonly nowMs: number;
    /** A host that is struggling makes its thread stuck. */
    readonly hostStruggling?: boolean;
    readonly activityAt: string | null;
  },
): { status: ThreadPulseStatus; group: PulseGroup; hold: PulseHold | null } {
  const hold = pulseHold(thread, options.nowMs);
  const status =
    options.hostStruggling === true
      ? "stuck"
      : threadPulseStatus(thread, options.prs, options.stuck ?? null, options.nowMs);
  if (hold === "settled") return { status: "done", group: "older", hold };
  if (hold === "later") return { status, group: "later", hold };
  return { status, group: pulseGroup(status, options.activityAt, options.nowMs), hold };
}

/**
 * Threads waiting on you per space, counted the way the status sidebar counts its waiting line:
 * archived threads, those shown under a parent, moved copies, empty drafts, snoozed and settled
 * threads never count, and neither does a thread that only failed or hit a limit.
 */
export function pulseWaitingBySpace<
  T extends PulseThread &
    PulseHoldThread &
    Pick<EnvironmentThreadShell, "archivedAt" | "environmentId" | "id" | "lineage" | "title"> & {
      readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
      readonly projectId: string;
    },
>(
  threads: readonly T[],
  options: {
    readonly delegatedUnderParent: ReadonlySet<string>;
    readonly spaceOf: (thread: T) => string | null;
    readonly hostStruggling: (thread: T) => boolean;
    /** The sidebar's own filters that are not about the space: hidden projects, the label filter. */
    readonly listed?: ((thread: T) => boolean) | undefined;
    readonly nowMs?: number;
  },
): Record<string, number> {
  const counts: Record<string, number> = {};
  const nowMs = options.nowMs ?? Date.now();
  const visible = filterVisibleThreadListThreads(
    options.listed ? threads.filter(options.listed) : threads,
    { delegatedUnderParent: options.delegatedUnderParent },
  );
  for (const thread of visible) {
    if (isEmptyPulseDraft(thread)) continue;
    if (pulseHold(thread, nowMs) !== null) continue;
    if (options.hostStruggling(thread) || threadPulseStatus(thread) !== "waiting") continue;
    const space = options.spaceOf(thread);
    if (space !== null) counts[space] = (counts[space] ?? 0) + 1;
  }
  return counts;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * Every name a thread title may lead with for a project: its display name and title, the repository's
 * name, "owner/name" and canonical key, and the folder it lives in.
 */
export function projectPrefixNames(
  project: {
    readonly title?: string | null | undefined;
    readonly workspaceRoot?: string | null | undefined;
    readonly repositoryIdentity?:
      | {
          readonly canonicalKey?: string | null | undefined;
          readonly displayName?: string | null | undefined;
          readonly owner?: string | null | undefined;
          readonly name?: string | null | undefined;
        }
      | null
      | undefined;
  } | null,
  displayName: string | null,
): string[] {
  const identity = project?.repositoryIdentity;
  const lastPart = (value: string | null | undefined) =>
    value?.split(/[\\/]+/u).findLast(Boolean) ?? null;
  const names = [
    displayName,
    project?.title,
    identity?.displayName,
    identity?.name,
    identity?.owner && identity.name ? `${identity.owner}/${identity.name}` : null,
    identity?.canonicalKey,
    lastPart(identity?.canonicalKey),
    lastPart(project?.workspaceRoot),
    ...(project?.title && project.workspaceRoot
      ? zemLogoNames({ title: project.title, workspaceRoot: project.workspaceRoot })
      : []),
  ];
  return [...new Set(names.filter((name): name is string => Boolean(name?.trim())))];
}

/**
 * The title without a leading project name, for rows that show the project's logo: "Atlas: x",
 * "#Atlas | x", "Atlas - x", "Atlas / x" and "Atlas x" all become "X", whatever the case. A title
 * that is only the name stays whole.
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
      `^#?\\s*${escapeRegExp(name)}(?:\\s*[:|/\\u00b7\\-\\u2013\\u2014]+\\s*|\\s+)(?=\\S)`,
      "iu",
    ).exec(full);
    if (match) {
      const rest = full.slice(match[0].length);
      if (!/[\p{L}\p{N}]/u.test(rest)) return full;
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

/** The line under a title: why it is waiting (or stuck), or a quiet note on how it ended. */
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

function attentionReason(thread: PulseThread): PulseReason {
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
  thread: PulseThread &
    PulseHoldThread & {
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
    /** A host that is struggling makes its thread stuck. */
    readonly pressureNote?: string | null;
  },
): PulseRow {
  const line = (value: string) =>
    value
      .trim()
      .split("\n")
      .find((part) => part.trim())
      ?.trim() ?? null;
  const { status, group } = pulseState(thread, {
    prs: options.prs,
    stuck: options.stuck ?? null,
    nowMs: options.nowMs,
    hostStruggling: Boolean(options.pressureNote),
    activityAt: options.activityAt,
  });
  const limitWait =
    status === "running" &&
    !options.pressureNote &&
    options.limitResetLabel != null &&
    resolveThreadListStatus(thread) === "limited";
  if (options.pressureNote) {
    return {
      status,
      group,
      reason: { text: options.pressureNote, failing: false, message: false },
    };
  }
  if (status === "stuck") {
    return {
      status,
      group,
      reason: options.stuck
        ? { text: options.stuck.reason, failing: true, message: true }
        : attentionReason(thread),
    };
  }
  if (limitWait) {
    const time = options.limitResetLabel;
    return { status, group, reason: copy(msg`Resumes ${{ time }}`) };
  }
  if (status === "waiting") {
    return { status, group, reason: attentionReason(thread) };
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

/** The quiet lines' rows: by line, then most recent activity first. */
export function orderPulseThreads<T extends PulseActivityThread>(
  threads: readonly T[],
  groupOf: (thread: T) => PulseGroup,
): T[] {
  return threads.toSorted((a, b) => {
    const group = THREAD_PULSE_GROUPS.indexOf(groupOf(a)) - THREAD_PULSE_GROUPS.indexOf(groupOf(b));
    return group || pulseOrderKey(a).localeCompare(pulseOrderKey(b));
  });
}
