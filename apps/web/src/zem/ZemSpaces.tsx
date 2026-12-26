/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab spaces, wired into the real sidebar: the Arc-style switcher (All, your spaces, "+") with
 * its editor, the flash on switch, keys and the following swipe, the space header and the All
 * view's colour stripes, drag-to-space, and the one-time move of older pins to native T3 pins.
 * Everything renders nothing while the Spaces flag is off.
 */
import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import * as Schema from "effect/Schema";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { create } from "zustand";

import { Popover, PopoverPopup } from "../components/ui/popover";
import { useThreadActions } from "../hooks/useThreadActions";
import { writeLocalStorageValue } from "../hooks/useLocalStorage";
import { isMacPlatform } from "../lib/utils";
import { useDelegatedUnderParent, useProjects, useQuietThreadShells } from "../state/entities";
import { useAtomValue } from "@effect/atom-react";
import { hostPressureCulprit } from "@t3tools/contracts/resourceTelemetry";
import { useUiStateStore } from "../uiStateStore";
import { useConnectedEnvironmentIds } from "../state/environments";
import { environmentHostPressureAtom } from "../state/presentation";
import { isWaitingOnYou } from "./overview";
import { pulseNeedsYouBySpace } from "./threadPulse";
import {
  ZEM_ALL_SPACE,
  zemDefaultSpace,
  zemDeleteSpace,
  zemLegacyPinnedThreads,
  zemNewSpaceId,
  zemNextSpaceColor,
  zemResolveSpace,
  zemSpaceResolver,
  zemStepSpace,
} from "./spaces";
import type { ZemSpace } from "./spaceTypes";
import { useZemFlag, useZemStore } from "./store";
import {
  ZemSpaceEditorView,
  ZemSpaceHeaderView,
  ZemSpaceSwitcherView,
  type ZemSpaceDraft,
} from "./ZemSpacesV2";

export { ZemSpaceIconView } from "./ZemSpacesV2";

// ── State helpers ─────────────────────────────────────────────────────────────

interface LandedState {
  /**
   * The switcher tab that just took the sidebar (or a dropped thread), with a count so the same
   * tab can glow again, and what to tell a screen reader. The glow stays inside that tab: nothing
   * is ever drawn over the thread list.
   */
  readonly landed: { readonly id: string; readonly seq: number; readonly says: string } | null;
}
const useLandedStore = create<LandedState>()(() => ({ landed: null }));
/** A little longer than the glow in zem.css. */
const LANDED_MS = 900;

/** Make a switcher tab glow for a moment and announce it. */
function zemFlash(id: string, says: string) {
  const seq = (useLandedStore.getState().landed?.seq ?? 0) + 1;
  useLandedStore.setState({ landed: { id, seq, says } });
  // Forget it once faded, so a sidebar that mounts again later does not glow again.
  window.setTimeout(() => {
    if (useLandedStore.getState().landed?.seq === seq) useLandedStore.setState({ landed: null });
  }, LANDED_MS);
}

/** Switch the sidebar to a space (or All) and name it briefly over the sidebar. */
export function zemSwitchSpace(id: string) {
  const { spaces, activeSpace, update } = useZemStore.getState();
  const next = zemResolveSpace(spaces, id);
  if (next === activeSpace) return;
  update({ activeSpace: next });
  const space = spaces.find((item) => item.id === next);
  zemFlash(next, space ? space.name : "All spaces");
}

export function zemStepActiveSpace(step: 1 | -1) {
  const { spaces, activeSpace } = useZemStore.getState();
  const next = zemStepSpace(spaces, activeSpace, step);
  if (next !== null) zemSwitchSpace(next);
}

/** The space for Ctrl+N: 0 is All, 1… are the spaces in order. */
export function zemSwitchToIndex(index: number): boolean {
  if (index === 0) {
    zemSwitchSpace(ZEM_ALL_SPACE);
    return true;
  }
  const space = useZemStore.getState().spaces[index - 1];
  if (!space) return false;
  zemSwitchSpace(space.id);
  return true;
}

/** The active space id while spaces are on, else null. */
export function useZemActiveSpace(): string | null {
  const on = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const active = useZemStore((state) => state.activeSpace);
  return on ? zemResolveSpace(spaces, active) : null;
}

