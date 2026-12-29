import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useEffect } from "react";
import { create } from "zustand";

import { openDesignTargetPlainly, registerDesignMode } from "../designMode";
import { useZemFlag } from "../store";

interface ZemDesignState {
  /** The one preview tab in design mode, by runtime tab id. Never persisted. */
  readonly tabId: string | null;
  /** A thread whose preview should enter design mode as soon as it shows a page. */
  readonly pendingThreadKey: string | null;
}

export const useZemDesignStore = create<ZemDesignState>()(() => ({
  tabId: null,
  pendingThreadKey: null,
}));

export function zemToggleDesign(tabId: string, open?: boolean): void {
  const current = useZemDesignStore.getState().tabId;
  const next = open ?? current !== tabId;
  useZemDesignStore.setState({
    tabId: next ? tabId : current === tabId ? null : current,
    pendingThreadKey: null,
  });
}

export function zemExitDesign(): void {
  useZemDesignStore.setState({ tabId: null, pendingThreadKey: null });
}

/** Answers the side view's "open in Design mode" for live pages while the flag is on. */
export function useZemDesignDoor(): void {
  const enabled = useZemFlag("designMode");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers Design mode with the side view's door while the flag is on
  useEffect(() => {
    if (!enabled) return;
    return registerDesignMode((target) => {
      if (target.kind === "preview") {
        useZemDesignStore.setState({ pendingThreadKey: scopedThreadKey(target.threadRef) });
      }
      openDesignTargetPlainly(target);
    });
  }, [enabled]);
}
