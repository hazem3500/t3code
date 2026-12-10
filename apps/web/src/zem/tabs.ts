/**
 * Oz Lab thread tabs, on the VS Code model. A tab is a top-level thread (`environmentId:threadId`);
 * a nested worker opens inside its top-level thread's tab. A plain open shows the thread in the
 * one preview tab, which the next plain open replaces; sending, a double-click, Cmd/Ctrl+click or
 * staying a while pins it. Tabs live per window: sessionStorage survives reloads but not windows.
 */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export interface ZemTabsState {
  /** Pinned tabs, in strip order. */
  readonly tabs: readonly string[];
  /** The one italic preview tab, never also pinned. */
  readonly preview: string | null;
  /** The thread each tab last showed, when that is a nested worker inside it. */
  readonly at: Readonly<Record<string, string>>;
}

export const ZEM_TABS_EMPTY: ZemTabsState = { tabs: [], preview: null, at: {} };

/** How long a preview tab stays open before it pins itself. */
export const ZEM_PREVIEW_PIN_MS = 10_000;

function keepAt(at: Readonly<Record<string, string>>, keys: readonly string[]) {
  const next: Record<string, string> = {};
  for (const key of keys) {
    const value = at[key];
    if (value !== undefined && value !== key) next[key] = value;
  }
  return next;
}

function withAt(state: ZemTabsState, root: string, thread: string): ZemTabsState["at"] {
  const live = [...state.tabs, ...(state.preview === null ? [] : [state.preview]), root];
  return keepAt({ ...state.at, [root]: thread }, live);
}

/** A plain open of `thread`, whose top-level thread is `root`. */
export function zemTabsVisit(state: ZemTabsState, root: string, thread: string): ZemTabsState {
  if (state.tabs.includes(root)) {
    return { ...state, at: withAt(state, root, thread) };
  }
  const next = { ...state, preview: root };
  return { ...next, at: withAt(next, root, thread) };
}

/** Pins `root` where it stands: the preview becomes a normal tab, anything else is appended. */
export function zemTabsPin(state: ZemTabsState, root: string): ZemTabsState {
  if (state.tabs.includes(root)) return state;
  const tabs = [...state.tabs, root];
  const preview = state.preview === root ? null : state.preview;
  return { tabs, preview, at: keepAt(state.at, [...tabs, ...(preview ? [preview] : [])]) };
}

/** Cmd/Ctrl+click: open straight into a pinned tab, leaving the preview alone. */
export function zemTabsOpenPinned(state: ZemTabsState, root: string, thread: string): ZemTabsState {
  const pinned = zemTabsPin(state, root);
  return { ...pinned, at: withAt(pinned, root, thread) };
}

/** Strip order: pinned tabs, then the preview at the end. */
export function zemTabsOrder(state: ZemTabsState): string[] {
  return state.preview === null ? [...state.tabs] : [...state.tabs, state.preview];
}

/** Closes `root`; `next` is the neighbour to show when the closed tab was the active one. */
export function zemTabsClose(
  state: ZemTabsState,
  root: string,
): { state: ZemTabsState; next: string | null } {
  const order = zemTabsOrder(state);
  const index = order.indexOf(root);
  if (index < 0) return { state, next: null };
  const tabs = state.tabs.filter((key) => key !== root);
  const preview = state.preview === root ? null : state.preview;
  const remaining = order.filter((key) => key !== root);
  const neighbour = remaining[Math.min(index, remaining.length - 1)] ?? null;
  return {
    state: { tabs, preview, at: keepAt(state.at, remaining) },
    next: neighbour === null ? null : (state.at[neighbour] ?? neighbour),
  };
}

/** Drag to reorder pinned tabs: `from` lands where `to` was. */
export function zemTabsMove(state: ZemTabsState, from: string, to: string): ZemTabsState {
  if (from === to || !state.tabs.includes(from) || !state.tabs.includes(to)) return state;
  const tabs = state.tabs.filter((key) => key !== from);
  tabs.splice(state.tabs.indexOf(to), 0, from);
  return { ...state, tabs };
}

/** `[top-level, …, thread]` through subagent parents in the same environment. */
export function zemThreadPath(
  key: string,
  byKey: ReadonlyMap<string, Pick<EnvironmentThreadShell, "environmentId" | "lineage">>,
): string[] {
  const path = [key];
  const seen = new Set(path);
  let shell = byKey.get(key);
  while (
    shell &&
    shell.lineage.relationshipToParent === "subagent" &&
    shell.lineage.parentThreadId
  ) {
    const parent = scopedThreadKey(
      scopeThreadRef(shell.environmentId, shell.lineage.parentThreadId),
    );
    if (seen.has(parent)) break;
    seen.add(parent);
    path.unshift(parent);
    shell = byKey.get(parent);
  }
  return path;
}

interface ZemTabsStore extends ZemTabsState {
  /** A thread Cmd/Ctrl+clicked in the sidebar; it opens pinned once its route is shown. */
  readonly pinNext: string | null;
  apply: (change: (state: ZemTabsState) => ZemTabsState) => void;
}

function pick(state: ZemTabsState): ZemTabsState {
  return { tabs: state.tabs, preview: state.preview, at: state.at };
}

export const useZemTabs = create<ZemTabsStore>()(
  persist(
    (set) => ({
      ...ZEM_TABS_EMPTY,
      pinNext: null,
      apply: (change) => set((state) => change(pick(state))),
    }),
    {
      name: "zem-tabs:v1",
      version: 1,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => pick(state),
    },
  ),
);
