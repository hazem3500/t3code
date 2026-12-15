/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: pure helpers behind the per-thread Overview tab. They read only what T3 already holds
 * for the thread (its shell and projection); nothing here talks to the Board.
 */
import {
  resolveThreadListStatus,
  type ThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";

/** The parts of a turn item the Overview reads; loose so it accepts every item kind. */
export interface OverviewTurnItem {
  readonly type: string;
  readonly requestId?: string | undefined;
  readonly prompt?: string | undefined;
  readonly reason?: string | undefined;
  readonly title?: string | null | undefined;
  readonly questions?:
    | ReadonlyArray<{ readonly question: string; readonly header: string }>
    | undefined;
  readonly steps?: ReadonlyArray<{ readonly text: string; readonly status: string }> | undefined;
  readonly fileName?: string | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
}

export interface OverviewRuntimeRequest {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
}

export interface OverviewDecision {
  readonly id: string;
  readonly kind: "approval" | "question";
  readonly text: string;
}

const firstLine = (text: string): string => text.trim().split("\n", 1)[0]?.trim() ?? "";

/** Open approvals and questions in this thread, oldest first, with the text the agent asked. */
export function pendingDecisions(
  requests: ReadonlyArray<OverviewRuntimeRequest>,
  items: ReadonlyArray<OverviewTurnItem>,
): OverviewDecision[] {
  const byRequest = new Map<string, OverviewTurnItem>();
  for (const item of items) {
    if (
      (item.type === "approval_request" || item.type === "user_input_request") &&
      item.requestId !== undefined
    ) {
      byRequest.set(item.requestId, item);
    }
  }
  const decisions: OverviewDecision[] = [];
  for (const request of requests) {
    if (request.status !== "pending") continue;
    const item = byRequest.get(request.id);
    if (item?.type === "user_input_request" || request.kind === "user_input") {
      const question = item?.questions?.[0];
      decisions.push({
        id: request.id,
        kind: "question",
        text: firstLine(question?.question ?? question?.header ?? "") || "A question for you",
      });
      continue;
    }
    const text = firstLine(item?.prompt ?? item?.title ?? item?.reason ?? "");
    decisions.push({ id: request.id, kind: "approval", text: text || "Approval needed" });
  }
  return decisions;
}

export interface OverviewProgress {
  readonly done: number;
  readonly total: number;
  readonly current: string | null;
}

/** The latest todo list's progress, or null when the agent never made one. */
export function todoProgress(items: ReadonlyArray<OverviewTurnItem>): OverviewProgress | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.type !== "todo_list" || item.steps === undefined) continue;
    const steps = item.steps;
    if (steps.length === 0) return null;
    const done = steps.filter((step) => step.status === "completed").length;
    const current =
      steps.find((step) => step.status === "running") ??
      steps.find((step) => step.status === "pending");
    return { done, total: steps.length, current: current?.text ?? null };
  }
  return null;
}

export interface OverviewChanges {
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
}

/** Files the agent edited in this thread, counted once each, with summed line counts. */
export function changeSummary(items: ReadonlyArray<OverviewTurnItem>): OverviewChanges {
  const files = new Set<string>();
  let additions = 0;
  let deletions = 0;
  for (const item of items) {
    if (item.type !== "file_change" || item.fileName === undefined) continue;
    files.add(item.fileName);
    additions += item.additions ?? 0;
    deletions += item.deletions ?? 0;
  }
  return { files: files.size, additions, deletions };
}

export interface OverviewMessage {
  readonly role: string;
  readonly text: string;
}

export interface BoardLink {
  readonly url: string;
  readonly card: string;
  /** "card" when the thread was started from it (first user message), else a passing mention. */
  readonly kind: "card" | "mention";
}

/** Where Hazem's Board lives; card links in a thread resolve against it when no Board URL is set. */
export const DEFAULT_BOARD_URL = "https://board.zem.cool";

const URL_PATTERN = /https?:\/\/[^\s<>()"'`\]]+/g;

function boardOrigin(boardUrl: string): string | null {
  try {
    return new URL(boardUrl.trim()).origin;
  } catch {
    return null;
  }
}

/**
 * Board card links (`?card=<id>`) on the Board's own origin, found in this thread's messages.
 * The first user message's cards are the thread's own; later ones are mentions. One row per card.
 */
export function boardLinks(
  messages: ReadonlyArray<OverviewMessage>,
  boardUrl: string,
): BoardLink[] {
  const origin = boardOrigin(boardUrl);
  if (origin === null) return [];
  const firstUser = messages.find((message) => message.role === "user");
  const seen = new Map<string, BoardLink>();
  for (const message of messages) {
    for (const match of message.text.matchAll(URL_PATTERN)) {
      const raw = match[0].replace(/[.,;:!?]+$/, "");
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        continue;
      }
      if (url.origin !== origin) continue;
      const card = url.searchParams.get("card")?.trim();
      if (!card) continue;
      const kind = message === firstUser ? "card" : "mention";
      const known = seen.get(card);
      if (known === undefined || (known.kind === "mention" && kind === "card")) {
        seen.set(card, { url: url.toString(), card, kind });
      }
    }
  }
  return [...seen.values()].toSorted((a, b) =>
    a.kind === b.kind ? 0 : a.kind === "card" ? -1 : 1,
  );
}

