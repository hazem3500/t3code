import { create } from "zustand";

/** The one preview tab in design mode, by runtime tab id. Never persisted: a reload leaves it. */
export const useZemDesignStore = create<{ tabId: string | null }>()(() => ({ tabId: null }));

export function zemToggleDesign(tabId: string, open?: boolean): void {
  const current = useZemDesignStore.getState().tabId;
  const next = open ?? current !== tabId;
  useZemDesignStore.setState({ tabId: next ? tabId : current === tabId ? null : current });
}

export function zemExitDesign(): void {
  useZemDesignStore.setState({ tabId: null });
}
