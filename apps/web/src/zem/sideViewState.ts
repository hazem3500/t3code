/** Oz Lab: showing and hiding the side view of a thread (title-bar button, Mod+Shift+B). */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useEffect } from "react";
import { create } from "zustand";

import { isMacPlatform } from "../lib/utils";
import { useZemFlag } from "./store";

interface SideViewUi {
  /** Threads whose side view the person put away this session. */
  readonly hidden: Readonly<Record<string, true>>;
  /** Phone: the sheet is pulled all the way open. */
  readonly expanded: Readonly<Record<string, true>>;
  readonly setHidden: (key: string, hidden: boolean) => void;
  readonly setExpanded: (key: string, expanded: boolean) => void;
}

const without = (record: Readonly<Record<string, true>>, key: string) => {
  const { [key]: _gone, ...rest } = record;
  return rest;
};

export const useSideViewUi = create<SideViewUi>((set) => ({
  hidden: {},
  expanded: {},
  setHidden: (key, hidden) =>
    set((state) => ({
      hidden: hidden ? { ...state.hidden, [key]: true } : without(state.hidden, key),
    })),
  setExpanded: (key, expanded) =>
    set((state) => ({
      expanded: expanded ? { ...state.expanded, [key]: true } : without(state.expanded, key),
    })),
}));

export function zemToggleSideView(ref: ScopedThreadRef): void {
  const key = scopedThreadKey(ref);
  const ui = useSideViewUi.getState();
  ui.setHidden(key, ui.hidden[key] !== true);
}

/** Mod+Shift+B shows or puts away the side view of the thread on screen. */
export function useZemSideViewShortcut(ref: ScopedThreadRef | null): void {
  const enabled = useZemFlag("sideView");
  const environmentId = ref?.environmentId ?? null;
  const threadId = ref?.threadId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the side view shortcut while a thread is on screen
  useEffect(() => {
    if (!enabled || !environmentId || !threadId) return;
    const target = { environmentId, threadId } as ScopedThreadRef;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.shiftKey && !event.altKey && event.code === "KeyB") {
        event.preventDefault();
        zemToggleSideView(target);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, environmentId, threadId]);
}
