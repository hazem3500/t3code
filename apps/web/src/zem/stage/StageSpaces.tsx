/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: spaces (Work, Infra, Personal, or All) scope Home and the thread list. The rail
 * holds the switch on a computer, Home's top on a phone. Same spaces, keys and colours as the
 * Spaces switch in Labs; with Spaces off, Stage shows everything.
 */
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { LayoutGridIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useQuietThreadShells } from "../../state/entities";
import { ZEM_ALL_SPACE } from "../spaces";
import { useZemFlag, useZemStore } from "../store";
import { isWaitingOnYou } from "../threadLinks";
import { useZemActiveSpace, useZemSpaceOf, zemSpaceKeys, zemSwitchSpace } from "../ZemSpaces";
import { ZemSpaceIconView } from "../ZemSpacesV2";

/** The active space (null with Spaces off) and whether a thread belongs on screen. */
export function useStageSpace() {
  const active = useZemActiveSpace();
  const spaceOf = useZemSpaceOf();
  const spaces = useZemStore((state) => state.spaces);
  const space = spaces.find((item) => item.id === active) ?? null;
  const inSpace = (thread: EnvironmentThreadShell) =>
    active === null ||
    active === ZEM_ALL_SPACE ||
    spaceOf(thread, scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))) === active;
  return { active, space, inSpace };
}

function useSpaceEntries() {
  const spaces = useZemStore((state) => state.spaces);
  const shells = useQuietThreadShells();
  const spaceOf = useZemSpaceOf();
  const keys = zemSpaceKeys(useZemFlag("threadTabs"));
  const waiting = new Map<string, number>();
  for (const shell of shells) {
    if (!isWaitingOnYou(shell)) continue;
    const id = spaceOf(shell, scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)));
    if (id) waiting.set(id, (waiting.get(id) ?? 0) + 1);
  }
  return [
    { id: ZEM_ALL_SPACE, name: "All", icon: null, color: null, waits: 0 },
    ...spaces.map((space) => ({
      id: space.id,
      name: space.name,
      icon: space.icon,
      color: space.color,
      waits: waiting.get(space.id) ?? 0,
    })),
  ].map((entry, index) => ({ ...entry, keyLabel: keys.jump(index) }));
}

const tint = (color: string | null) =>
  (color ? { "--zs-space": `var(--zem-color-${color})` } : {}) as CSSProperties;

/** The rail's switch: All, then each space, the active one lit in its colour. */
export function StageSpaceRail() {
  const active = useZemActiveSpace();
  const entries = useSpaceEntries();
  if (active === null) return null;
  return (
    <div className="zs-rail-spaces" role="tablist" aria-label="Spaces" aria-orientation="vertical">
      {entries.map((entry) => (
        <SharedTooltipTrigger
          key={entry.id}
          side="right"
          label={`${entry.name}${entry.waits ? ` · ${entry.waits} waiting on you` : ""} (${entry.keyLabel})`}
          render={
            <button
              type="button"
              role="tab"
              className="zs-space-button"
              aria-label={entry.name}
              aria-selected={entry.id === active}
              style={tint(entry.color)}
              onClick={() => zemSwitchSpace(entry.id)}
            />
          }
        >
          {entry.icon ? (
            <ZemSpaceIconView icon={entry.icon} className="size-4 text-sm" />
          ) : (
            <LayoutGridIcon className="size-4" aria-hidden />
          )}
          {entry.waits > 0 && entry.id !== active ? <i aria-hidden /> : null}
        </SharedTooltipTrigger>
      ))}
    </div>
  );
}

/** Home's switch on a phone, where there is no rail: icons, with the active space named. */
export function StageSpaceTabs() {
  const active = useZemActiveSpace();
  const entries = useSpaceEntries();
  if (active === null) return null;
  return (
    <div className="zs-space-tabs" role="tablist" aria-label="Spaces">
      {entries.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={entry.id === active}
          aria-label={entry.name}
          style={tint(entry.color)}
          onClick={() => zemSwitchSpace(entry.id)}
        >
          {entry.icon ? (
            <ZemSpaceIconView icon={entry.icon} className="size-4 text-sm" />
          ) : (
            <LayoutGridIcon className="size-4" aria-hidden />
          )}
          <span>{entry.name}</span>
          {entry.waits > 0 && entry.id !== active ? <i aria-hidden /> : null}
        </button>
      ))}
    </div>
  );
}