/** Thread → space for the current projects and assignments. */
export function useZemSpaceOf() {
  const spaces = useZemStore((state) => state.spaces);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const threadSpaces = useZemStore((state) => state.threadSpaces);
  const projects = useProjects();
  return zemSpaceResolver(projects, spaces, { projectSpaces, threadSpaces });
}

/** Put a thread in a space by hand; null hands it back to its project's space. */
export function zemAssignThread(threadKey: string, spaceId: string | null) {
  const { threadSpaces, update } = useZemStore.getState();
  const { [threadKey]: _old, ...rest } = threadSpaces;
  update({ threadSpaces: spaceId === null ? rest : { ...rest, [threadKey]: spaceId } });
}

// ── Shortcuts ─────────────────────────────────────────────────────────────────

const isMac = () => typeof navigator !== "undefined" && isMacPlatform(navigator.platform);

/**
 * Shortcut labels, as shown in the switcher, the palette and Keyboard settings. Thread tabs cycle
 * on Mod+Alt+←/→, so while they are on the space step takes Shift as well.
 */
export function zemSpaceKeys(tabsOn: boolean) {
  const mac = isMac();
  const step = mac ? (tabsOn ? "⌘⌥⇧" : "⌘⌥") : tabsOn ? "Ctrl+Alt+Shift+" : "Ctrl+Alt+";
  return {
    jump: (index: number) => (mac ? `⌃${index}` : `Alt+Shift+${index}`),
    next: `${step}→`,
    previous: `${step}←`,
    cycle: mac ? "⌃Tab" : "Ctrl+Tab",
    cycleBack: mac ? "⌃⇧Tab" : "Ctrl+Shift+Tab",
  };
}

function inTerminal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(".xterm") !== null;
}

/** Window shortcuts. ⌘1–⌘9 stay the pinned-thread jumps; these never use ⌘ with a digit. */
function onSpaceKeyDown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat) return;
  const mac = isMac();
  const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
  if (digit !== undefined) {
    const held = mac
      ? event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
      : event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
    if (!held || inTerminal(event.target)) return;
    if (zemSwitchToIndex(Number(digit))) event.preventDefault();
    return;
  }
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    const held = mac
      ? event.metaKey && event.altKey && !event.ctrlKey
      : event.ctrlKey && event.altKey && !event.metaKey;
    if (!held || event.shiftKey !== useZemStore.getState().flags.threadTabs) return;
    event.preventDefault();
    zemStepActiveSpace(event.key === "ArrowRight" ? 1 : -1);
    return;
  }
  if (event.key === "Tab" && event.ctrlKey && !event.metaKey && !event.altKey) {
    if (inTerminal(event.target)) return;
    event.preventDefault();
    zemStepActiveSpace(event.shiftKey ? -1 : 1);
  }
}

// ── Swipe that follows the fingers ────────────────────────────────────────────

const SWIPE_COMMIT = 80;
const SWIPE_MAX = 120;
const SWIPE_REST_MS = 110;
const SWIPE_LOCK_MS = 450;

function swipeTarget(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-sidebar="sidebar"] [data-sidebar="content"]');
}

function reducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function installSwipe(): () => void {
  let travelled = 0;
  let restTimer: number | undefined;
  let lockedUntil = 0;
  const paint = (offset: number, animate: boolean) => {
    const node = swipeTarget();
    if (!node) return;
    node.style.transition = animate ? "transform 220ms ease-out, opacity 220ms ease-out" : "none";
    node.style.transform = offset === 0 ? "" : `translateX(${offset}px)`;
    node.style.opacity = offset === 0 ? "" : String(1 - Math.min(Math.abs(offset) / 300, 0.35));
  };
  const settle = () => {
    restTimer = undefined;
    const direction = travelled > 0 ? 1 : -1;
    const commit = Math.abs(travelled) >= SWIPE_COMMIT;
    travelled = 0;
    if (!commit) {
      paint(0, true);
      return;
    }
    lockedUntil = performance.now() + SWIPE_LOCK_MS;
    zemStepActiveSpace(direction);
    if (reducedMotion()) {
      paint(0, false);
      return;
    }
    // The new space slides in from the side the fingers came from.
    paint(direction * 48, false);
    requestAnimationFrame(() => requestAnimationFrame(() => paint(0, true)));
  };
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    const target = event.target as Element | null;
    if (!target?.closest?.('[data-sidebar="sidebar"]')) return;
    if (performance.now() < lockedUntil) return;
    travelled = Math.max(-SWIPE_MAX * 2, Math.min(SWIPE_MAX * 2, travelled + event.deltaX));
    if (!reducedMotion()) {
      paint(-Math.sign(travelled) * Math.min(Math.abs(travelled) * 0.5, SWIPE_MAX), false);
    }
    window.clearTimeout(restTimer);
    restTimer = window.setTimeout(settle, SWIPE_REST_MS);
  };
  window.addEventListener("wheel", onWheel, { passive: true });
  return () => {
    window.removeEventListener("wheel", onWheel);
    window.clearTimeout(restTimer);
    paint(0, false);
  };
}

// ── Effects ───────────────────────────────────────────────────────────────────

/** Mirrors upstream's settled shelf key: Done starts folded the first time Spaces is on. */
const SETTLED_SHELF_EXPANDED_KEY = "t3code:sidebar:settled-expanded";

/** Puts the active space's colour on the page and listens for space switches. */
export function ZemSpaceEffects() {
  const active = useZemActiveSpace();
  const spaces = useZemStore((state) => state.spaces);
  const color =
    active === null
      ? null
      : active === ZEM_ALL_SPACE
        ? "slate"
        : (spaces.find((space) => space.id === active)?.color ?? null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the space colour onto <html> for the CSS tint
  useEffect(() => {
    const root = document.documentElement;
    if (color === null) delete root.dataset.zemSpaceColor;
    else root.dataset.zemSpaceColor = color;
    return () => {
      delete root.dataset.zemSpaceColor;
    };
  }, [color]);

  const on = active !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window key and wheel listeners while spaces are on
  useEffect(() => {
    if (!on) return;
    window.addEventListener("keydown", onSpaceKeyDown);
    const removeSwipe = installSwipe();
    return () => {
      window.removeEventListener("keydown", onSpaceKeyDown);
      removeSwipe();
    };
  }, [on]);

  const introduced = useZemStore((state) => state.spacesIntroduced);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time calm setup the first time Spaces is on
  useEffect(() => {
    if (!on || introduced) return;
    writeLocalStorageValue(SETTLED_SHELF_EXPANDED_KEY, false, false, Schema.Boolean);
    useZemStore.getState().update({ spacesIntroduced: true });
  }, [on, introduced]);

  return on ? <ZemPinMigration /> : null;
}

/**
 * The first Spaces pass kept its own pins per space. They become native T3 pins once, so each
 * space's Pinned section (the list is filtered by space) shows them, and ⌘1–⌘9 reach them.
 */
function ZemPinMigration() {
  const migrated = useZemStore((state) => state.pinsMigrated);
  const spacePins = useZemStore((state) => state.spacePins);
  const shells = useQuietThreadShells();
  const { pinThread } = useThreadActions();
  const started = useRef(false);
  const ready = shells.length > 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time migration of older pins to server pins once threads load
  useEffect(() => {
    if (migrated || started.current || !ready) return;
    started.current = true;
    const pinned = new Set(
      shells
        .filter((shell) => shell.pinnedAt != null)
        .map((shell) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))),
    );
    const known = new Set(
      shells.map((shell) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id))),
    );
    const todo = zemLegacyPinnedThreads(spacePins).filter(
      (key) => known.has(key) && !pinned.has(key),
    );
    void (async () => {
      let failed = false;
      for (const key of todo) {
        const ref = parseScopedThreadKey(key);
        if (!ref) continue;
        const result = await pinThread(ref);
        if (result._tag === "Failure") failed = true;
      }
      // Keep the old pins if the server said no, so nothing is lost; try again next launch.
      if (!failed) useZemStore.getState().update({ pinsMigrated: true, spacePins: {} });
    })();
  }, [migrated, ready, shells, spacePins, pinThread]);
  return null;
}

