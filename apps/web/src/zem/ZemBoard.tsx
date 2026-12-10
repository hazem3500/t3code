/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/** Oz Lab: the Board as a right-panel tab ("+" menu, Mod+Shift+B, the Board chip). */
import type { ScopedThreadRef } from "@t3tools/contracts";
import { ExternalLinkIcon, KanbanSquareIcon, RotateCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { isMacPlatform } from "../lib/utils";
import { selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { useZemFlag, useZemStore } from "./store";
import { openUrl } from "./ZemThreadChrome";

/** Labels for the right panel's "+" menu and tab; Oz Lab copy stays English-only. */
export const ZEM_BOARD_LABEL = "Board";
export const ZEM_BOARD_DESCRIPTION = "Your Board page from Settings → Labs → Oz Lab.";

export const ZemBoardIcon = KanbanSquareIcon;

/** Opens the Board tab, or closes it when it is already the active tab. */
export function zemToggleBoardTab(ref: ScopedThreadRef): void {
  const store = useRightPanelStore.getState();
  if (selectActiveRightPanel(store.byThreadKey, ref) === "zem-board") {
    store.closeSurface(ref, "zem-board");
  } else {
    store.open(ref, "zem-board");
  }
}

/** The "+" menu action; undefined while the Board panel flag is off. */
export function useZemBoardOpener(ref: ScopedThreadRef | null): (() => void) | undefined {
  const enabled = useZemFlag("boardPanel");
  if (!enabled || !ref) return undefined;
  return () => useRightPanelStore.getState().open(ref, "zem-board");
}

/** Mod+Shift+B toggles the Board tab of the thread on screen. */
export function useZemBoardShortcut(ref: ScopedThreadRef | null): void {
  const enabled = useZemFlag("boardPanel");
  const environmentId = ref?.environmentId ?? null;
  const threadId = ref?.threadId ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the Board shortcut while a thread is on screen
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

export function ZemBoardPanel() {
  const boardUrl = useZemStore((state) => state.boardUrl).trim();
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <div data-zem="board-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2 text-xs">
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{boardUrl}</span>
        <button
          type="button"
          aria-label="Reload the Board"
          className="rounded p-1 hover:bg-accent disabled:opacity-50"
          disabled={boardUrl === ""}
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <RotateCwIcon className="size-3.5" />
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-accent disabled:opacity-50"
          disabled={boardUrl === ""}
          onClick={() => openUrl(boardUrl)}
        >
          <ExternalLinkIcon className="size-3" /> Own window
        </button>
      </div>
      {boardUrl === "" ? (
        <p className="p-4 text-sm text-muted-foreground">
          Set your board's address in Settings → Labs → Oz Lab → Board URL.
        </p>
      ) : (
        <>
          {/* oxlint-disable-next-line react/iframe-missing-sandbox -- cross-origin Board needs its own scripts and cookies to sign in */}
          <iframe
            key={reloadKey}
            title="Board"
            src={boardUrl}
            className="min-h-0 w-full flex-1 bg-background"
            referrerPolicy="strict-origin-when-cross-origin"
          />
          <p className="shrink-0 border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
            Blank or a sign-in error? Some sign-ins refuse to load inside the app; use Own window.
          </p>
        </>
      )}
    </div>
  );
}
