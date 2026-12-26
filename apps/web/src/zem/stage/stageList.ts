/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Stage: what the sidebar lists. Now holds pinned threads and the ones most recently
 * written in; everything else waits, folded, under its project. Each row carries one word.
 */
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { partitionThreadList } from "@t3tools/client-runtime/state/thread-list";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

export const STAGE_NOW_SIZE = 7;

export type StageWordTone = "you" | "quiet" | "fresh";

export interface StageWord {
  readonly text: string;
  readonly tone: StageWordTone;
}

export interface StageProjectGroup<T> {
  readonly projectKey: string;
  readonly threads: readonly T[];
}

export interface StageList<T> {
  readonly now: readonly T[];
  readonly projects: readonly StageProjectGroup<T>[];
}

export const stageProjectKey = (thread: { environmentId: string; projectId: string }) =>
  `${thread.environmentId}:${thread.projectId}`;

export function buildStageList<T extends EnvironmentThreadShell>(
  threads: readonly T[],
  nowIso: string,
): StageList<T> {
  const parts = partitionThreadList({ threads, now: nowIso, sortActiveBySend: true });
  const now = [...parts.pinnedThreads, ...parts.activeThreads].slice(
    0,
    Math.max(STAGE_NOW_SIZE, parts.pinnedThreads.length),
  );
  const inNow = new Set(now);
  const rest = [...parts.activeThreads, ...parts.snoozedThreads, ...parts.settledThreads].filter(
    (thread) => !inNow.has(thread),
  );
  const groups = new Map<string, T[]>();
  for (const thread of rest) {
    const key = stageProjectKey(thread);
    const list = groups.get(key);
    if (list) list.push(thread);
    else groups.set(key, [thread]);
  }
  return {
    now,
    projects: [...groups].map(([projectKey, list]) => ({ projectKey, threads: list })),
  };
}

const MINUTE = 60_000;

/** A compact age: "now", "5m", "3h", "2d", "4w". */
export function stageAge(iso: string | null, nowMs: number): string {
  const at = iso === null ? Number.NaN : Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const minutes = Math.max(0, Math.floor((nowMs - at) / MINUTE));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** The one word at the end of a row. Only waiting on the user earns the accent. */
export function stageWord(thread: EnvironmentThreadShell, nowMs: number): StageWord {
  const status = resolveThreadListRowStatus(thread);
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return { text: "needs you", tone: "you" };
    case "working":
    case "preparing":
      return { text: "working", tone: "quiet" };
    case "failed":
      return { text: "failed", tone: "fresh" };
    case "limited":
      return { text: "at limit", tone: "fresh" };
    case "connecting":
    case "reconnecting":
    case "offline":
      return { text: "offline", tone: "quiet" };
    default:
      if (hasUnseenCompletion(thread)) return { text: "done", tone: "fresh" };
      return { text: stageAge(resolveThreadActivityTimestamp(thread), nowMs), tone: "quiet" };
  }
}