// ── Switcher, editor and flash (sidebar footer) ───────────────────────────────

export type ZemSpaceEditing = { readonly id: string | null; readonly draft: ZemSpaceDraft };

/** Save a new or edited space; returns the space id. */
export function zemSaveSpace(id: string | null, draft: ZemSpaceDraft): string {
  const { spaces, update } = useZemStore.getState();
  const name = draft.name.trim();
  if (id === null) {
    const created: ZemSpace = {
      id: zemNewSpaceId(name, spaces),
      name,
      icon: draft.icon,
      color: draft.color,
      match: "",
    };
    update({ spaces: [...spaces, created] });
    return created.id;
  }
  update({
    spaces: spaces.map((space) =>
      space.id === id ? { ...space, name, icon: draft.icon, color: draft.color } : space,
    ),
  });
  return id;
}

export function zemRemoveSpace(id: string) {
  const state = useZemStore.getState();
  state.update(zemDeleteSpace(state, id));
}

/** "Space 4": the first number no space is already called. */
export function zemNextSpaceName(spaces: readonly ZemSpace[]): string {
  const taken = new Set(spaces.map((space) => space.name.trim().toLowerCase()));
  let n = spaces.length + 1;
  while (taken.has(`space ${n}`)) n += 1;
  return `Space ${n}`;
}

export function zemNewDraft(spaces: readonly ZemSpace[]): ZemSpaceDraft {
  return { name: "", icon: "star", color: zemNextSpaceColor(spaces) };
}

