/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: personal beta features for this fork. Everything here is saved on this device only
 * (localStorage), never in server settings, so the installed T3 Code server never sees a field it
 * does not know. Every flag starts on; a saved choice always wins.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { EMPTY_NOW, type NowState } from "./now";
import { zemProjectSpace } from "./spaces";
import {
  ZEM_DEFAULT_SPACES,
  ZEM_INFRA_SPACE,
  ZEM_DEFAULT_WORK_PATTERNS,
  zemProjectKey,
  type ZemPins,
  type ZemProjectLike,
  type ZemSpace,
} from "./spaceTypes";

export { zemProjectKey, type ZemProjectLike };

export const ZEM_FLAGS = [
  "workdayGuard",
  "sideView",
  "threadTabs",
  "calmThread",
  "chiefOfStaff",
  "cosChat",
  "spaces",
  "projectLogos",
  "threadPulse",
  "stuckThreads",
  "hideUpstream",
  "stage",
  "designMode",
] as const;
export type ZemFlag = (typeof ZEM_FLAGS)[number];

export interface ZemConfig {
  readonly hiddenProjects: readonly string[];
  /** Days (0 = Sunday) when Work threads ask before sending. */
  readonly guardDays: readonly number[];
  readonly guardTimeZone: string;
  readonly boardUrl: string;
  /** Open thread tabs as `environmentId:threadId`. */
  readonly tabs: readonly string[];
  /** Oz Lab server that holds the OpenMausBot pairing; empty means find it automatically. */
  readonly ombBridgeUrl: string;
  /** Sidebar spaces, in switch order (Ctrl+1, Ctrl+2…). */
  readonly spaces: readonly ZemSpace[];
  /** The space on screen, or "all" for the every-space view. */
  readonly activeSpace: string;
  /** Project key → space id, set by hand; wins over the space rules. */
  readonly projectSpaces: Readonly<Record<string, string>>;
  /** Thread key → space id, set by dragging a thread onto a space or "Move to space". */
  readonly threadSpaces: Readonly<Record<string, string>>;
  /**
   * Pins from the first Spaces pass, per space. They are turned into native T3 pins once
   * (pinsMigrated) and then emptied.
   */
  readonly spacePins: ZemPins;
  readonly pinsMigrated: boolean;
  /** The calm sidebar setup (Done folded away) ran once, the first time Spaces was on. */
  readonly spacesIntroduced: boolean;
  /** Status sidebar: what the user has their hands on, by thread key (`environmentId:threadId`). */
  readonly now: NowState;
  /** The first Now was filled from recent writing; after that it only follows the user. */
  readonly nowSeeded: boolean;
  /** Which quiet lines of the status sidebar are open; closed unless set. */
  readonly quietOpen: Readonly<Record<string, boolean>>;
  /** The "Show upstream" switch on the Issues and Pull requests pages, kept across visits. */
  readonly showUpstream: boolean;
  /** GitHub owners that count as yours, comma separated. Empty means the most common owner. */
  readonly githubAccounts: string;
}

export interface ZemState extends ZemConfig {
  readonly flags: Readonly<Record<ZemFlag, boolean>>;
  readonly boardOpen: boolean;
  setFlag: (flag: ZemFlag, on: boolean) => void;
  update: (patch: Partial<ZemConfig>) => void;
  setBoardOpen: (open: boolean) => void;
}

export const ZEM_DEFAULTS: ZemConfig = {
  hiddenProjects: [],
  guardDays: [5, 6],
  guardTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  boardUrl: "",
  tabs: [],
  ombBridgeUrl: "",
  spaces: ZEM_DEFAULT_SPACES,
  activeSpace: "work",
  projectSpaces: {},
  threadSpaces: {},
  spacePins: {},
  pinsMigrated: false,
  spacesIntroduced: false,
  now: EMPTY_NOW,
  nowSeeded: false,
  quietOpen: {},
  showUpstream: false,
  githubAccounts: "",
};

/** Every flag starts on except the ones still waiting for a security review or for Hazem to see them. */
const FLAG_DEFAULTS = Object.fromEntries(
  ZEM_FLAGS.map((flag) => [flag, flag !== "cosChat" && flag !== "stage"]),
) as Record<ZemFlag, boolean>;

