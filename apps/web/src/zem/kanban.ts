/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban: places each thread in a column from its live state. Nothing here is stored or
 * moved by hand; the Board stays the only to-do list, and this is a view of the threads.
 * Column layout borrowed from t3kanban (what1f/t3kanban), statuses derived instead of set.
 */
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";

import { boardLinks } from "./threadLinks";

export type ZemKanbanColumnId = "working" | "waiting" | "review" | "done";

export const ZEM_KANBAN_COLUMNS: ReadonlyArray<{
  readonly id: ZemKanbanColumnId;
  readonly title: string;
  /** What the column holds, for its tooltip. */
  readonly hint: string;
  /** Shown when the column is empty: says plainly that nothing is there. */
  readonly empty: string;
}> = [
  { id: "working", title: "Working", hint: "Agents running now", empty: "Nothing running" },
  {
    id: "waiting",
    title: "Waiting on you",
    hint: "Needs a reply, an approval or a look",
    empty: "Nothing waiting on you",
  },
  { id: "review", title: "In review", hint: "Open pull requests", empty: "No open PRs" },
  {
    id: "done",
    title: "Done",
    hint: "Marked done or merged in the last 7 days",
    empty: "Nothing done this week",
  },
];

/** Done only keeps what finished recently, so the column stays a glance and not an archive. */
export const ZEM_KANBAN_DONE_DAYS = 7;
export const ZEM_KANBAN_DONE_LIMIT = 40;

export type ZemKanbanThread = Pick<
  EnvironmentThreadShell,
  | "id"
  | "environmentId"
  | "projectId"
  | "title"
  | "lineage"
  | "archivedAt"
  | "deletedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "runtime"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
  | "pendingBackgroundTasks"
  | "settledOverride"
  | "settledAt"
  | "snoozedUntil"
  | "updatedAt"
  | "createdAt"
  | "latestRun"
  | "pullRequests"
  | "branchPullRequest"
  | "linkedPullRequest"
  | "runningSubagentCount"
> &
  Partial<Pick<EnvironmentThreadShell, "source">>;

export interface ZemKanbanPr {
  readonly number: number;
  readonly url: string;
  /** null when the server has not read the PR yet. */
  readonly state: "open" | "merged" | "closed" | null;
  readonly isDraft: boolean;
  readonly checks: "passing" | "failing" | "pending" | null;
  readonly review: "approved" | "changes-requested" | "review-required" | null;
  readonly closedAt: string | null;
  /** From the server's snapshot; null until it has read the PR. */
  readonly title: string | null;
  readonly additions: number | null;
  readonly deletions: number | null;
  readonly mergeability: "mergeable" | "conflicting" | "unknown" | null;
}

/** One status on a PR card: what to show and how loud. */
export interface ZemPrSignal {
  readonly kind: "checks" | "review" | "conflicts";
  readonly tone: "ok" | "bad" | "wait" | "quiet";
  readonly label: string;
}

/** The few statuses worth a glance on an open PR, worst first. Merged and closed PRs get none. */
export function zemPrSignals(pr: ZemKanbanPr): ZemPrSignal[] {
  if (pr.state !== "open") return [];
  const signals: ZemPrSignal[] = [];
  if (pr.mergeability === "conflicting")
    signals.push({ kind: "conflicts", tone: "bad", label: "Conflicts" });
  if (pr.checks === "failing") signals.push({ kind: "checks", tone: "bad", label: "Checks fail" });
  if (pr.review === "changes-requested")
    signals.push({ kind: "review", tone: "bad", label: "Changes asked" });
  if (pr.checks === "pending")
    signals.push({ kind: "checks", tone: "wait", label: "Checks running" });
  if (pr.checks === "passing") signals.push({ kind: "checks", tone: "ok", label: "Checks pass" });
  if (pr.review === "approved") signals.push({ kind: "review", tone: "ok", label: "Approved" });
  if (pr.review === "review-required")
    signals.push({ kind: "review", tone: "quiet", label: "Needs review" });
  return signals;
}

