/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: personal beta features for this fork. Everything here is saved on this device only
 * (localStorage), never in server settings, so the installed T3 Code server never sees a field it
 * does not know. Every flag starts off.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { ZEM_DEFAULT_SPACES, type ZemPins, type ZemSpace } from "./spaceTypes";

export const ZEM_FLAGS = [
  "projectTint",
  "workdayGuard",
  "boardPanel",
  "originChip",
  "pingButtons",
  "imagePreviews",
  "costHints",
  "sidebarFilter",
  "threadTabs",
  "jumpPalette",
  "threadLabels",
  "kanban",
  "chiefOfStaff",
  "spaces",
] as const;
export type ZemFlag = (typeof ZEM_FLAGS)[number];

export type ZemGroup = "work" | "personal";
export type ZemFilterMode = "all" | ZemGroup;

export interface ZemFilterPreset {
  readonly name: string;
  readonly mode: ZemFilterMode;
  readonly hidden: readonly string[];
}

export interface ZemConfig {
  /** Comma or newline separated. A project whose folder, repo or title contains one is Work. */
  readonly workPatterns: string;
  /** Explicit group per project key (`environmentId:projectId`); wins over the patterns. */
  readonly projectGroups: Readonly<Record<string, ZemGroup>>;
  readonly hiddenProjects: readonly string[];
  readonly filterMode: ZemFilterMode;
  readonly presets: readonly ZemFilterPreset[];
  /** Days (0 = Sunday) when Work threads ask before sending. */
  readonly guardDays: readonly number[];
  readonly guardTimeZone: string;
  readonly boardUrl: string;
  readonly pingText: string;
  readonly boardText: string;
  /** Optional prices in USD per million tokens; empty means tokens only. */
  readonly priceInputPerM: number | null;
  readonly priceOutputPerM: number | null;
  readonly heavyTokens: number;
  /** Open thread tabs as `environmentId:threadId`. */
  readonly tabs: readonly string[];
  /** Free-form labels per thread key (`environmentId:threadId`). */
  readonly threadLabels: Readonly<Record<string, readonly string[]>>;
  /** Sidebar shows only threads with this label; null shows all. */
  readonly labelFilter: string | null;
  /** Board card links seen on threads (`environmentId:threadId` → URL), newest last. */
  readonly boardLinks: Readonly<Record<string, string>>;
  /** Oz Lab server that holds the OpenMausBot pairing; empty means find it automatically. */
  readonly ombBridgeUrl: string;
  /** Sidebar spaces, in switch order (Ctrl+1, Ctrl+2…). */
  readonly spaces: readonly ZemSpace[];
  /** The space on screen, or "all" for the hidden every-project view. */
  readonly activeSpace: string;
  /** Pinned thread keys per space id, in ⌘1–⌘9 order. */
  readonly spacePins: ZemPins;
}

export interface ZemState extends ZemConfig {
  readonly flags: Readonly<Record<ZemFlag, boolean>>;
  readonly boardOpen: boolean;
  readonly kanbanOpen: boolean;
  setFlag: (flag: ZemFlag, on: boolean) => void;
  update: (patch: Partial<ZemConfig>) => void;
  setBoardOpen: (open: boolean) => void;
  setKanbanOpen: (open: boolean) => void;
  rememberBoardLink: (threadKey: string, url: string) => void;
}

/** Matched against folder, repo and title; edit it in Settings → Labs → Oz Lab → Projects. */
export const ZEM_DEFAULT_WORK_PATTERNS = "toggl";

export const ZEM_DEFAULTS: ZemConfig = {
  workPatterns: ZEM_DEFAULT_WORK_PATTERNS,
  projectGroups: {},
  hiddenProjects: [],
  filterMode: "all",
  presets: [],
  guardDays: [5, 6],
  guardTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  boardUrl: "",
  pingText: "When you finish, ping me with a one-line summary and the PR link.",
  boardText:
    "If you need a decision from me, put it on my board instead of waiting here for an answer.",
  priceInputPerM: null,
  priceOutputPerM: null,
  heavyTokens: 5_000_000,
  tabs: [],
  threadLabels: {},
  labelFilter: null,
  boardLinks: {},
  ombBridgeUrl: "",
  spaces: ZEM_DEFAULT_SPACES,
  activeSpace: "work",
  spacePins: {},
};

/** Kept small: the newest links win. */
const BOARD_LINKS_MAX = 300;

