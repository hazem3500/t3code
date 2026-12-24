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

export type ThreadPulseStatus = "needs-you" | "running" | "pr-waiting" | "done";
export const THREAD_PULSE_LABEL = {
  "needs-you": "Needs you",
  running: "Running",
  "pr-waiting": "PR waiting",
  done: "Done",
} as const;

/** The groups the list shows, top to bottom. */
export const THREAD_PULSE_GROUPS = ["needs-you", "running", "pr-waiting", "done"] as const;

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
    (thread.runtime !== null &&
      ["preparing", "queued", "starting", "running", "waiting"].includes(thread.runtime.status) &&
      thread.runtime.activeRunId !== null) ||
    thread.remoteWorking ||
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

export function pulseTitle(full: string): { title: string; tag: string | null } {
  const match = /^([^:\n|]{1,28})(?::\s+| \| )(.+)$/s.exec(full.trim());
  if (!match) return { title: full, tag: null };
  const rest = match[2]!.trim();
  return {
    title: rest.charAt(0).toUpperCase() + rest.slice(1),
    tag: match[1]!.replace(/^#\s*/, "").trim() || null,
  };
}

/** A row's name and tag. An unnamed thread goes by the user's words; with none, `title` is null. */
export function pulseLabel(
  thread: Pick<EnvironmentThreadShell, "title"> & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
  project: string | null,
): { title: string | null; tag: string | null } {
  const name = thread.title.trim();
  if (name !== "" && name !== "New thread") {
    const { title, tag } = pulseTitle(thread.title);
    return { title, tag: tag ?? project };
  }
  const latest = thread.source.latestVisibleMessage;
  const words = latest?.role === "user" ? threadTitleTextFromPrompt(latest.text) : "";
  return words ? { title: words, tag: project } : { title: null, tag: null };
}

/** A tag that every row repeats tells them apart from nothing, so the list leaves it out. */
export function pulseTagsDiffer(tags: Iterable<string | null>): boolean {
  const distinct = new Set<string>();
  for (const tag of tags) if (tag !== null) distinct.add(tag.toLowerCase());
  return distinct.size > 1;
}

export type PulseSubtitle =
  | { readonly kind: "running" }
  | { readonly kind: "text"; readonly text: string; readonly failing: boolean };

const PR_CHECKS_LABEL = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
} as const;

export function pulseSubtitle(
  thread: PulseThread & {
    readonly source: Pick<EnvironmentThreadShell["source"], "latestVisibleMessage">;
  },
  prs: ReadonlyArray<PulsePullRequest>,
  requestText?: string | null,
  assistantText?: string | null,
): PulseSubtitle | null {
  const line = (value: string) =>
    value
      .trim()
      .split("\n")
      .find((part) => part.trim())
      ?.trim() ?? null;
  const text = (value: string | null, failing = false): PulseSubtitle | null =>
    value ? { kind: "text", text: value, failing } : null;
  const status = threadPulseStatus(thread, prs);
  if (status === "needs-you" && requestText) return text(line(requestText));
  if (status === "running") return { kind: "running" };
  const newest = prs.toSorted((a, b) => (b.linkedAt ?? "").localeCompare(a.linkedAt ?? ""));
  const pr = newest.find((item) => item.state === "open") ?? newest[0];
  if (pr) {
    const checks = pr.state === "open" && pr.checksState ? pr.checksState : null;
    return text(
      `#${pr.number} ${checks ? PR_CHECKS_LABEL[checks] : pr.state}`,
      checks === "failing",
    );
  }
  const latest = thread.source.latestVisibleMessage;
  const assistantLine = line(latest?.role === "assistant" ? latest.text : (assistantText ?? ""));
  const plain = assistantLine ? markdownPlainText(assistantLine.slice(0, 1_500)).trim() : "";
  return !plain || /^done[.!]?$/i.test(plain) ? null : text(plain);
}

export function orderPulseThreads<T extends PulseActivityThread>(
  threads: readonly T[],
  statusOf: (thread: T) => ThreadPulseStatus = (thread) => threadPulseStatus(thread),
): T[] {
  return threads.toSorted((a, b) => {
    if (a.pinnedAt !== null || b.pinnedAt !== null) {
      if (a.pinnedAt === null) return 1;
      if (b.pinnedAt === null) return -1;
      return (a.pinOrderKey ?? a.pinnedAt).localeCompare(b.pinOrderKey ?? b.pinnedAt);
    }
    const group =
      THREAD_PULSE_GROUPS.indexOf(statusOf(a)) - THREAD_PULSE_GROUPS.indexOf(statusOf(b));
    return group || pulseOrderKey(a).localeCompare(pulseOrderKey(b));
  });
}
