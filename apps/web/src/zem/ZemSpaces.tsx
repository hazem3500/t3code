/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab spaces: Arc-style space icons at the foot of the sidebar, a pinned section per space,
 * and the space's accent and sidebar tint. Everything renders nothing while the flag is off.
 */
import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  BookOpenIcon,
  BriefcaseIcon,
  CodeIcon,
  FlaskConicalIcon,
  HouseIcon,
  LeafIcon,
  PinIcon,
  PinOffIcon,
  SparklesIcon,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn, isMacPlatform } from "../lib/utils";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { isWaitingOnYou } from "./overview";
import type { ZemSpace, ZemSpaceIcon } from "./spaceTypes";
import {
  ZEM_ALL_SPACE,
  ZEM_MAX_PINS,
  zemCountBySpace,
  zemLivePins,
  zemMovePin,
  zemResolveSpace,
  zemSpaceFilterMode,
  zemStepSpace,
  zemTogglePin,
} from "./spaces";
import { useOpenThread } from "./ZemThreadChrome";
import { useZemFlag, useZemStore } from "./store";

const ICONS: Record<ZemSpaceIcon, LucideIcon> = {
  briefcase: BriefcaseIcon,
  leaf: LeafIcon,
  home: HouseIcon,
  code: CodeIcon,
  sparkles: SparklesIcon,
  flask: FlaskConicalIcon,
  book: BookOpenIcon,
};

export function ZemSpaceGlyph(props: { icon: ZemSpaceIcon; className?: string }) {
  const Icon = ICONS[props.icon] ?? BriefcaseIcon;
  return <Icon aria-hidden className={props.className} />;
}

/** Switch the sidebar to a space; the Kanban's Work / Personal filter follows it. */
export function zemSwitchSpace(id: string) {
  const { spaces } = useZemStore.getState();
  const active = zemResolveSpace(spaces, id);
  useZemStore.getState().update({
    activeSpace: active,
    filterMode: zemSpaceFilterMode(spaces, active),
  });
}

/** The active space id while spaces are on, else null. */
export function useZemActiveSpace(): string | null {
  const on = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const active = useZemStore((state) => state.activeSpace);
  return on ? zemResolveSpace(spaces, active) : null;
}

// ── Theme, keys and swipe ─────────────────────────────────────────────────────

const SWIPE_DISTANCE = 90;
const SWIPE_REST_MS = 450;

/** Puts the active space's colour on the page and listens for space switches. */
export function ZemSpaceEffects() {
  const active = useZemActiveSpace();
  const spaces = useZemStore((state) => state.spaces);
  const color =
    active === null || active === ZEM_ALL_SPACE
      ? null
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
  // Ctrl+1…9 on Mac (⌘ digits stay the thread jumps), Alt+1…9 elsewhere; 0 is the hidden All view.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener while spaces are on
  useEffect(() => {
    if (!on) return;
    const mac = isMacPlatform(navigator.platform);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.shiftKey || event.metaKey) return;
      const held = mac ? event.ctrlKey && !event.altKey : event.altKey && !event.ctrlKey;
      if (!held) return;
      const digit = /^Digit([0-9])$/.exec(event.code)?.[1];
      if (digit === undefined) return;
      const { spaces: list } = useZemStore.getState();
      const target = digit === "0" ? ZEM_ALL_SPACE : list[Number(digit) - 1]?.id;
      if (target === undefined) return;
      event.preventDefault();
      zemSwitchSpace(target);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [on]);

  // A sideways two-finger swipe over the sidebar steps through the spaces, like Arc.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- wheel listener while spaces are on
  useEffect(() => {
    if (!on) return;
    let travelled = 0;
    let restUntil = 0;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      const target = event.target as Element | null;
      if (!target?.closest?.('[data-sidebar="sidebar"]')) return;
      if (event.timeStamp < restUntil) return;
      travelled += event.deltaX;
      if (Math.abs(travelled) < SWIPE_DISTANCE) return;
      const { spaces: list, activeSpace } = useZemStore.getState();
      const next = zemStepSpace(list, activeSpace, travelled > 0 ? 1 : -1);
      travelled = 0;
      restUntil = event.timeStamp + SWIPE_REST_MS;
      if (next !== null) zemSwitchSpace(next);
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    return () => window.removeEventListener("wheel", onWheel);
  }, [on]);
  return null;
}

// ── Space bar ─────────────────────────────────────────────────────────────────

export interface ZemSpaceBarProps {
  readonly spaces: readonly ZemSpace[];
  readonly active: string;
  /** Threads waiting on you, per space id. Shown on the spaces you are not in. */
  readonly waiting: Readonly<Record<string, number>>;
  readonly onPick: (id: string) => void;
}