const ALL_OFF = Object.fromEntries(ZEM_FLAGS.map((flag) => [flag, false])) as Record<
  ZemFlag,
  boolean
>;

export function migrateZemConfig(persisted: unknown, version: number): ZemState {
  const saved = { ...(persisted as Partial<ZemState> | null) };
  if (version < 2 && (saved.workPatterns ?? "").trim() === "") {
    return { ...saved, workPatterns: ZEM_DEFAULT_WORK_PATTERNS } as ZemState;
  }
  return saved as ZemState;
}

export const useZemStore = create<ZemState>()(
  persist(
    (set) => ({
      ...ZEM_DEFAULTS,
      flags: ALL_OFF,
      boardOpen: false,
      kanbanOpen: false,
      setFlag: (flag, on) => set((state) => ({ flags: { ...state.flags, [flag]: on } })),
      update: (patch) => set(patch),
      setBoardOpen: (open) => set({ boardOpen: open }),
      setKanbanOpen: (open) => set({ kanbanOpen: open }),
      rememberBoardLink: (threadKey, url) =>
        set((state) => {
          if (state.boardLinks[threadKey] === url) return state;
          const { [threadKey]: _old, ...rest } = state.boardLinks;
          const entries = Object.entries({ ...rest, [threadKey]: url });
          return { boardLinks: Object.fromEntries(entries.slice(-BOARD_LINKS_MAX)) };
        }),
    }),
    {
      name: "zem-lab:v1",
      version: 2,
      // v1 saved an empty pattern list by default, which put every project in Personal.
      migrate: (persisted, version) => migrateZemConfig(persisted, version),
      storage: createJSONStorage(() => localStorage),
      partialize: ({
        setFlag: _a,
        update: _b,
        setBoardOpen: _c,
        boardOpen: _d,
        setKanbanOpen: _e,
        kanbanOpen: _f,
        rememberBoardLink: _g,
        ...rest
      }) => rest,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ZemState>;
        return {
          ...current,
          ...saved,
          // A flag added later starts off; unknown saved flags are dropped.
          flags: Object.fromEntries(
            ZEM_FLAGS.map((flag) => [flag, saved.flags?.[flag] === true]),
          ) as Record<ZemFlag, boolean>,
        };
      },
    },
  ),
);

export function useZemFlag(flag: ZemFlag): boolean {
  return useZemStore((state) => state.flags[flag]);
}

// ── Projects: Work or Personal ────────────────────────────────────────────────

export interface ZemProjectLike {
  readonly id: string;
  readonly environmentId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity?:
    | {
        readonly canonicalKey?: string | undefined;
        readonly owner?: string | undefined;
        readonly name?: string | undefined;
      }
    | null
    | undefined;
}

export function zemProjectKey(project: Pick<ZemProjectLike, "environmentId" | "id">): string {
  return `${project.environmentId}:${project.id}`;
}

export function parseZemPatterns(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((pattern) => pattern.trim().toLowerCase())
    .filter((pattern) => pattern.length > 0);
}

export function zemProjectGroup(
  project: ZemProjectLike,
  config: Pick<ZemConfig, "projectGroups" | "workPatterns">,
): ZemGroup {
  const explicit = config.projectGroups[zemProjectKey(project)];
  if (explicit) return explicit;
  const patterns = parseZemPatterns(config.workPatterns);
  if (patterns.length === 0) return "personal";
  const haystack = [
    project.workspaceRoot,
    project.title,
    project.repositoryIdentity?.canonicalKey ?? "",
    project.repositoryIdentity?.owner ?? "",
    project.repositoryIdentity?.name ?? "",
  ]
    .join("\n")
    .toLowerCase();
  return patterns.some((pattern) => haystack.includes(pattern)) ? "work" : "personal";
}

export function zemProjectVisible(
  project: ZemProjectLike,
  config: Pick<ZemConfig, "projectGroups" | "workPatterns" | "hiddenProjects" | "filterMode">,
): boolean {
  if (config.hiddenProjects.includes(zemProjectKey(project))) return false;
  if (config.filterMode === "all") return true;
  return zemProjectGroup(project, config) === config.filterMode;
}

