/**
 * Oz Lab: pure helpers behind the per-thread Overview tab. They read only what T3 already holds
 * for the thread (its shell and projection); nothing here talks to the Board.
 */
import {
  resolveThreadListStatus,
  type ThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/threadStatus";

/** The parts of a turn item the Overview reads; structural so tests can pass plain objects. */
export type OverviewTurnItem =
  | {
      readonly type: "approval_request";
      readonly requestId: string;
      readonly prompt?: string | undefined;
      readonly reason?: string | undefined;
      readonly title: string | null;
    }
  | {
      readonly type: "user_input_request";
      readonly requestId: string;
      readonly questions: ReadonlyArray<{ readonly question: string; readonly header: string }>;
    }
  | {
      readonly type: "todo_list";
      readonly steps: ReadonlyArray<{ readonly text: string; readonly status: string }>;
    }
  | {
      readonly type: "file_change";
      readonly fileName: string;
      readonly additions?: number | undefined;
      readonly deletions?: number | undefined;
    }
  | { readonly type: string };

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
      "requestId" in item
    ) {
      byRequest.set(item.requestId, item);
    }
  }
  const decisions: OverviewDecision[] = [];
  for (const request of requests) {
    if (request.status !== "pending") continue;
    const item = byRequest.get(request.id);
    if (item?.type === "user_input_request" && "questions" in item) {
      const question = item.questions[0];
      decisions.push({
        id: request.id,
        kind: "question",
        text: firstLine(question?.question ?? question?.header ?? "") || "A question for you",
      });
      continue;
    }
    if (request.kind === "user_input") {
      decisions.push({ id: request.id, kind: "question", text: "A question for you" });
      continue;
    }
    const approval = item?.type === "approval_request" && "requestId" in item ? item : null;
    const text =
      approval === null
        ? ""
        : firstLine(
            ("prompt" in approval ? approval.prompt : undefined) ??
              ("title" in approval ? approval.title : null) ??
              ("reason" in approval ? approval.reason : undefined) ??
              "",
          );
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
    if (item?.type !== "todo_list" || !("steps" in item)) continue;
    if (item.steps.length === 0) return null;
    const done = item.steps.filter((step) => step.status === "completed").length;
    const current =
      item.steps.find((step) => step.status === "running") ??
      item.steps.find((step) => step.status === "pending");
    return { done, total: item.steps.length, current: current?.text ?? null };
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
    if (item.type !== "file_change" || !("fileName" in item)) continue;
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