const SHORTCUT_PREFIX = () =>
  typeof navigator !== "undefined" && isMacPlatform(navigator.platform) ? "⌃" : "Alt+";

export function ZemSpaceBarView(props: ZemSpaceBarProps) {
  const [touchX, setTouchX] = useState<number | null>(null);
  const step = (direction: 1 | -1) => {
    const next = zemStepSpace(props.spaces, props.active, direction);
    if (next !== null) props.onPick(next);
  };
  return (
    <div
      role="tablist"
      aria-label="Spaces"
      data-zem="space-bar"
      className="flex items-center justify-center gap-1 px-1 pt-1"
      onPointerDown={(event) => setTouchX(event.pointerType === "touch" ? event.clientX : null)}
      onPointerUp={(event) => {
        if (touchX === null) return;
        const distance = event.clientX - touchX;
        setTouchX(null);
        if (Math.abs(distance) > 40) step(distance < 0 ? 1 : -1);
      }}
    >
      {props.spaces.map((space, index) => {
        const selected = space.id === props.active;
        const waiting = selected ? 0 : (props.waiting[space.id] ?? 0);
        const label = `${space.name} (${SHORTCUT_PREFIX()}${index + 1})${
          waiting > 0 ? `, ${waiting} waiting on you` : ""
        }`;
        return (
          <SharedTooltipTrigger
            key={space.id}
            label={label}
            render={
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={label}
                data-zem-space={space.id}
                style={{ "--zem-c": `var(--zem-color-${space.color})` } as CSSProperties}
                className={cn(
                  "relative flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  selected
                    ? "bg-[color-mix(in_oklab,var(--zem-c)_18%,transparent)] text-[var(--zem-c)]"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
                onClick={() => props.onPick(space.id)}
              />
            }
          >
            <ZemSpaceGlyph icon={space.icon} className="size-4" />
            {selected ? (
              <span
                aria-hidden
                className="absolute -bottom-0.5 h-0.5 w-3 rounded-full bg-[var(--zem-c)]"
              />
            ) : null}
            {waiting > 0 ? (
              <span
                aria-hidden
                data-zem="space-badge"
                className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-1 text-[0.625rem] leading-none font-semibold text-[oklch(0.22_0.03_60)] tabular-nums"
              >
                {waiting > 9 ? "9+" : waiting}
              </span>
            ) : null}
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}

/** Space icons in the sidebar footer. Renders nothing while the flag is off. */
export function ZemSpaceBar() {
  const active = useZemActiveSpace();
  if (active === null) return null;
  return <ZemSpaceBarLive active={active} />;
}

function ZemSpaceBarLive(props: { active: string }) {
  const spaces = useZemStore((state) => state.spaces);
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  const projects = useProjects();
  const shells = useQuietThreadShells();
  const waiting = zemCountBySpace(shells.filter(isWaitingOnYou), projects, spaces, {
    projectGroups,
    workPatterns,
  });
  return (
    <ZemSpaceBarView
      spaces={spaces}
      active={props.active}
      waiting={waiting}
      onPick={zemSwitchSpace}
    />
  );
}

// ── Pinned threads ────────────────────────────────────────────────────────────

export type ZemPinTone = "running" | "waiting" | "failed" | "idle";

export interface ZemPinRow {
  readonly key: string;
  readonly title: string;
  readonly tone: ZemPinTone;
  readonly jumpLabel: string | null;
}

export interface ZemPinnedProps {
  readonly spaceName: string;
  readonly rows: readonly ZemPinRow[];
  readonly currentKey: string | null;
  /** Shown when the thread on screen is not pinned yet and there is room. */
  readonly canPinCurrent: boolean;
  readonly onOpen: (key: string) => void;
  readonly onUnpin: (key: string) => void;
  readonly onMove: (from: number, to: number) => void;
  readonly onPinCurrent: () => void;
}

const TONE_DOT: Record<ZemPinTone, string> = {
  running: "bg-info animate-pulse motion-reduce:animate-none",
  waiting: "bg-warning",
  failed: "bg-destructive",
  idle: "bg-muted-foreground/40",
};

export function ZemPinnedView(props: ZemPinnedProps) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  if (props.rows.length === 0 && !props.canPinCurrent) return null;
  return (
    <section data-zem="space-pins" aria-label={`${props.spaceName} pins`} className="px-2 pb-2">
      <div className="flex h-6 items-center gap-1 px-1 text-2xs font-medium tracking-wide text-muted-foreground uppercase">
        <PinIcon aria-hidden className="size-3" />
        <span>Pinned</span>
        {props.canPinCurrent ? (
          <button
            type="button"
            data-zem="pin-current"
            className="ms-auto rounded px-1 font-normal tracking-normal normal-case hover:bg-accent hover:text-foreground"
            onClick={props.onPinCurrent}
          >
            Pin this thread
          </button>
        ) : null}
      </div>
      <ul className="flex flex-col gap-px">
        {props.rows.map((row, index) => (
          <li
            key={row.key}
            draggable
            onDragStart={(event) => {
              setDragFrom(index);
              event.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(event) => {
              if (dragFrom !== null) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragFrom !== null) props.onMove(dragFrom, index);
              setDragFrom(null);
            }}
            onDragEnd={() => setDragFrom(null)}
            className="group/pin relative"
          >
            <button
              type="button"
              data-zem-pin={row.key}
              aria-current={row.key === props.currentKey ? "page" : undefined}
              className={cn(
                "flex h-7 w-full min-w-0 items-center gap-2 rounded-md ps-2 pe-7 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                row.key === props.currentKey
                  ? "bg-accent text-foreground"
                  : "text-foreground/90 hover:bg-accent/60",
              )}
              onClick={() => props.onOpen(row.key)}
            >
              <span
                aria-hidden
                className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[row.tone])}
              />
              <span className="min-w-0 flex-1 truncate">{row.title}</span>
              {row.jumpLabel ? (
                <span className="shrink-0 text-2xs text-muted-foreground tabular-nums group-hover/pin:invisible">
                  {row.jumpLabel}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              aria-label={`Unpin ${row.title}`}
              className="absolute inset-y-0 end-1 my-auto hidden size-5 items-center justify-center rounded text-muted-foreground group-hover/pin:flex hover:bg-background hover:text-foreground focus-visible:flex"
              onClick={() => props.onUnpin(row.key)}
            >
              <PinOffIcon aria-hidden className="size-3" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function toneOf(shell: EnvironmentThreadShell | undefined): ZemPinTone {
  if (!shell) return "idle";
  if (isWaitingOnYou(shell)) return "waiting";
  const status = shell.runtime?.status ?? shell.latestRun?.status;
  if (
    status === "running" ||
    status === "starting" ||
    status === "queued" ||
    status === "preparing" ||
    status === "waiting"
  )
    return "running";
  if (status === "failed") return "failed";
  return "idle";
}

/** Live pinned keys for the active space, for the sidebar's ⌘1–⌘9. Empty while off. */
export function useZemPinnedKeys(known: (key: string) => boolean): string[] {
  const active = useZemActiveSpace();
  const pins = useZemStore((state) => state.spacePins);
  if (active === null || active === ZEM_ALL_SPACE) return [];
  return zemLivePins(pins, active, known);
}

/** The pinned section above the thread list. */
export function ZemPinned(props: {
  readonly pinnedKeys: readonly string[];
  readonly currentKey: string | null;
  readonly jumpLabels: ReadonlyMap<string, string>;
}) {
  const active = useZemActiveSpace();
  const spaces = useZemStore((state) => state.spaces);
  const spacePins = useZemStore((state) => state.spacePins);
  const shells = useQuietThreadShells();
  const open = useOpenThread();
  if (active === null || active === ZEM_ALL_SPACE) return null;
  const space = spaces.find((item) => item.id === active);
  const byKey = new Map<string, EnvironmentThreadShell>();
  for (const shell of shells) {
    byKey.set(scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell);
  }
  const allPins = spacePins[active] ?? [];
  const update = (next: typeof allPins) =>
    useZemStore.getState().update({
      spacePins: { ...useZemStore.getState().spacePins, [active]: next },
    });
  const rows = props.pinnedKeys.map((key) => ({
    key,
    title: byKey.get(key)?.title ?? "Thread",
    tone: toneOf(byKey.get(key)),
    jumpLabel: props.jumpLabels.get(key) ?? null,
  }));
  const current = props.currentKey;
  return (
    <ZemPinnedView
      spaceName={space?.name ?? "Space"}
      rows={rows}
      currentKey={current}
      canPinCurrent={
        current !== null &&
        byKey.has(current) &&
        !allPins.includes(current) &&
        allPins.length < ZEM_MAX_PINS
      }
      onOpen={(key) => {
        const ref = parseScopedThreadKey(key);
        if (ref) open(ref);
      }}
      onUnpin={(key) => update(allPins.filter((item) => item !== key))}
      onMove={(from, to) => {
        const fromKey = props.pinnedKeys[from];
        const toKey = props.pinnedKeys[to];
        if (fromKey === undefined || toKey === undefined) return;
        const moved = zemMovePin(
          { [active]: allPins },
          active,
          allPins.indexOf(fromKey),
          allPins.indexOf(toKey),
        );
        update(moved[active] ?? allPins);
      }}
      onPinCurrent={() => {
        if (current === null) return;
        update(zemTogglePin({ [active]: allPins }, active, current)[active] ?? allPins);
      }}
    />
  );
}