export function zemAllLabels(labels: Readonly<Record<string, readonly string[]>>): string[] {
  return [...new Set(Object.values(labels).flat())].sort((a, b) => a.localeCompare(b));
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

/** True when the send may go ahead. Reads the store directly so ChatView needs no new state. */
export function zemConfirmSend(project: ZemProjectLike | null | undefined): boolean {
  const state = useZemStore.getState();
  if (!state.flags.workdayGuard || !project) return true;
  if (zemProjectGroup(project, state) !== "work") return true;
  const { guarded, dayName } = zemIsGuardedDay(new Date(), state);
  if (!guarded) return true;
  return window.confirm(`It's ${dayName}, a day off from work projects. Send this anyway?`);
}

// ── Tokens and cost ───────────────────────────────────────────────────────────

export interface ZemTokenTotals {
  readonly input: number;
  readonly output: number;
  readonly cached: number;
  readonly turns: number;
}

interface TurnLike {
  readonly turnTokenUsage?:
    | {
        readonly inputTokens?: number | undefined;
        readonly outputTokens?: number | undefined;
        readonly cachedInputTokens?: number | undefined;
      }
    | null
    | undefined;
  readonly tokenUsage?:
    | {
        readonly inputTokens?: number | undefined;
        readonly outputTokens?: number | undefined;
        readonly cachedInputTokens?: number | undefined;
      }
    | null
    | undefined;
}

export function zemSumTokens(turns: readonly TurnLike[]): ZemTokenTotals {
  let input = 0;
  let output = 0;
  let cached = 0;
  let counted = 0;
  for (const turn of turns) {
    const usage = turn.turnTokenUsage ?? turn.tokenUsage;
    if (!usage) continue;
    counted += 1;
    input += usage.inputTokens ?? 0;
    output += usage.outputTokens ?? 0;
    cached += usage.cachedInputTokens ?? 0;
  }
  return { input, output, cached, turns: counted };
}

export function zemCostUsd(
  totals: ZemTokenTotals,
  config: Pick<ZemConfig, "priceInputPerM" | "priceOutputPerM">,
): number | null {
  if (config.priceInputPerM === null || config.priceOutputPerM === null) return null;
  return (
    (totals.input / 1_000_000) * config.priceInputPerM +
    (totals.output / 1_000_000) * config.priceOutputPerM
  );
}

export function zemCompact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

// ── Origin of a thread ────────────────────────────────────────────────────────

export interface ZemOrigin {
  readonly label: string;
  readonly boardLink: string | null;
  readonly senderThreadId: string | null;
}

interface FirstMessageLike {
  readonly text: string;
  readonly createdBy?: string;
  readonly creationSource?: string;
  readonly senderThreadId?: string | undefined;
  readonly linkedSender?: { readonly title: string } | undefined;
}

export function zemDetectOrigin(
  message: FirstMessageLike | null | undefined,
  boardUrl: string,
): ZemOrigin | null {
  if (!message) return null;
  const text = message.text.slice(0, 4000);
  let boardLink: string | null = null;
  try {
    const host = new URL(boardUrl).host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = text.match(new RegExp(`https?://${host}/[^\\s)\\]>"']*`, "i"));
    boardLink = match ? match[0] : null;
  } catch {
    boardLink = null;
  }
  const from = text.match(/\[from ([^\]\n]{1,40})\]/i)?.[1];
  const via = text.match(/\(via ([^)\n]{1,40})\)/i)?.[1];
  const handedBy = text.match(
    /^(?:from|handed off by|assigned by|sent by)\s+@?([\w .-]{2,40})[:\n]/im,
  )?.[1];
  let label: string | null = null;
  if (message.linkedSender) label = message.linkedSender.title;
  else if (from) label = from.trim();
  else if (via) label = via.trim();
  else if (handedBy) label = handedBy.trim();
  else if (message.senderThreadId) label = "another thread";
  else if (message.createdBy === "agent" || message.creationSource === "mcp") label = "an agent";
  if (label === null && boardLink === null) return null;
  return {
    label: label ?? "the Board",
    boardLink,
    senderThreadId: message.senderThreadId ?? null,
  };
}

// ── Images ────────────────────────────────────────────────────────────────────

export function zemIsImageUrl(href: string | undefined | null): href is string {
  if (!href || !/^https?:\/\//i.test(href)) return false;
  try {
    const { pathname, hostname } = new URL(href);
    if (/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(pathname)) return true;
    // GitHub attachment links carry no extension.
    return hostname === "github.com" && pathname.includes("/user-attachments/assets/");
  } catch {
    return false;
  }
}
