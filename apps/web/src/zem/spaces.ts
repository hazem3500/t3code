/**
 * Oz Lab spaces: Arc-style sidebar spaces. Pure helpers; the store keeps the list, the active
 * space and each space's pinned threads. A space either follows the Work / Personal grouping
 * (patterns and per-project overrides in Projects) or its own patterns.
 */
import { parseZemPatterns, zemProjectGroup, zemProjectKey } from "./store";
import type { ZemConfig, ZemGroup, ZemProjectLike } from "./store";
import type { ZemPins, ZemSpace } from "./spaceTypes";

/** The hidden view that shows every project. Reached with Ctrl+0 (Alt+0 off Mac). */
export const ZEM_ALL_SPACE = "all";

type SpaceConfig = Pick<ZemConfig, "projectGroups" | "workPatterns">;

function groupOf(match: string): ZemGroup | null {
  const value = match.trim().toLowerCase();
  return value === "work" || value === "personal" ? value : null;
}

function matchesPatterns(project: ZemProjectLike, raw: string): boolean {
  const patterns = parseZemPatterns(raw);
  if (patterns.length === 0) return false;
  const haystack = [
    project.workspaceRoot,
    project.title,
    project.repositoryIdentity?.canonicalKey ?? "",
    project.repositoryIdentity?.name ?? "",
  ]
    .join("\n")
    .toLowerCase();
  return patterns.some((pattern) => haystack.includes(pattern));
}

/**
 * The space a project lives in: a space with its own patterns wins (first match), then the
 * space that follows the project's Work / Personal group, then the first space.
 */
export function zemProjectSpace(
  project: ZemProjectLike,
  spaces: readonly ZemSpace[],
  config: SpaceConfig,
): string | null {
  if (spaces.length === 0) return null;
  const explicit = config.projectGroups[zemProjectKey(project)];
  for (const space of spaces) {
    if (groupOf(space.match) === null && matchesPatterns(project, space.match) && !explicit) {
      return space.id;
    }
  }
  const group = zemProjectGroup(project, config);
  const byGroup = spaces.find((space) => groupOf(space.match) === group);
  return (byGroup ?? spaces[0])!.id;
}

/** The space a switch lands on: by number (1-based), or the next / previous one, wrapping. */
export function zemStepSpace(
  spaces: readonly ZemSpace[],
  active: string,
  step: 1 | -1,
): string | null {
  if (spaces.length === 0) return null;
  const index = spaces.findIndex((space) => space.id === active);
  if (index === -1) return spaces[0]!.id;
  return spaces[(index + step + spaces.length) % spaces.length]!.id;
}

/** The active space, falling back to the first one when it was removed. */
export function zemResolveSpace(spaces: readonly ZemSpace[], active: string): string {
  if (active === ZEM_ALL_SPACE) return ZEM_ALL_SPACE;
  return spaces.some((space) => space.id === active) ? active : (spaces[0]?.id ?? ZEM_ALL_SPACE);
}

/** The Work / Personal mode the Kanban and older filters should follow for a space. */
export function zemSpaceFilterMode(
  spaces: readonly ZemSpace[],
  active: string,
): "all" | ZemGroup {
  const space = spaces.find((item) => item.id === active);
  return space ? (groupOf(space.match) ?? "all") : "all";
}

export interface ZemThreadLike {
  readonly environmentId: string;
  readonly projectId: string;
}

/** How many of the given threads sit in each space. */
export function zemCountBySpace<T extends ZemThreadLike>(
  threads: readonly T[],
  projects: readonly ZemProjectLike[],
  spaces: readonly ZemSpace[],
  config: SpaceConfig,
): Record<string, number> {
  const spaceByProject = new Map<string, string | null>();
  for (const project of projects) {
    spaceByProject.set(zemProjectKey(project), zemProjectSpace(project, spaces, config));
  }
  const counts: Record<string, number> = Object.fromEntries(spaces.map((space) => [space.id, 0]));
  for (const thread of threads) {
    const space = spaceByProject.get(`${thread.environmentId}:${thread.projectId}`);
    if (space != null && space in counts) counts[space] = (counts[space] ?? 0) + 1;
  }
  return counts;
}

// ── Pins ──────────────────────────────────────────────────────────────────────

export const ZEM_MAX_PINS = 9;

/** Pin or unpin a thread in a space. A space holds at most nine pins (⌘1–⌘9). */
export function zemTogglePin(pins: ZemPins, space: string, threadKey: string): ZemPins {
  const list = pins[space] ?? [];
  if (list.includes(threadKey)) {
    return { ...pins, [space]: list.filter((key) => key !== threadKey) };
  }
  if (list.length >= ZEM_MAX_PINS) return pins;
  return { ...pins, [space]: [...list, threadKey] };
}

/** Move a pin to another position in its space (drag to reorder). */
export function zemMovePin(pins: ZemPins, space: string, from: number, to: number): ZemPins {
  const list = [...(pins[space] ?? [])];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return pins;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved!);
  return { ...pins, [space]: list };
}

/** Pins that still point at a listed thread, in order. Gone threads drop out quietly. */
export function zemLivePins(pins: ZemPins, space: string, known: (key: string) => boolean) {
  return (pins[space] ?? []).filter(known);
}