/** The editor in a T3 popover, shared by the switcher and Settings. */
export function ZemSpaceEditorPopover(props: {
  editing: ZemSpaceEditing | null;
  anchor: Element | null;
  side?: "top" | "bottom";
  align?: "start" | "center" | "end";
  onChange: (editing: ZemSpaceEditing | null) => void;
  onSaved?: (id: string, isNew: boolean) => void;
}) {
  const spaces = useZemStore((state) => state.spaces);
  const { editing } = props;
  const fallback = editing?.id ? zemDefaultSpace(spaces, editing.id) : null;
  // A blank name still saves: a new space gets the next free number, an edit keeps its name.
  const defaultName =
    (editing?.id ? spaces.find((space) => space.id === editing.id)?.name : undefined) ??
    zemNextSpaceName(spaces);
  return (
    <Popover
      open={editing !== null}
      onOpenChange={(open) => {
        if (!open) props.onChange(null);
      }}
    >
      <PopoverPopup
        anchor={props.anchor}
        side={props.side ?? "top"}
        align={props.align ?? "start"}
        padding="compact"
        sideOffset={8}
        collisionPadding={16}
      >
        {editing ? (
          <ZemSpaceEditorView
            draft={editing.draft}
            isNew={editing.id === null}
            defaultName={defaultName}
            fallbackName={fallback?.name ?? null}
            onChange={(draft) => props.onChange({ ...editing, draft })}
            onCancel={() => props.onChange(null)}
            onSave={() => {
              const name = editing.draft.name.trim() || defaultName;
              const id = zemSaveSpace(editing.id, { ...editing.draft, name });
              props.onChange(null);
              props.onSaved?.(id, editing.id === null);
            }}
            onDelete={
              editing.id !== null && spaces.length > 1
                ? () => {
                    zemRemoveSpace(editing.id!);
                    props.onChange(null);
                  }
                : null
            }
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}

/** Without the status sidebar there is no Needs you list; count what is waiting on a person. */
function legacyWaiting<T extends Parameters<typeof isWaitingOnYou>[0]>(
  shells: readonly T[],
  spaceOf: (shell: T) => string | null,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const shell of shells) {
    if (!isWaitingOnYou(shell)) continue;
    const space = spaceOf(shell);
    if (space !== null) counts[space] = (counts[space] ?? 0) + 1;
  }
  return counts;
}

/** The switcher in the sidebar footer. Renders nothing while the flag is off. */
export function ZemSpaceBar() {
  const active = useZemActiveSpace();
  if (active === null) return null;
  return <ZemSpaceBarLive active={active} />;
}

function ZemSpaceBarLive(props: { active: string }) {
  const spaces = useZemStore((state) => state.spaces);
  const shells = useQuietThreadShells();
  const spaceOf = useZemSpaceOf();
  const [editing, setEditing] = useState<ZemSpaceEditing | null>(null);
  // The popover grows out of what was clicked: the "+" for a new space, the space itself to edit.
  const [anchor, setAnchor] = useState<{ el: HTMLElement; align: "start" | "end" } | null>(null);
  const pulseOn = useZemFlag("threadPulse");
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const labelsOn = useZemFlag("threadLabels");
  const activeLabel = useZemStore((state) => state.labelFilter);
  const threadLabels = useZemStore((state) => state.threadLabels);
  const delegatedUnderParent = useDelegatedUnderParent();
  const excludedIds = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const hostPressures = useAtomValue(environmentHostPressureAtom, (value) =>
    pulseOn ? value : null,
  );
  const sidebarShells = shells.filter((shell) => !excludedIds.includes(shell.environmentId));
  // The status sidebar's Needs you list is the one that counts, so both ask the same question.
  const waiting = pulseOn
    ? pulseNeedsYouBySpace(sidebarShells, {
        delegatedUnderParent,
        spaceOf,
        hostStruggling: (shell) =>
          connectedEnvironmentIds.includes(shell.environmentId) &&
          hostPressureCulprit(hostPressures?.get(shell.environmentId), shell.id) !== null,
        listed: (shell) =>
          !hiddenProjects.includes(`${shell.environmentId}:${shell.projectId}`) &&
          (!labelsOn ||
            activeLabel === null ||
            (threadLabels[`${shell.environmentId}:${shell.id}`]?.includes(activeLabel) ?? false)),
      })
    : legacyWaiting(sidebarShells, spaceOf);
  const keys = zemSpaceKeys(useZemFlag("threadTabs"));
  const landed = useLandedStore((state) => state.landed);
  return (
    <div className="-mx-2 -mt-1">
      <ZemSpaceSwitcherView
        spaces={spaces}
        active={props.active}
        landed={landed}
        waiting={waiting}
        dot={pulseOn}
        keyLabel={keys.jump}
        onPick={zemSwitchSpace}
        onAdd={(el) => {
          setAnchor({ el, align: "end" });
          setEditing({ id: null, draft: zemNewDraft(spaces) });
        }}
        onEdit={(id, el) => {
          const space = spaces.find((item) => item.id === id);
          if (space) {
            setAnchor({ el, align: "start" });
            setEditing({
              id,
              draft: { name: space.name, icon: space.icon, color: space.color },
            });
          }
        }}
      />
      <ZemSpaceEditorPopover
        editing={editing}
        anchor={anchor?.el ?? null}
        align={anchor?.align ?? "start"}
        onChange={setEditing}
        onSaved={(id, isNew) => {
          if (isNew) zemSwitchSpace(id);
        }}
      />
      <span aria-live="polite" className="sr-only">
        {landed?.says ?? ""}
      </span>
    </div>
  );
}

// ── Header and All view (top of the thread list) ──────────────────────────────

/** The space's name and thread count, and in All a legend and colour stripes per row. */
export function ZemSpaceHeader() {
  const active = useZemActiveSpace();
  if (active === null) return null;
  return <ZemSpaceHeaderLive active={active} />;
}

function ZemSpaceHeaderLive(props: { active: string }) {
  const spaces = useZemStore((state) => state.spaces);
  const shells = useQuietThreadShells();
  const spaceOf = useZemSpaceOf();
  const live = shells.filter((shell) => shell.archivedAt == null);
  if (props.active !== ZEM_ALL_SPACE) {
    const space = spaces.find((item) => item.id === props.active);
    const count = live.filter((shell) => spaceOf(shell) === props.active).length;
    return (
      <ZemSpaceHeaderView name={space?.name ?? "Space"} icon={space?.icon ?? null} count={count} />
    );
  }
  const colorBySpace = new Map(spaces.map((space) => [space.id, space.color]));
  const rules = live
    .map((shell) => {
      const color = colorBySpace.get(spaceOf(shell) ?? "");
      if (!color) return null;
      const key = CSS.escape(scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)));
      return `[data-thread-item="${key}"]{box-shadow:inset 2px 0 0 var(--zem-color-${color})}`;
    })
    .filter((rule) => rule !== null)
    .join("\n");
  return (
    <>
      <ZemSpaceHeaderView name="All spaces" icon={null} count={live.length} />
      <div
        data-zem="space-legend"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 pb-1.5"
      >
        {spaces.map((space) => (
          <button
            key={space.id}
            type="button"
            className="flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={() => zemSwitchSpace(space.id)}
          >
            <span
              aria-hidden
              data-zem="space-dot-tag"
              style={{ "--zem-c": `var(--zem-color-${space.color})` } as CSSProperties}
              className="size-1.5 rounded-full"
            />
            {space.name}
          </button>
        ))}
      </div>
      <style>{rules}</style>
    </>
  );
}

