/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/** Oz Lab: the per-thread Overview tab ("+" menu, Mod+Shift+B, the Overview chip). */
import type { ScopedThreadRef } from "@t3tools/contracts";
import { LayoutDashboardIcon } from "lucide-react";
import { useEffect } from "react";

import { isMacPlatform } from "../lib/utils";
import { selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { useZemFlag } from "./store";

/** Labels for the right panel's "+" menu and tab; Oz Lab copy stays English-only. */
export const ZEM_BOARD_LABEL = "Overview";
export const ZEM_BOARD_DESCRIPTION =
  "This thread at a glance: status, decisions, PRs, workers and changes.";

export const ZemBoardIcon = LayoutDashboardIcon;

/** Opens the Overview tab, or closes it when it is already the active tab. */
export function zemToggleBoardTab(ref: ScopedThreadRef): void {
  const store = useRightPanelStore.getState();
  if (selectActiveRightPanel(store.byThreadKey, ref) === "zem-board") {
    store.closeSurface(ref, "zem-board");
  } else {
    store.open(ref, "zem-board");
  }
}

/** The "+" menu action; undefined while the Overview flag is off. */
export function useZemBoardOpener(ref: ScopedThreadRef | null): (() => void) | undefined {
  const enabled = useZemFlag("boardPanel");
  if (!enabled || !ref) return undefined;
  return () => useRightPanelStore.getState().open(ref, "zem-board");
}

/** Mod+Shift+B toggles the Overview tab of the thread on screen. */
export function useZemBoardShortcut(ref: ScopedThreadRef | null): void {
  const enabled = useZemFlag("boardPanel");
  const environmentId = ref?.environmentId ?? null;
  const threadId = ref?.threadId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the Overview shortcut while a thread is on screen
  useEffect(() => {
    if (!enabled || !environmentId || !threadId) return;
    const target = { environmentId, threadId } as ScopedThreadRef;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.shiftKey && !event.altKey && event.code === "KeyB") {
        event.preventDefault();
        zemToggleBoardTab(target);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, environmentId, threadId]);
}