/** Saved state from before the Work / Personal groups were replaced by spaces. */
type SavedZem = Partial<ZemState> & {
  workPatterns?: string;
  projectGroups?: Readonly<Record<string, "work" | "personal">>;
};

export function migrateZemConfig(persisted: unknown, version: number): ZemState {
  let saved: SavedZem = { ...(persisted as SavedZem | null) };
  // v1 saved an empty pattern list by default, which put every project in Personal.
  if (version < 2 && (saved.workPatterns ?? "").trim() === "") {
    saved = { ...saved, workPatterns: ZEM_DEFAULT_WORK_PATTERNS };
  }
  if (version < 3) saved = migrateSpacesV3(saved);
  if (version < 4) saved = migrateSpaceColorsV4(saved);
  if (version < 5) saved = migrateInfraSpaceV5(saved);
  // v6: the Kanban and its saved Board links are gone.
  if (version < 6)
    saved = dropRetired(saved, ["kanban", "kanbanBacklog", "kanbanPr"], ["boardLinks"]);
  // v7: the Work / Personal tint and the sidebar filter are gone; spaces took over.
  if (version < 7) {
    saved = dropRetired(
      saved,
      ["projectTint", "sidebarFilter"],
      ["workPatterns", "projectGroups", "filterMode", "presets"],
    );
  }
  // v8: the Jump palette is gone; T3's own command palette does its job.
  if (version < 8) saved = dropRetired(saved, ["jumpPalette"], []);
  // v9: Labels, "Who started it", the Ping and Board buttons and the token and cost hints are gone.
  if (version < 9) {
    saved = dropRetired(
      saved,
      ["threadLabels", "originChip", "pingButtons", "costHints"],
      [
        "threadLabels",
        "labelFilter",
        "pingText",
        "boardText",
        "priceInputPerM",
        "priceOutputPerM",
        "heavyTokens",
      ],
    );
  }
  // v10: the image link previews are gone; messages show images the way stock T3 does.
  if (version < 10) saved = dropRetired(saved, ["imagePreviews"], []);
  // v11: Design mode starts on, once, for everyone who saved it while it started off.
  if (version < 11 && saved.flags?.designMode === false) {
    saved = { ...saved, flags: { ...saved.flags, designMode: true } };
  }
  return saved as ZemState;
}

/** Removes switches and settings of features that no longer exist from saved state. */
function dropRetired(saved: SavedZem, flags: readonly string[], keys: readonly string[]): SavedZem {
  const next: Record<string, unknown> = { ...saved };
  for (const key of keys) delete next[key];
  if (saved.flags) {
    next.flags = Object.fromEntries(
      Object.entries(saved.flags).filter(([k]) => !flags.includes(k)),
    );
  }
  return next as SavedZem;
}

/**
 * v5: an "Infra & bots" space for the home server, Kody, n8n, OpenMausBot and deploy projects,
 * placed before the catch-all so its rules win. Skipped when a space with that id already exists.
 */
function migrateInfraSpaceV5(saved: Partial<ZemState>): Partial<ZemState> {
  if (!saved.spaces || saved.spaces.some((space) => space.id === ZEM_INFRA_SPACE.id)) return saved;
  const spaces = [...saved.spaces];
  const catchAll = spaces.findIndex((space) => space.match.trim() === "");
  spaces.splice(catchAll === -1 ? spaces.length : catchAll, 0, ZEM_INFRA_SPACE);
  return { ...saved, spaces };
}

/**
 * v4: the default Work space moves from purple to blue and Personal from teal to green, matching
 * the tint. Only spaces still on the old default colour change; a colour picked by hand stays.
 */
function migrateSpaceColorsV4(saved: Partial<ZemState>): Partial<ZemState> {
  if (!saved.spaces) return saved;
  const spaces = saved.spaces.map((space): ZemSpace => {
    if (space.id === "work" && space.color === "purple") return { ...space, color: "blue" };
    if (space.id === "personal" && space.color === "teal") return { ...space, color: "green" };
    return space;
  });
  return { ...saved, spaces };
}