const WAITING_STATUSES: ReadonlySet<ThreadListStatus> = new Set(["approval", "input", "request"]);

export type WaitingShell = ThreadListStatusInput & {
  readonly pendingUserInputAt?: string | null | undefined;
  readonly environmentId: string;
  readonly id: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
};

/** Whether a thread is waiting on the person: an approval, a question or a guest message. */
export function isWaitingOnYou(shell: WaitingShell): boolean {
  if (shell.archivedAt !== null || shell.deletedAt !== null) return false;
  return WAITING_STATUSES.has(resolveThreadListStatus(shell));
}

/** Threads waiting on the person, except those `skip` names (the one on screen), oldest wait first. */
export function waitingElsewhere<T extends WaitingShell>(
  shells: ReadonlyArray<T>,
  skip: (shell: T) => boolean,
): T[] {
  return shells
    .filter((shell) => !skip(shell) && isWaitingOnYou(shell))
    .toSorted((a, b) => (a.pendingUserInputAt ?? "").localeCompare(b.pendingUserInputAt ?? ""));
}

/** A one-line "what now" for the Status section. */
export function statusLine(status: ThreadListStatus): string {
  switch (status) {
    case "approval":
      return "Waiting for your approval";
    case "input":
      return "Waiting for your answer";
    case "action":
      return "Waiting for you to do something";
    case "request":
      return "A guest message is waiting for you";
    case "preparing":
      return "Getting ready";
    case "working":
      return "Working";
    case "waiting":
      return "Waiting on other work";
    case "failed":
      return "Stopped with an error";
    case "limited":
      return "Stopped at a usage limit";
    case "connecting":
      return "Connecting";
    case "reconnecting":
      return "Reconnecting";
    case "offline":
      return "Offline";
    case "ready":
      return "Idle";
  }
}

/** One linked pull request as the Overview reads it: the last synced snapshot, flattened. */
export interface RelatedPullRequest {
  readonly id: string;
  readonly number: number;
  readonly repository: string;
  readonly title: string | null;
  readonly state: "open" | "closed" | "merged";
  readonly isDraft: boolean;
  readonly checks: "passing" | "failing" | "pending" | null;
  readonly review: "approved" | "changes-requested" | "review-required" | null;
  readonly mergeability: "mergeable" | "conflicting" | "unknown" | null;
  readonly updatedAt: string;
  /** The thread holds a watch on it (checks or until it merges). */
  readonly watched: boolean;
}

export interface RelatedWork {
  readonly total: number;
  readonly open: number;
  readonly merged: number;
  readonly closed: number;
  /** Open ones that need him first (failing, conflicts, changes asked), then open by newest, then merged by newest. */
  readonly top: ReadonlyArray<RelatedPullRequest>;
  readonly groups: ReadonlyArray<{
    readonly state: "open" | "merged" | "closed";
    readonly items: ReadonlyArray<RelatedPullRequest>;
  }>;
  /** More than one repository: rows name theirs, since numbers alone collide across repos. */
  readonly manyRepos: boolean;
  /** Open ones the thread watches until they merge or their checks finish. */
  readonly watching: number;
  /** Open ones he has to act on (failing, conflicts, changes asked), most pressing first. */
  readonly needsYou: ReadonlyArray<RelatedPullRequest>;
}

/** How urgently an open PR needs him: lower first. Approved ones only wait on a merge. */
function openRank(pr: RelatedPullRequest): number {
  if (pr.checks === "failing" || pr.mergeability === "conflicting") return 0;
  if (pr.review === "changes-requested") return 1;
  if (pr.isDraft) return 5;
  if (pr.review === "review-required") return 2;
  if (pr.review === "approved") return 4;
  return 3;
}

const newestFirst = (a: RelatedPullRequest, b: RelatedPullRequest) =>
  b.updatedAt.localeCompare(a.updatedAt);

