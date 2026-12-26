/**
 * Now: what the user has their hands on. Pinned threads, plus the few they opened or wrote in most
 * recently. Its order changes only on the user's own actions (open, send, pin, drag, drop), never
 * because a thread did something, so rows stay where the eye left them.
 */

/** About this many threads in Now, pinned ones included. */
export const NOW_SIZE = 5;
/** Room for recent threads is never smaller than this, however many are pinned. */
export const NOW_MIN_RECENT = 2;
const ORDER_MAX = 24;
const DROPPED_MAX = 60;

export interface NowState {
  /** Unpinned threads in Now, in the order shown. */
  readonly order: readonly string[];
  /** When the user last touched each thread, in ms; it decides who leaves when Now is full. */
  readonly touched: Readonly<Record<string, number>>;
  /** Threads the user dropped out of Now by hand; touching one again brings it back. */
  readonly dropped: readonly string[];
}

export const EMPTY_NOW: NowState = { order: [], touched: {}, dropped: [] };

export const nowRecentSlots = (pinnedCount: number): number =>
  Math.max(NOW_MIN_RECENT, NOW_SIZE - pinnedCount);

/**
 * The user opened or wrote in a thread. A thread already in Now keeps its place and only becomes
 * the last to leave; a new one joins at the top, and when Now is full the one touched longest ago
 * makes room. `eligible` is whether a thread can show in Now at all (not snoozed, settled or gone).
 */
export function touchNow(
  state: NowState,
  key: string,
  options: {
    readonly nowMs: number;
    readonly slots: number;
    readonly eligible: (key: string) => boolean;
  },
): NowState {
  const touched = { ...state.touched, [key]: options.nowMs };
  const dropped = state.dropped.filter((item) => item !== key);
  let order = state.order.includes(key) ? [...state.order] : [key, ...state.order];
  for (;;) {
    const shown = order.filter(options.eligible);
    if (shown.length <= options.slots) break;
    const leaving = shown
      .filter((item) => item !== key)
      .toSorted((a, b) => (touched[a] ?? 0) - (touched[b] ?? 0))[0];
    if (leaving === undefined) break;
    order = order.filter((item) => item !== leaving);
  }
  order = order.slice(0, ORDER_MAX);
  const kept = new Set(order);
  return {
    order,
    touched: Object.fromEntries(Object.entries(touched).filter(([item]) => kept.has(item))),
    dropped,
  };
}

/** The user dropped a thread out of Now. */
export function dropFromNow(state: NowState, key: string): NowState {
  const { [key]: _gone, ...touched } = state.touched;
  return {
    order: state.order.filter((item) => item !== key),
    touched,
    dropped: [key, ...state.dropped.filter((item) => item !== key)].slice(0, DROPPED_MAX),
  };
}

/** The user dragged one Now row onto another. */
export function reorderNow(state: NowState, activeKey: string, overKey: string): NowState {
  const from = state.order.indexOf(activeKey);
  const to = state.order.indexOf(overKey);
  if (from === -1 || to === -1 || from === to) return state;
  const order = [...state.order];
  order.splice(from, 1);
  order.splice(to, 0, activeKey);
  return { ...state, order };
}

/** The unpinned rows Now shows: its order, minus what cannot show, up to the free slots. */
export function nowRecentKeys(
  state: NowState,
  options: {
    readonly pinned: ReadonlySet<string>;
    readonly slots: number;
    readonly eligible: (key: string) => boolean;
  },
): string[] {
  return state.order
    .filter((key) => !options.pinned.has(key) && options.eligible(key))
    .slice(0, options.slots);
}

/**
 * Before the user has touched anything, Now starts from the threads they wrote in most recently.
 * Later it only follows their own actions.
 */
export function seedNow(
  candidates: ReadonlyArray<{ readonly key: string; readonly wroteAt: string | null }>,
  slots: number,
): NowState {
  const picked = candidates
    .filter((item) => item.wroteAt !== null && Number.isFinite(Date.parse(item.wroteAt)))
    .toSorted((a, b) => Date.parse(b.wroteAt!) - Date.parse(a.wroteAt!))
    .slice(0, slots);
  return {
    order: picked.map((item) => item.key),
    touched: Object.fromEntries(picked.map((item) => [item.key, Date.parse(item.wroteAt!)])),
    dropped: [],
  };
}
