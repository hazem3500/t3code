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
import type { ZemSpace } from "./spaceTypes";
import { ZEM_ALL_SPACE } from "./spaces";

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

/** One space's tabs: the tab state plus the last tab shown there, which a switch returns to. */
export interface ZemTabsBucket extends ZemTabsState {
  readonly last: string | null;
}

export const ZEM_BUCKET_EMPTY: ZemTabsBucket = { ...ZEM_TABS_EMPTY, last: null };

function sanitize(bucket: ZemTabsBucket): ZemTabsBucket {
  const last =
    bucket.last !== null && zemTabsOrder(bucket).includes(bucket.last) ? bucket.last : null;
  return last === bucket.last ? bucket : { ...bucket, last };
}

/** Runs one tab change on `space`'s bucket, creating the bucket if it is new. */
export function zemBucketsWith(
  buckets: Readonly<Record<string, ZemTabsBucket>>,
  space: string,
  change: (state: ZemTabsState) => ZemTabsState,
  last?: string | null,
): Record<string, ZemTabsBucket> {
  const current = buckets[space] ?? ZEM_BUCKET_EMPTY;
  const next = change({ tabs: current.tabs, preview: current.preview, at: current.at });
  return {
    ...buckets,
    [space]: sanitize({ ...next, last: last === undefined ? current.last : last }),
  };
}

/** The space whose bucket holds `key` as a tab or preview. */
export function zemBucketsSpaceOf(
  buckets: Readonly<Record<string, ZemTabsBucket>>,
  key: string,
): string | null {
  for (const [space, bucket] of Object.entries(buckets)) {
    if (zemTabsOrder(bucket).includes(key)) return space;
  }
  return null;
}

/** Every space id in order, then any bucket that no longer matches a space. */
export function zemSpaceIds(
  spaces: readonly Pick<ZemSpace, "id">[],
  buckets: Readonly<Record<string, ZemTabsBucket>>,
): string[] {
  const ids = spaces.map((space) => space.id);
  for (const key of Object.keys(buckets)) if (!ids.includes(key)) ids.push(key);
  return ids;
}

/** The strip's tabs for `scope`: one space's, or every space's in order for All. */
export function zemTabsVisible(
  buckets: Readonly<Record<string, ZemTabsBucket>>,
  spaceIds: readonly string[],
  scope: string,
): { order: string[]; previews: ReadonlySet<string>; at: Readonly<Record<string, string>> } {
  const order: string[] = [];
  const previews = new Set<string>();
  const at: Record<string, string> = {};
  for (const id of scope === ZEM_ALL_SPACE ? spaceIds : [scope]) {
    const bucket = buckets[id];
    if (!bucket) continue;
    order.push(...zemTabsOrder(bucket));
    if (bucket.preview !== null) previews.add(bucket.preview);
    Object.assign(at, bucket.at);
  }
  return { order, previews, at };
}

/**
 * A settled tab closes unless it is the one on screen; the preview follows the same rule.
 * Returns the same bucket when nothing closes, so callers can skip the write.
 */
export function zemBucketSettled(
  bucket: ZemTabsBucket,
  shown: string | null,
  isSettled: (key: string) => boolean,
): ZemTabsBucket {
  const keep = (key: string) => key === shown || !isSettled(key);
  const tabs = bucket.tabs.filter(keep);
  const preview = bucket.preview !== null && !keep(bucket.preview) ? null : bucket.preview;
  if (tabs.length === bucket.tabs.length && preview === bucket.preview) return bucket;
  const live = [...tabs, ...(preview === null ? [] : [preview])];
  const at: Record<string, string> = {};
  for (const key of live) if (bucket.at[key] !== undefined) at[key] = bucket.at[key]!;
  return sanitize({ tabs, preview, at, last: bucket.last });
}

/** Applies the settled rule to every space; the same object back when nothing changes. */
export function zemBucketsSettled(
  buckets: Readonly<Record<string, ZemTabsBucket>>,
  shown: string | null,
  isSettled: (key: string) => boolean,
): Record<string, ZemTabsBucket> {
  let changed = false;
  const next: Record<string, ZemTabsBucket> = {};
  for (const [space, bucket] of Object.entries(buckets)) {
    const settled = zemBucketSettled(bucket, shown, isSettled);
    if (settled !== bucket) changed = true;
    next[space] = settled;
  }
  return changed ? next : (buckets as Record<string, ZemTabsBucket>);
}

/**
 * Sorts tabs saved before spaces into their spaces. `spaceOf` says where each thread's tab belongs;
 * each space's first tab becomes its last-shown tab. Tabs already in a bucket keep their place first.
 */
export function zemTabsAdopt(
  legacy: ZemTabsState,
  spaceOf: (key: string) => string,
  existing: Readonly<Record<string, ZemTabsBucket>>,
): Record<string, ZemTabsBucket> {
  const next: Record<string, ZemTabsBucket> = { ...existing };
  const bucketFor = (space: string) => next[space] ?? ZEM_BUCKET_EMPTY;
  for (const key of [...legacy.tabs, ...(legacy.preview === null ? [] : [legacy.preview])]) {
    const space = spaceOf(key);
    const bucket = bucketFor(space);
    const isPreview = key === legacy.preview && !legacy.tabs.includes(key);
    const at = legacy.at[key] === undefined ? bucket.at : { ...bucket.at, [key]: legacy.at[key]! };
    next[space] = {
      ...bucket,
      tabs: isPreview || bucket.tabs.includes(key) ? bucket.tabs : [...bucket.tabs, key],
      preview: isPreview && bucket.preview === null ? key : bucket.preview,
      at,
    };
  }
  for (const space of Object.keys(next)) {
    const bucket = next[space]!;
    next[space] = sanitize({ ...bucket, last: bucket.last ?? zemTabsOrder(bucket)[0] ?? null });
  }
  return next;
}

interface ZemTabsStore {
  readonly buckets: Readonly<Record<string, ZemTabsBucket>>;
  /** Tabs saved before spaces; they move into spaces once threads are known. */
  readonly legacy: ZemTabsState | null;
  /** A thread Cmd/Ctrl+clicked in the sidebar; it opens pinned once its route is shown. */
  readonly pinNext: string | null;
  apply: (
    space: string,
    change: (state: ZemTabsState) => ZemTabsState,
    last?: string | null,
  ) => void;
}

function isLegacyState(value: unknown): value is ZemTabsState {
  return typeof value === "object" && value !== null && "tabs" in value && "at" in value;
}

export const useZemTabs = create<ZemTabsStore>()(
  persist(
    (set) => ({
      buckets: {},
      legacy: null,
      pinNext: null,
      apply: (space, change, last) =>
        set((state) => ({ buckets: zemBucketsWith(state.buckets, space, change, last) })),
    }),
    {
      name: "zem-tabs:v1",
      version: 2,
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ buckets: state.buckets, legacy: state.legacy }),
      migrate: (persisted, version) => {
        if (version >= 2)
          return persisted as {
            buckets: Record<string, ZemTabsBucket>;
            legacy: ZemTabsState | null;
          };
        // Version 1 kept one flat list for the whole window.
        const flat = isLegacyState(persisted) ? persisted : null;
        const hasTabs = flat !== null && (flat.tabs.length > 0 || flat.preview !== null);
        return { buckets: {}, legacy: hasTabs ? flat : null };
      },
    },
  ),
);
