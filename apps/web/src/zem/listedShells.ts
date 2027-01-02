import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { withCaptainRequests } from "@t3tools/client-runtime/state/captain";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import * as Atom from "effect/reactivity/Atom";

import { captainRequestThreadsAtom, environmentThreadShells } from "../state/threads";

const NO_ASKS: ReadonlyArray<EnvironmentThreadShell> = [];

/** What each listed captain's own threads ask the user, by the captain's thread key. */
const zemCaptainAsksAtom = Atom.make((get) => {
  const asks = new Map<string, ReadonlyArray<EnvironmentThreadShell>>();
  for (const shell of get(environmentThreadShells.quietThreadShellsAtom)) {
    if (!shell.captain) continue;
    const ref = scopeThreadRef(shell.environmentId, shell.id);
    const threads = get(captainRequestThreadsAtom(ref));
    if (threads.length > 0) asks.set(scopedThreadKey(ref), threads);
  }
  return asks;
}).pipe(Atom.withLabel("zem-captain-asks"));

/**
 * The threads the sidebar lists, for Oz Lab's counts and badges. A captain's own threads stay out,
 * as upstream lists them, and a captain carries what they ask so it reads as waiting on you.
 */
const zemListedShellsAtom = Atom.make((get) => {
  const asks = get(zemCaptainAsksAtom);
  return filterVisibleThreadListThreads(get(environmentThreadShells.quietThreadShellsAtom), {
    delegatedUnderParent: get(environmentThreadShells.delegatedUnderParentAtom),
  }).map((shell) => zemWithCaptainAsks(shell, asks));
}).pipe(Atom.withLabel("zem-listed-thread-shells"));

export function zemWithCaptainAsks<
  T extends Pick<
    EnvironmentThreadShell,
    "captain" | "environmentId" | "id" | "pendingSubagentRequest"
  >,
>(shell: T, asks: ReadonlyMap<string, ReadonlyArray<EnvironmentThreadShell>>): T {
  if (!shell.captain) return shell;
  const key = scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id));
  return withCaptainRequests(shell, asks.get(key) ?? NO_ASKS);
}

export const useZemListedShells = () => useAtomValue(zemListedShellsAtom);
export const useZemCaptainAsks = () => useAtomValue(zemCaptainAsksAtom);