/**
 * v3: spaces carry their own rules. A space that followed Work takes the Work patterns and the
 * day-off guard; one that followed Personal becomes the catch-all; Work / Personal choices made
 * by hand become project assignments. Pins are kept and turned into native pins on first load.
 */
function migrateSpacesV3(saved: SavedZem): SavedZem {
  const workPatterns = saved.workPatterns ?? ZEM_DEFAULT_WORK_PATTERNS;
  // Spaces never saved means the old defaults, which followed the Work / Personal groups.
  const oldSpaces =
    saved.spaces ??
    ZEM_DEFAULT_SPACES.filter((space) => space.id === "work" || space.id === "personal").map(
      (space) => ({ ...space, match: space.id }),
    );
  const groupSpace: Partial<Record<"work" | "personal", string>> = {};
  const spaces = oldSpaces.map((space): ZemSpace => {
    const group = space.match.trim().toLowerCase();
    if (group === "work") {
      groupSpace.work ??= space.id;
      return { ...space, match: workPatterns, guard: true };
    }
    if (group === "personal") {
      groupSpace.personal ??= space.id;
      return { ...space, match: "" };
    }
    return space;
  });
  const projectSpaces: Record<string, string> = {};
  for (const [key, group] of Object.entries(saved.projectGroups ?? {})) {
    const space = groupSpace[group];
    if (space) projectSpaces[key] = space;
  }
  return { ...saved, spaces, projectSpaces, threadSpaces: {}, pinsMigrated: false };
}

export const useZemStore = create<ZemState>()(
  persist(
    (set) => ({
      ...ZEM_DEFAULTS,
      flags: FLAG_DEFAULTS,
      boardOpen: false,
      setFlag: (flag, on) => set((state) => ({ flags: { ...state.flags, [flag]: on } })),
      update: (patch) => set(patch),
      setBoardOpen: (open) => set({ boardOpen: open }),
    }),
    {
      name: "zem-lab:v1",
      version: 11,
      migrate: (persisted, version) => migrateZemConfig(persisted, version),
      storage: createJSONStorage(() => localStorage),
      partialize: ({ setFlag: _a, update: _b, setBoardOpen: _c, boardOpen: _d, ...rest }) => rest,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ZemState>;
        return {
          ...current,
          ...saved,
          // A flag added later starts at its default; unknown saved flags are dropped.
          flags: Object.fromEntries(
            ZEM_FLAGS.map((flag) => [flag, saved.flags?.[flag] ?? FLAG_DEFAULTS[flag]]),
          ) as Record<ZemFlag, boolean>,
        };
      },
    },
  ),
);

export function useZemFlag(flag: ZemFlag): boolean {
  return useZemStore((state) => state.flags[flag]);
}

// ── Workday guard ─────────────────────────────────────────────────────────────

export function zemWeekday(now: Date, timeZone: string): { day: number; name: string } {
  let name: string;
  try {
    name = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(now);
  } catch {
    name = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(now);
  }
  const day = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
  ].indexOf(name);
  return { day, name };
}

export function zemIsGuardedDay(now: Date, config: Pick<ZemConfig, "guardDays" | "guardTimeZone">) {
  const { day, name } = zemWeekday(now, config.guardTimeZone);
  return { guarded: config.guardDays.includes(day), dayName: name };
}

/** Whether the day-off guard covers a project: its space's guard switch decides. */
export function zemProjectGuarded(project: ZemProjectLike, state: ZemState): boolean {
  const id = zemProjectSpace(project, state.spaces, state);
  return state.spaces.find((space) => space.id === id)?.guard === true;
}

/** True when the send may go ahead. Reads the store directly so ChatView needs no new state. */
export function zemConfirmSend(project: ZemProjectLike | null | undefined): boolean {
  const state = useZemStore.getState();
  if (!state.flags.workdayGuard || !project) return true;
  if (!zemProjectGuarded(project, state)) return true;
  const { guarded, dayName } = zemIsGuardedDay(new Date(), state);
  if (!guarded) return true;
  return window.confirm(`It's ${dayName}, a day off from work projects. Send this anyway?`);
}
