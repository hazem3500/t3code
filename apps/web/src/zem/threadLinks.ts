/** Oz Lab: Board card links found in a thread, and which threads wait on the person. */
import {
  resolveThreadListStatus,
  type ThreadListStatus,
  type ThreadListStatusInput,
} from "@t3tools/client-runtime/state/thread-status";

export interface BoardMessage {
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
export function boardLinks(messages: ReadonlyArray<BoardMessage>, boardUrl: string): BoardLink[] {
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