export interface ZemKanbanCard {
  readonly key: string;
  readonly thread: ZemKanbanThread;
  readonly column: ZemKanbanColumnId;
  /** One short line: why it is in this column. */
  readonly reason: string;
  readonly pr: ZemKanbanPr | null;
  readonly workers: number;
  readonly sortAt: string;
}

/** Reasons that mean an agent is actually running right now (not waiting or reconnecting). */
const RUNNING_REASONS = new Set(["Agent running", "Starting up"]);

/** True while a card's agent is running, so motion only shows for real work. */
export function zemKanbanIsRunning(card: Pick<ZemKanbanCard, "column" | "reason">): boolean {
  return card.column === "working" && RUNNING_REASONS.has(card.reason);
}

export function zemThreadKey(thread: Pick<ZemKanbanThread, "environmentId" | "id">): string {
  return `${thread.environmentId}:${thread.id}`;
}

/** The PR that best describes the thread: an open one first, then the newest. */
export function zemPrimaryPr(thread: ZemKanbanThread): ZemKanbanPr | null {
  const links = (thread.pullRequests ?? []).filter((link) => link.source !== "stack-dismissed");
  const rank = (state: ZemKanbanPr["state"]) =>
    state === "open" ? 0 : state === null ? 1 : state === "merged" ? 2 : 3;
  const prs: ZemKanbanPr[] = links.map((link) => ({
    number: link.number,
    url: link.url,
    state: link.snapshot?.state ?? null,
    isDraft: link.snapshot?.isDraft ?? false,
    checks: link.snapshot?.checksState ?? null,
    review: link.snapshot?.reviewDecision ?? null,
    closedAt: link.snapshot?.mergedAt ?? link.snapshot?.closedAt ?? null,
    title: link.snapshot?.title ?? null,
    additions: link.snapshot?.additions ?? null,
    deletions: link.snapshot?.deletions ?? null,
    mergeability: link.snapshot?.mergeability ?? null,
  }));
  prs.sort((a, b) => rank(a.state) - rank(b.state) || b.number - a.number);
  if (prs[0]) return prs[0];
  const fallback = thread.linkedPullRequest ?? thread.branchPullRequest ?? null;
  if (!fallback) return null;
  return {
    number: fallback.number,
    url: fallback.url,
    state: null,
    isDraft: false,
    checks: null,
    review: null,
    closedAt: null,
    title: null,
    additions: null,
    deletions: null,
    mergeability: null,
  };
}

const WAITING_REASONS: Partial<Record<ReturnType<typeof resolveThreadListStatus>, string>> = {
  approval: "Needs your approval",
  input: "Asked you a question",
  request: "Guest message to review",
  failed: "Run failed",
  limited: "Hit a usage limit",
};

/**
 * Column for one thread, or null when it does not belong on the board (archived, a worker that
 * lives inside its parent, snoozed and quiet, or done long ago).
 */
