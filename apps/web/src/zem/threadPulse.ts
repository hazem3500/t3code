import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";
import {
  activeOrderKeyAt,
  resolveThreadActivityTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { PullRequestSummary, ThreadPullRequestLink } from "@t3tools/contracts";
import { markdownPlainText } from "../components/chat/timelineMinimapItems";

export type ThreadPulseStatus = "needs-you" | "running" | "pr-waiting" | "done";
export const THREAD_PULSE_LABEL = {
  "needs-you": "Needs you",
  running: "Running",
  "pr-waiting": "PR waiting",
  done: "Done",
} as const;

export type PulsePullRequest = Pick<ThreadPullRequestLink, "number" | "repository"> & {
  readonly state: "open" | "closed" | "merged";
  readonly checksState?: PullRequestSummary["checksState"];
  readonly stateKnown?: boolean;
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

export function threadPulseStatus(
  thread: PulseThread,
  prs: ReadonlyArray<PulsePullRequest> = pulsePullRequests(thread),
): ThreadPulseStatus {
  const status = resolveThreadListStatus(thread);
  if (["approval", "input", "request", "failed", "limited", "offline"].includes(status))
    return "needs-you";
  if (
    ["working", "waiting", "preparing", "connecting", "reconnecting"].includes(status) ||
    thread.runtime?.status === "waiting" ||
    thread.blockedOnThreadWait ||
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks ?? []) ||
    (thread.runningSubagentCount ?? 0) > 0
  )
    return "running";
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

export function pulseTitle(
  full: string,
  repository?: string,
): { title: string; tag: string | null } {
  const match = /^([^:\n|]{1,28})(?::\s+| \| )(.+)$/s.exec(full.trim());
  if (!match) return { title: full, tag: repository?.split("/").at(-1) ?? null };
  const rest = match[2]!.trim();
  return { title: rest.charAt(0).toUpperCase() + rest.slice(1), tag: match[1]!.trim() };
}

export function pulseSubtitle(
  thread: PulseThread & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
  prs: ReadonlyArray<PulsePullRequest>,
  requestText?: string | null,
  assistantText?: string | null,
): string | null {
  const line = (value: string) =>
    value
      .trim()
      .split("\n")
      .find((part) => part.trim())
      ?.trim() ?? null;
  if (threadPulseStatus(thread, prs) === "needs-you" && requestText) return line(requestText);
  const pr = prs.find((item) => item.state === "open") ?? prs[0];
  if (pr) {
    const check =
      pr.state !== "open"
        ? pr.state
        : pr.checksState === "passing"
          ? "✓"
          : pr.checksState === "failing"
            ? "✕ checks failed"
            : pr.checksState === "pending"
              ? "running"
              : "open";
    return `#${pr.number} ${check}${prs.length > 1 ? ` · ${prs.length - 1} more PRs` : ""}`;
  }
  const latest = thread.source.latestVisibleMessage;
  const assistantLine = line(latest?.role === "assistant" ? latest.text : (assistantText ?? ""));
  const plain = assistantLine ? markdownPlainText(assistantLine.slice(0, 1_500)).trim() : "";
  return !plain || /^done[.!]?$/i.test(plain) ? null : plain;
}

export function orderPulseThreads<T extends PulseActivityThread>(
  threads: readonly T[],
  needsAttention: (thread: T) => boolean = (thread) => threadPulseStatus(thread) === "needs-you",
): T[] {
  return threads.toSorted((a, b) => {
    if (a.pinnedAt !== null || b.pinnedAt !== null) {
      if (a.pinnedAt === null) return 1;
      if (b.pinnedAt === null) return -1;
      return (a.pinOrderKey ?? a.pinnedAt).localeCompare(b.pinOrderKey ?? b.pinnedAt);
    }
    const attention = Number(needsAttention(b)) - Number(needsAttention(a));
    return attention || pulseOrderKey(a).localeCompare(pulseOrderKey(b));
  });
}