// ── Drag a thread onto a space, or move it from the thread menu ───────────────

interface DragEndLike {
  readonly active: { readonly id: string | number };
  readonly activatorEvent: Event | null;
  readonly delta: { readonly x: number; readonly y: number };
}

/** True when the drop landed on a space in the switcher (and the thread moved there). */
export function zemDropOnSpace(event: DragEndLike): boolean {
  if (!useZemStore.getState().flags.spaces) return false;
  const start = event.activatorEvent as (Event & { clientX?: number; clientY?: number }) | null;
  if (typeof start?.clientX !== "number" || typeof start.clientY !== "number") return false;
  const x = start.clientX + event.delta.x;
  const y = start.clientY + event.delta.y;
  const tab = document
    .elementsFromPoint(x, y)
    .map((element) => element.closest<HTMLElement>("[data-zem-switch]"))
    .find((element) => element !== null);
  const id = tab?.dataset.zemSwitch;
  if (!id || id === ZEM_ALL_SPACE) return false;
  zemAssignThread(String(event.active.id), id);
  const space = useZemStore.getState().spaces.find((item) => item.id === id);
  if (space) zemFlash(space.id, `Moved to ${space.name}`);
  return true;
}

const MENU_PREFIX = "zem-space:";
const MENU_FOLLOW = "zem-space-follow";

/** "Move to space" for the thread menu; empty while the flag is off. */
/** Typed as `never` ids so the thread menu keeps its own id type; picks go to zemHandleSpaceMenu. */
export function zemSpaceMenuItems(threadKey: string): ContextMenuItem<never>[] {
  const { flags, spaces, threadSpaces } = useZemStore.getState();
  if (!flags.spaces) return [];
  const own = threadSpaces[threadKey];
  const children = spaces.map((space) => ({
    id: `${MENU_PREFIX}${space.id}`,
    label: space.name,
    checked: own === space.id,
  }));
  if (own) children.push({ id: MENU_FOLLOW, label: "Follow its project", checked: false });
  const menu = [{ id: "zem-space-menu", label: "Move to space", separatorBefore: true, children }];
  return menu as unknown as ContextMenuItem<never>[];
}

/** Handles a "Move to space" pick; false for any other menu item. */
export function zemHandleSpaceMenu(clicked: string, threadKey: string): boolean {
  if (clicked === MENU_FOLLOW) {
    zemAssignThread(threadKey, null);
    return true;
  }
  if (!clicked.startsWith(MENU_PREFIX)) return false;
  zemAssignThread(threadKey, clicked.slice(MENU_PREFIX.length));
  return true;
}

// ── Calm rows ─────────────────────────────────────────────────────────────────

/**
 * One line per thread with Spaces on: project icon, title and the time-or-status glyph. Every item
 * is listed, since items a layout leaves out fall back to their default line.
 */
export const ZEM_CALM_ROW_LAYOUT = {
  top: ["projectIcon", "title", "spacer", "time"],
  middle: [],
  bottom: [],
  hidden: [
    "projectName",
    "environment:wide",
    "branch:wide",
    "terminals",
    "subagents",
    "pullRequest",
    "issues",
    "agents",
  ],
};

/** True while Spaces is on: rows are slim and single-line. */
export function useZemCalmRows(): boolean {
  return useZemFlag("spaces");
}
