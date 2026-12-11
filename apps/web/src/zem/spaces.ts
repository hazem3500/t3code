/**
 * Oz Lab spaces: Arc-style sidebar spaces you make yourself. Pure helpers; the store keeps the
 * list, the active space and the per-project and per-thread assignments.
 *
 * Where a thread lives: its own assignment (dragged onto a space, or "Move to space"), else its
 * project's space. Where a project lives: its own assignment, else the first space whose match
 * rules hit its folder, repo or title, else the default space.
 */
import type { ZemPins, ZemProjectLike, ZemSpace, ZemSpaceColor } from "./spaceTypes";
import { ZEM_SPACE_COLORS, parseZemPatterns, zemProjectKey } from "./spaceTypes";

/** The view that shows every space. Reached from the switcher, Ctrl+0 (Alt+Shift+0 off Mac). */
export const ZEM_ALL_SPACE = "all";

export interface ZemAssignments {
  /** Project key (`environmentId:projectId`) → space id. */
  readonly projectSpaces: Readonly<Record<string, string>>;
  /** Thread key (`environmentId:threadId`) → space id; wins over the project. */
  readonly threadSpaces: Readonly<Record<string, string>>;
}

/** The space's rules as lowercase tokens. */
export function zemSpaceRules(space: Pick<ZemSpace, "match">): string[] {
  return parseZemPatterns(space.match);
}

export function zemMatchesRules(project: ZemProjectLike, rules: readonly string[]): boolean {
  if (rules.length === 0) return false;
  const haystack = [
    project.workspaceRoot,
    project.title,
    project.repositoryIdentity?.canonicalKey ?? "",
    project.repositoryIdentity?.owner ?? "",
    project.repositoryIdentity?.name ?? "",
  ]
    .join("\n")
    .toLowerCase();
  return rules.some((rule) => haystack.includes(rule));
}

/** Where unmatched projects and the threads of a deleted space go: the first space with no rules. */
export function zemDefaultSpace(spaces: readonly ZemSpace[], except?: string): ZemSpace | null {
  const rest = spaces.filter((space) => space.id !== except);
  return rest.find((space) => zemSpaceRules(space).length === 0) ?? rest[0] ?? null;
}

/** The space a project's rules put it in, ignoring any assignment by hand. */
export function zemRuleSpace(project: ZemProjectLike, spaces: readonly ZemSpace[]): string | null {
  for (const space of spaces) {
    if (zemMatchesRules(project, zemSpaceRules(space))) return space.id;
  }
  return zemDefaultSpace(spaces)?.id ?? null;
}

export function zemProjectSpace(
  project: ZemProjectLike,
  spaces: readonly ZemSpace[],
  assignments: Pick<ZemAssignments, "projectSpaces">,
): string | null {
  const explicit = assignments.projectSpaces[zemProjectKey(project)];
  if (explicit && spaces.some((space) => space.id === explicit)) return explicit;
  return zemRuleSpace(project, spaces);
}

/** A resolver for many threads at once: project spaces are worked out once each. */
export function zemSpaceResolver(
  projects: readonly ZemProjectLike[],
  spaces: readonly ZemSpace[],
  assignments: ZemAssignments,
): (thread: ZemThreadLike & { readonly id?: string }, threadKey?: string) => string | null {
  const byProject = new Map<string, string | null>();
  for (const project of projects) {
    byProject.set(zemProjectKey(project), zemProjectSpace(project, spaces, assignments));
  }
  const ids = new Set(spaces.map((space) => space.id));
  const fallback = zemDefaultSpace(spaces)?.id ?? null;
  return (thread, threadKey) => {
    const key = threadKey ?? (thread.id ? `${thread.environmentId}:${thread.id}` : null);
    const own = key ? assignments.threadSpaces[key] : undefined;
    if (own && ids.has(own)) return own;
    const projectKey = `${thread.environmentId}:${thread.projectId}`;
    return byProject.has(projectKey) ? byProject.get(projectKey)! : fallback;
  };
}