/** Counts, the few rows that matter now, and the rest grouped by state. One entry per repo and number. */
export function relatedWork(prs: ReadonlyArray<RelatedPullRequest>, show = 3): RelatedWork {
  const unique = new Map<string, RelatedPullRequest>();
  for (const pr of prs) {
    const key = `${pr.repository.toLowerCase()}#${pr.number}`;
    const known = unique.get(key);
    if (known === undefined || known.updatedAt < pr.updatedAt) unique.set(key, pr);
  }
  const all = [...unique.values()];
  const open = all
    .filter((pr) => pr.state === "open")
    .toSorted((a, b) => openRank(a) - openRank(b) || newestFirst(a, b));
  const merged = all.filter((pr) => pr.state === "merged").toSorted(newestFirst);
  const closed = all.filter((pr) => pr.state === "closed").toSorted(newestFirst);
  return {
    total: all.length,
    open: open.length,
    merged: merged.length,
    closed: closed.length,
    top: [...open, ...merged, ...closed].slice(0, show),
    groups: (
      [
        { state: "open", items: open },
        { state: "merged", items: merged },
        { state: "closed", items: closed },
      ] as const
    ).filter((group) => group.items.length > 0),
    manyRepos: new Set(all.map((pr) => pr.repository.toLowerCase())).size > 1,
    watching: open.filter((pr) => pr.watched).length,
    needsYou: open.filter((pr) => openRank(pr) <= 1),
  };
}

/** "182 PRs · 48 open · 121 merged · 13 closed", skipping zero parts. */
export function relatedSummary(work: RelatedWork): string {
  const parts = [`${work.total} PR${work.total === 1 ? "" : "s"}`];
  if (work.open > 0) parts.push(`${work.open} open`);
  if (work.merged > 0) parts.push(`${work.merged} merged`);
  if (work.closed > 0) parts.push(`${work.closed} closed`);
  return parts.join(" · ");
}

export type ChipTone = "good" | "bad" | "wait" | "plain";

/**
 * The one chip a PR row carries, or null when there is nothing to flag. Merged is the normal end
 * state, so it carries none; an open PR shows only its most pressing fact.
 */
export function pullRequestChip(
  pr: Pick<RelatedPullRequest, "state" | "isDraft" | "checks" | "review" | "mergeability">,
): { readonly label: string; readonly tone: ChipTone } | null {
  if (pr.state === "merged") return null;
  if (pr.state === "closed") return { label: "closed", tone: "plain" };
  if (pr.checks === "failing") return { label: "CI failing", tone: "bad" };
  if (pr.mergeability === "conflicting") return { label: "conflicts", tone: "bad" };
  if (pr.review === "changes-requested") return { label: "changes asked", tone: "bad" };
  if (pr.isDraft) return { label: "draft", tone: "plain" };
  if (pr.review === "review-required") return { label: "needs review", tone: "wait" };
  if (pr.review === "approved") {
    return pr.mergeability === "mergeable" && pr.checks !== "pending"
      ? { label: "ready to merge", tone: "good" }
      : { label: "approved", tone: "good" };
  }
  return { label: "open", tone: "plain" };
}

const CHECKS_WORDS = {
  passing: "checks passing",
  failing: "checks failing",
  pending: "checks running",
} as const;

/**
 * The one status line under a PR's title ("Draft · checks running"), toned by its most pressing
 * part. Approved, mergeable and green reads "Ready to merge" and drops the checks.
 */
export function pullRequestStatus(
  pr: Pick<RelatedPullRequest, "state" | "isDraft" | "checks" | "review" | "mergeability">,
): { readonly text: string; readonly tone: ChipTone } {
  if (pr.state === "merged") return { text: "Merged", tone: "plain" };
  if (pr.state === "closed") return { text: "Closed", tone: "plain" };
  const ready =
    !pr.isDraft &&
    pr.review === "approved" &&
    pr.mergeability === "mergeable" &&
    pr.checks !== "pending" &&
    pr.checks !== "failing";
  if (ready) return { text: "Ready to merge", tone: "good" };
  const lead: { readonly text: string; readonly tone: ChipTone } = pr.isDraft
    ? { text: "Draft", tone: "plain" }
    : pr.review === "changes-requested"
      ? { text: "Changes asked", tone: "bad" }
      : pr.review === "review-required"
        ? { text: "Needs review", tone: "wait" }
        : pr.review === "approved"
          ? { text: "Approved", tone: "good" }
          : { text: "Open", tone: "plain" };
  const parts = [lead.text];
  if (pr.mergeability === "conflicting") parts.push("conflicts");
  if (pr.checks !== null) parts.push(CHECKS_WORDS[pr.checks]);
  const tone = pr.mergeability === "conflicting" || pr.checks === "failing" ? "bad" : lead.tone;
  return { text: parts.join(" · "), tone };
}

