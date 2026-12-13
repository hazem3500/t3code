import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();

export function setFleetCanvasOpen(next?: boolean) {
  open = next ?? !open;
  if (open) document.documentElement.dataset.zemFleetOpen = "";
  else delete document.documentElement.dataset.zemFleetOpen;
  for (const listener of listeners) listener();
}

export function useFleetCanvasOpen() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
    () => false,
  );
}

export function useNow(intervalMs: number) {
  const subscribe = (onChange: () => void) => {
    const timer = setInterval(onChange, intervalMs);
    return () => clearInterval(timer);
  };
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / intervalMs) * intervalMs);
}
