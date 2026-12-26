/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { dropFromNow } from "./now";
import { useZemStore } from "./store";

const NOW_DROP = "zem-now-drop";
const NOW_ADD = "zem-now-add";

/** The row menu's Now choice for an unpinned thread: out of Now when it is in, into it when not. */
export function zemNowMenuItems(inNow: boolean): ContextMenuItem<never>[] {
  const item = {
    id: inNow ? NOW_DROP : NOW_ADD,
    label: inNow ? "Drop from Now" : "Add to Now",
    separatorBefore: true,
  };
  return [item as unknown as ContextMenuItem<never>];
}

/** Handles a Now pick; false for any other menu item. */
export function zemHandleNowMenu(
  clicked: string,
  threadKey: string,
  add: (threadKey: string) => void,
): boolean {
  if (clicked === NOW_DROP) {
    const store = useZemStore.getState();
    store.update({ now: dropFromNow(store.now, threadKey) });
    return true;
  }
  if (clicked !== NOW_ADD) return false;
  add(threadKey);
  return true;
}
