/**
 * Oz Lab: every thread shell, live. Upstream dropped `useThreadShells` from state/entities;
 * the palette still reads the full list.
 */
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";

import { environmentThreadShells } from "../state/threads";

export function useThreadShells(): ReadonlyArray<EnvironmentThreadShell> {
  return useAtomValue(environmentThreadShells.threadShellsAtom);
}