/** "toggl_focus_fe" from "toggl/toggl_focus_fe". */
export const shortRepo = (repository: string): string => repository.split("/").at(-1) ?? repository;

/** The repo's short name and the PR number, or just the number when the thread has one repo. */
export const pullRequestName = (
  pr: Pick<RelatedPullRequest, "repository" | "number">,
  showRepo: boolean,
): string => `${showRepo ? `${shortRepo(pr.repository)} ` : ""}#${pr.number}`;

/**
 * A PR title without the words it shares with the thread title ("Invoices: step 2" under
 * "Invoices: CSV export" reads "Step 2"), so each row shows what sets it apart. Only strips at a
 * colon or dash, or two or more shared words, and never empties the title.
 */
export function uniqueTitle(title: string, threadTitle: string | null): string {
  if (!threadTitle || title.toLowerCase() === threadTitle.toLowerCase()) return title;
  const words = title.split(/\s+/);
  const thread = threadTitle.toLowerCase().split(/\s+/);
  let shared = 0;
  while (shared < words.length - 1 && words[shared]?.toLowerCase() === thread[shared]) shared += 1;
  if (shared === 0) return title;
  const last = words[shared - 1] ?? "";
  if (shared < 2 && !/[:\-–—|]$/.test(last)) return title;
  const rest = words
    .slice(shared)
    .join(" ")
    .replace(/^[\s:\-–—|·]+/, "");
  if (rest.length < 3) return title;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export interface StatusHeadline {
  readonly chip: string;
  readonly tone: ChipTone | "live";
  readonly sentence: string;
}

/**
 * The primary block: one chip and one sentence on what is happening. It only claims what the
 * thread shows: a watch it holds, a question it asked, the step it is on, or that it is idle.
 */
export function statusHeadline(input: {
  readonly status: ThreadListStatus;
  readonly decisions: ReadonlyArray<OverviewDecision>;
  readonly progress: OverviewProgress | null;
  readonly goal?: string | null;
  readonly latestAgentLine: string | null;
  readonly error: string | null;
  readonly work: Pick<RelatedWork, "open" | "watching" | "needsYou" | "manyRepos">;
  readonly blockedOnThread: boolean;
}): StatusHeadline {
  const { status, decisions } = input;
  const first = decisions[0];
  if (status === "approval" || status === "input" || first !== undefined) {
    const more = decisions.length > 1 ? ` (+${decisions.length - 1} more)` : "";
    return {
      chip: "Needs you",
      tone: "wait",
      sentence:
        first === undefined
          ? statusLine(status)
          : `${first.kind === "approval" ? "Approve" : "Answer"} in chat: ${first.text}${more}`,
    };
  }
  if (status === "request")
    return { chip: "Needs you", tone: "wait", sentence: statusLine(status) };
  if (status === "failed" || status === "limited") {
    return {
      chip: status === "limited" ? "Limit hit" : "Stopped",
      tone: "bad",
      sentence: input.error?.trim().split("\n", 1)[0] || statusLine(status),
    };
  }
  if (status === "working" || status === "preparing") {
    return {
      chip: "Working",
      tone: "live",
      sentence:
        input.progress?.current ?? input.goal ?? input.latestAgentLine ?? statusLine(status),
    };
  }
  const { work } = input;
  const pressing = work.needsYou[0];
  if (pressing !== undefined) {
    const more = work.needsYou.length > 1 ? ` (+${work.needsYou.length - 1} more)` : "";
    const what = pullRequestChip(pressing)?.label ?? "Action";
    return {
      chip: "Needs you",
      tone: "wait",
      sentence: `${what.charAt(0).toUpperCase()}${what.slice(1)} on ${pullRequestName(pressing, work.manyRepos)}${more}`,
    };
  }
  if (status === "waiting" && input.blockedOnThread) {
    return { chip: "Waiting", tone: "plain", sentence: "Waiting on another thread to finish." };
  }
  if (work.watching > 0) {
    const of = work.watching === work.open ? "" : ` of ${work.open}`;
    return {
      chip: "Watching",
      tone: "plain",
      sentence: `Watching ${work.watching}${of} open PR${work.open === 1 ? "" : "s"} until they merge or their checks finish.`,
    };
  }
  if (status === "waiting" || status === "ready") {
    return { chip: "Idle", tone: "plain", sentence: input.latestAgentLine ?? "Nothing running." };
  }
  return {
    chip: statusLine(status),
    tone: "plain",
    sentence: input.latestAgentLine ?? statusLine(status),
  };
}

/** A merged PR's glyph: the violet the sidebar uses for merged threads (Sidebar.logic.ts). */
export const MERGED_PR_CLASS = "text-violet-600 dark:text-violet-300/90";
