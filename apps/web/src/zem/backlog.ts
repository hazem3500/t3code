/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban backlog: Board cards nobody has started, read from the Oz Lab server
 * (/zem/board/backlog), minus any card a thread on the Kanban already covers.
 */
import type { ZemKanbanThread } from "./kanban";

export interface ZemBacklogCard {
  readonly id: string;
  readonly title: string;
  readonly url: string | null;
  /** owner/name when the card is an issue or PR. */
  readonly repo: string | null;
  readonly number: number | null;
  readonly priority: string | null;
  readonly project: string | null;
  readonly area: string | null;
  /** The Board's "T3 thread" field, when a thread was linked. */
  readonly thread: string | null;
  readonly blockedBy: string | null;
  readonly updatedAt: string | null;
}

/** Cards shown before "Show more": enough to pick the next thing, not the whole list. */
export const ZEM_BACKLOG_CAP = 6;

export async function zemFetchBacklog(base: string): Promise<ZemBacklogCard[]> {
  const response = await fetch(`${base}/zem/board/backlog`, {
    headers: { "X-Zem-Omb": "1" },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await response.json().catch(() => ({}))) as {
    cards?: ZemBacklogCard[];
    error?: string;
  };
  if (!response.ok || !Array.isArray(body.cards)) {
    throw new Error(body.error ?? `The Oz Lab server answered ${response.status}.`);
  }
  return body.cards;
}

const normalize = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Drops cards a thread already covers: the card's issue or PR is linked to a thread, the Board
 * names the thread, or a thread carries the same title.
 */
export function zemBacklogDedupe(
  cards: readonly ZemBacklogCard[],
  threads: readonly Pick<ZemKanbanThread, "id" | "title" | "pullRequests">[],
): ZemBacklogCard[] {
  const urls = new Set<string>();
  const ids = new Set<string>();
  const titles = new Set<string>();
  for (const thread of threads) {
    ids.add(String(thread.id));
    if (thread.title) titles.add(normalize(thread.title));
    for (const link of thread.pullRequests ?? []) urls.add(link.url);
  }
  return cards.filter((card) => {
    if (card.url && urls.has(card.url)) return false;
    if (card.thread && [...ids].some((id) => card.thread?.includes(id))) return false;
    return !titles.has(normalize(card.title));
  });
}

/** Keeps the cards matching the Kanban's text filter. */
export function zemBacklogFilter(
  cards: readonly ZemBacklogCard[],
  needle: string,
): ZemBacklogCard[] {
  const query = needle.trim().toLowerCase();
  if (!query) return [...cards];
  return cards.filter((card) =>
    `${card.title} ${card.project ?? ""} ${card.repo ?? ""}`.toLowerCase().includes(query),
  );
}

/** Whether a Board Area ("Infra", "Work") names a scope ("Infra & bots", id "work"). */
export function zemAreaMatches(
  area: string,
  scope: { readonly id: string; readonly label: string },
) {
  const value = normalize(area);
  const label = normalize(scope.label);
  return value === label || value === normalize(scope.id) || value === label.split(/[\s&]+/)[0];
}

/**
 * Keeps the cards in the Kanban's scope: a card in a T3 project goes where that project goes; one
 * with no project goes by its Board Area when that names the scope, and otherwise only to All.
 */
export function zemBacklogInScope<
  P extends { readonly title: string; readonly workspaceRoot: string },
>(
  cards: readonly ZemBacklogCard[],
  projects: readonly P[],
  scope: {
    readonly all: boolean;
    readonly includesProject: (project: P) => boolean;
    readonly includesArea: (area: string) => boolean;
  },
): ZemBacklogCard[] {
  return cards.filter((card) => {
    const project = zemBacklogProject(card, projects);
    if (project) return scope.includesProject(project);
    return scope.all || (card.area !== null && scope.includesArea(card.area));
  });
}

/** What a new thread starts with: the card's title and its link. */
export function zemBacklogPrompt(card: ZemBacklogCard): string {
  return card.url ? `${card.title}\n\nBoard card: ${card.url}` : card.title;
}

/** The project to start in: one whose folder or title matches the card's repo or Board project. */
export function zemBacklogProject<
  P extends { readonly title: string; readonly workspaceRoot: string },
>(card: ZemBacklogCard, projects: readonly P[]): P | null {
  const names = [card.repo?.split("/").at(-1), card.project]
    .filter((name): name is string => Boolean(name))
    .map(normalize);
  if (names.length === 0) return null;
  return (
    projects.find((project) => {
      const folder = normalize(project.workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? "");
      return names.includes(folder) || names.includes(normalize(project.title));
    }) ?? null
  );
}