export function zemKanbanColumn(
  thread: ZemKanbanThread,
  now: Date,
): { column: ZemKanbanColumnId; reason: string; pr: ZemKanbanPr | null; sortAt: string } | null {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return null;
  if (!isListedThreadLineage(thread.lineage)) return null;
  const status = resolveThreadListStatus(thread);
  const pr = zemPrimaryPr(thread);
  const sortAt = latest(thread.updatedAt, thread.latestRun?.completedAt ?? null);

  const waitingReason = WAITING_REASONS[status];
  const settledFailure = (status === "failed" || status === "limited") && isSettled(thread);
  if (waitingReason && !settledFailure) {
    return { column: "waiting", reason: waitingReason, pr, sortAt };
  }
  if (status === "working" || status === "preparing" || status === "waiting") {
    const reason =
      status === "preparing"
        ? "Starting up"
        : thread.blockedOnThreadWait
          ? "Waiting on another thread"
          : "Agent running";
    return { column: "working", reason, pr, sortAt };
  }
  if (status === "connecting" || status === "reconnecting") {
    return { column: "working", reason: "Reconnecting", pr, sortAt };
  }

  // Snoozed and quiet: hidden until it wakes. A snoozed thread that asks for you is caught above.
  if (thread.snoozedUntil && Date.parse(thread.snoozedUntil) > now.getTime()) return null;

  const settled = isSettled(thread);
  const prFinished = pr !== null && (pr.state === "merged" || pr.state === "closed");
  if (settled || prFinished) {
    const doneAt = latest(settled ? thread.settledAt : null, pr?.closedAt ?? null) ?? sortAt;
    const ageMs = now.getTime() - Date.parse(doneAt);
    if (Number.isFinite(ageMs) && ageMs > ZEM_KANBAN_DONE_DAYS * 86_400_000) return null;
    const reason =
      pr?.state === "merged" ? "PR merged" : pr?.state === "closed" ? "PR closed" : "Marked done";
    return { column: "done", reason, pr, sortAt: doneAt };
  }
  if (pr !== null && (pr.state === "open" || pr.state === null)) {
    return { column: "review", reason: prReason(pr), pr, sortAt };
  }
  return { column: "waiting", reason: "Your turn: the agent finished", pr, sortAt };
}

function isSettled(thread: ZemKanbanThread): boolean {
  return thread.settledOverride === "settled";
}

function prReason(pr: ZemKanbanPr): string {
  if (pr.state === null) return "PR linked";
  if (pr.checks === "failing") return "Checks failing";
  if (pr.review === "changes-requested") return "Changes requested";
  if (pr.review === "approved") return "Approved";
  if (pr.checks === "pending") return "Checks running";
  return pr.isDraft ? "Draft PR open" : "PR open";
}

function latest(a: string | null, b: string | null): string {
  if (!a) return b ?? "";
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/** Running workers per parent thread key: subagents it reports plus working child threads. */
export function zemWorkerCounts(threads: readonly ZemKanbanThread[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const thread of threads) {
    const parent = thread.lineage.parentThreadId;
    if (!parent || isListedThreadLineage(thread.lineage)) continue;
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const status = resolveThreadListStatus(thread);
    if (status !== "working" && status !== "preparing" && status !== "waiting") continue;
    const key = `${thread.environmentId}:${parent}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function zemBuildKanban(
  threads: readonly ZemKanbanThread[],
  now: Date,
  include: (thread: ZemKanbanThread) => boolean = () => true,
): Record<ZemKanbanColumnId, ZemKanbanCard[]> {
  const columns: Record<ZemKanbanColumnId, ZemKanbanCard[]> = {
    working: [],
    waiting: [],
    review: [],
    done: [],
  };
  const children = zemWorkerCounts(threads);
  for (const thread of threads) {
    if (!include(thread)) continue;
    const placed = zemKanbanColumn(thread, now);
    if (!placed) continue;
    const key = zemThreadKey(thread);
    columns[placed.column].push({
      key,
      thread,
      column: placed.column,
      reason: placed.reason,
      pr: placed.pr,
      workers: Math.max(thread.runningSubagentCount ?? 0, children.get(key) ?? 0),
      sortAt: placed.sortAt,
    });
  }
  for (const id of Object.keys(columns) as ZemKanbanColumnId[]) {
    columns[id].sort((a, b) => Date.parse(b.sortAt) - Date.parse(a.sortAt));
  }
  columns.done = columns.done.slice(0, ZEM_KANBAN_DONE_LIMIT);
  return columns;
}

/** A Board card link in text, by the same rule as the Overview (`?card=` on the Board's origin). */
export function zemFindBoardLink(text: string | null | undefined, boardUrl: string): string | null {
  if (!text) return null;
  return boardLinks([{ role: "assistant", text: text.slice(0, 8000) }], boardUrl)[0]?.url ?? null;
}

export function zemRelativeTime(iso: string, now: Date): string {
  const ms = now.getTime() - Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.round(hours / 24)}d`;
}