/** The space a switch lands on: the next / previous one, wrapping. All steps into the first. */
export function zemStepSpace(
  spaces: readonly ZemSpace[],
  active: string,
  step: 1 | -1,
): string | null {
  if (spaces.length === 0) return null;
  const index = spaces.findIndex((space) => space.id === active);
  if (index === -1) return step === 1 ? spaces[0]!.id : spaces[spaces.length - 1]!.id;
  return spaces[(index + step + spaces.length) % spaces.length]!.id;
}

/** The active space, falling back to the first one when it was removed. */
export function zemResolveSpace(spaces: readonly ZemSpace[], active: string): string {
  if (active === ZEM_ALL_SPACE) return ZEM_ALL_SPACE;
  return spaces.some((space) => space.id === active) ? active : (spaces[0]?.id ?? ZEM_ALL_SPACE);
}

export interface ZemThreadLike {
  readonly environmentId: string;
  readonly projectId: string;
}

/** How many of the given threads sit in each space. */
export function zemCountBySpace<T extends ZemThreadLike & { readonly id?: string }>(
  threads: readonly T[],
  projects: readonly ZemProjectLike[],
  spaces: readonly ZemSpace[],
  assignments: ZemAssignments,
): Record<string, number> {
  const spaceOf = zemSpaceResolver(projects, spaces, assignments);
  const counts: Record<string, number> = Object.fromEntries(spaces.map((space) => [space.id, 0]));
  for (const thread of threads) {
    const space = spaceOf(thread);
    if (space != null && space in counts) counts[space] = (counts[space] ?? 0) + 1;
  }
  return counts;
}

// ── Editing spaces ────────────────────────────────────────────────────────────

/** A short id from the name that no other space uses. */
export function zemNewSpaceId(name: string, spaces: readonly ZemSpace[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "space";
  const taken = new Set([...spaces.map((space) => space.id), ZEM_ALL_SPACE]);
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) index += 1;
  return `${base}-${index}`;
}

/** The first theme no space uses yet, so a new space looks different by default. */
export function zemNextSpaceColor(spaces: readonly ZemSpace[]): ZemSpaceColor {
  const used = new Set(spaces.map((space) => space.color));
  return ZEM_SPACE_COLORS.find((color) => !used.has(color)) ?? ZEM_SPACE_COLORS[0];
}

export function zemMoveSpace(spaces: readonly ZemSpace[], from: number, to: number): ZemSpace[] {
  const list = [...spaces];
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved!);
  return list;
}

export interface ZemSpaceState extends ZemAssignments {
  readonly spaces: readonly ZemSpace[];
  readonly activeSpace: string;
}

/**
 * Remove a space. Nothing else is deleted: hand assignments that pointed at it go away, so its
 * projects and threads land in the default space, and the view moves there if it was on screen.
 * The last space cannot be removed.
 */
export function zemDeleteSpace(state: ZemSpaceState, id: string): ZemSpaceState {
  if (state.spaces.length <= 1 || !state.spaces.some((space) => space.id === id)) return state;
  const fallback = zemDefaultSpace(state.spaces, id)!;
  const keep = (map: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(map).filter(([, space]) => space !== id));
  return {
    spaces: state.spaces.filter((space) => space.id !== id),
    activeSpace: state.activeSpace === id ? fallback.id : state.activeSpace,
    projectSpaces: keep(state.projectSpaces),
    threadSpaces: keep(state.threadSpaces),
  };
}

/** Add or remove one rule token on a space. */
export function zemSetSpaceRules(space: ZemSpace, rules: readonly string[]): ZemSpace {
  const unique = [...new Set(rules.map((rule) => rule.trim().toLowerCase()).filter(Boolean))];
  return { ...space, match: unique.join(", ") };
}

// ── Older per-space pins ──────────────────────────────────────────────────────

/** Every thread the first Spaces pass pinned, oldest space first. They become native T3 pins. */
export function zemLegacyPinnedThreads(pins: ZemPins): string[] {
  return [...new Set(Object.values(pins).flat())];
}
