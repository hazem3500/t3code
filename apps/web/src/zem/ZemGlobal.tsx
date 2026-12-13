/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";

import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { cn } from "../lib/utils";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { ZemKanban, ZemKanbanEntry } from "./ZemKanban";
import { ZemJumpPalette } from "./ZemPalette";
import { ZemSpaceEffects, ZemSpaceHeader, useZemSpaceOf } from "./ZemSpaces";
import { ZEM_ALL_SPACE, zemProjectSpace, zemResolveSpace } from "./spaces";
import { openUrl } from "./ZemThreadChrome";
import {
  useZemFlag,
  useZemStore,
  zemIsImageUrl,
  zemProjectGroup,
  zemAllLabels,
  zemProjectKey,
  type ZemFilterMode,
} from "./store";

import "./zem.css";

const FleetCanvas = lazy(() =>
  import("./fleet/FleetCanvas").then((m) => ({ default: m.FleetCanvas })),
);

/** Global Oz Lab pieces. Mounted once beside the sidebar layout. */
export function ZemGlobal() {
  const fleet = useZemFlag("fleetCanvas");
  return (
    <>
      {fleet ? (
        <Suspense fallback={null}>
          <FleetCanvas />
        </Suspense>
      ) : null}
      <ZemJumpPalette />
      <ZemKanban />
      <ZemSpaceEffects />
    </>
  );
}

// ── Sidebar quick switch ──────────────────────────────────────────────────────

const MODES: ReadonlyArray<{ mode: ZemFilterMode; label: string; dot: string | null }> = [
  { mode: "all", label: "All", dot: null },
  { mode: "work", label: "Work", dot: "bg-blue-500" },
  { mode: "personal", label: "Personal", dot: "bg-emerald-500" },
];

/** Segmented All / Work / Personal switch, styled like T3's own segmented control. */
function ZemFilterSegments(props: {
  value: ZemFilterMode;
  counts: Record<ZemFilterMode, number>;
  onChange: (mode: ZemFilterMode) => void;
}) {
  const index = Math.max(
    0,
    MODES.findIndex((item) => item.mode === props.value),
  );
  const pick = (next: number) => {
    const item = MODES[(next + MODES.length) % MODES.length];
    if (!item) return;
    props.onChange(item.mode);
    // Roving focus follows the selection, like a native radio group.
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-zem-seg="${item.mode}"]`)?.focus(),
    );
  };
  return (
    <div
      role="radiogroup"
      aria-label="Show projects"
      data-zem="filter-seg"
      className="relative grid h-7 w-full grid-cols-3 rounded-lg bg-input/40 p-0.5"
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") pick(index + 1);
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") pick(index - 1);
        else if (event.key === "Home") pick(0);
        else if (event.key === "End") pick(MODES.length - 1);
        else return;
        event.preventDefault();
      }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0.5 rounded-md bg-background shadow-xs/10 transition-[inset-inline-start] duration-200 ease-out motion-reduce:transition-none dark:bg-input/72"
        style={{
          width: `calc((100% - 4px) / ${MODES.length})`,
          insetInlineStart: `calc(2px + ${index} * (100% - 4px) / ${MODES.length})`,
        }}
      />
      {MODES.map(({ mode, label, dot }) => {
        const selected = props.value === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-zem-seg={mode}
            className={cn(
              "relative z-[1] flex min-w-0 items-center justify-center gap-1 rounded-md px-0.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => props.onChange(mode)}
          >
            {dot ? (
              <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", dot)} />
            ) : null}
            <span className="truncate">{label}</span>
            <span className="text-xs text-muted-foreground tabular-nums font-normal">
              {props.counts[mode]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ZemSidebarFilterBar() {
  return (
    <>
      <ZemKanbanEntry />
      <ZemSpaceHeader />
      <ZemSidebarFilters />
    </>
  );
}

/** Select value for "no label" / "no preset"; Base UI needs a non-empty value. */
const ANY = "__any";

function ZemSidebarFilters() {
  const filterOn = useZemFlag("sidebarFilter");
  const spacesOn = useZemFlag("spaces");
  // Spaces replace the All / Work / Personal switch; the label picker stays.
  const enabled = filterOn && !spacesOn;
  const labelsOn = useZemFlag("threadLabels");
  const threadLabels = useZemStore((state) => state.threadLabels);
  const labelFilter = useZemStore((state) => state.labelFilter);
  const allLabels = zemAllLabels(threadLabels);
  const labelSelect =
    labelsOn && (allLabels.length > 0 || labelFilter !== null) ? (
      <Select
        modal={false}
        value={labelFilter ?? ANY}
        items={[
          { value: ANY, label: "Any label" },
          ...allLabels.map((label) => ({ value: label, label: `#${label}` })),
        ]}
        onValueChange={(value: string | null) =>
          useZemStore.getState().update({ labelFilter: !value || value === ANY ? null : value })
        }
      >
        <SelectTrigger
          size="xs"
          aria-label="Show threads with label"
          data-zem="label-filter"
          className="w-auto min-w-0 max-w-32"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false}>
          <SelectItem value={ANY}>Any label</SelectItem>
          {allLabels.map((label) => (
            <SelectItem key={label} value={label}>
              #{label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    ) : null;
  const filterMode = useZemStore((state) => state.filterMode);
  const hidden = useZemStore((state) => state.hiddenProjects);
  const presets = useZemStore((state) => state.presets);
  const update = useZemStore((state) => state.update);
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  const projects = useProjects();
  const navigate = useNavigate();
  if (!enabled) {
    return labelSelect ? (
      <div className="flex items-center gap-1 px-2 pt-1 pb-2">{labelSelect}</div>
    ) : null;
  }
  const activePreset = presets.find(
    (preset) =>
      preset.mode === filterMode &&
      preset.hidden.length === hidden.length &&
      preset.hidden.every((key) => hidden.includes(key)),
  );
  const counts: Record<ZemFilterMode, number> = { all: 0, work: 0, personal: 0 };
  for (const project of projects) {
    if (hidden.includes(zemProjectKey(project))) continue;
    counts.all += 1;
    counts[zemProjectGroup(project, { projectGroups, workPatterns })] += 1;
  }
  const extras = presets.length > 0 || labelSelect !== null || hidden.length > 0;
  const bar = (
    <div data-zem="sidebar-filter" className="flex flex-col gap-1.5 pb-2">
      <ZemFilterSegments
        value={filterMode}
        counts={counts}
        onChange={(mode) => update({ filterMode: mode })}
      />
      {extras ? (
        <div className="flex items-center gap-1 px-2">
          {presets.length > 0 ? (
            <Select
              modal={false}
              value={activePreset?.name ?? ANY}
              items={[
                { value: ANY, label: "Preset…" },
                ...presets.map((preset) => ({ value: preset.name, label: preset.name })),
              ]}
              onValueChange={(value: string | null) => {
                const preset = presets.find((item) => item.name === value);
                if (preset) update({ filterMode: preset.mode, hiddenProjects: [...preset.hidden] });
              }}
            >
              <SelectTrigger size="xs" aria-label="Filter preset" className="w-auto min-w-0 flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup alignItemWithTrigger={false}>
                {presets.map((preset) => (
                  <SelectItem key={preset.name} value={preset.name}>
                    {preset.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {labelSelect}
          {hidden.length > 0 ? (
            <span className="ms-auto text-xs text-muted-foreground">{hidden.length} hidden</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  const groupEmpty = filterMode !== "all" && counts[filterMode] === 0;
  if (!groupEmpty) return bar;
  return (
    <>
      {bar}
      <p data-zem="filter-empty" className="px-3 pb-2 text-xs text-muted-foreground">
        No {filterMode === "work" ? "Work" : "Personal"} projects yet. Set them in{" "}
        <button
          type="button"
          className="underline underline-offset-2 hover:text-foreground"
          onClick={() =>
            void navigate({
              to: "/settings/labs",
              hash: "zem-projects",
              hashScrollIntoView: false,
              state: { settingsTargetHighlight: true },
            })
          }
        >
          Settings → Oz Lab → Projects
        </button>
        .
      </p>
    </>
  );
}

interface ZemFilterThread {
  readonly environmentId: string;
  readonly projectId: string;
  readonly id: string;
}

/**
 * Which threads the sidebar lists: the active space (or the All / Work / Personal filter when
 * Spaces is off), minus hidden projects, narrowed by the label filter. Null when nothing filters.
 */
export function useZemThreadFilter(): ((thread: ZemFilterThread) => boolean) | null {
  const projectFilter = useZemProjectFilter();
  const labelFilter = useZemLabelFilter();
  const spaceFilter = useZemSpaceThreadFilter();
  if (projectFilter === null && labelFilter === null && spaceFilter === null) return null;
  return (thread) =>
    (spaceFilter === null || spaceFilter(thread)) &&
    (projectFilter === null || projectFilter(thread.environmentId, thread.projectId)) &&
    (labelFilter === null || labelFilter(`${thread.environmentId}:${thread.id}`));
}

function useZemSpaceThreadFilter(): ((thread: ZemFilterThread) => boolean) | null {
  const spacesOn = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const spaceOf = useZemSpaceOf();
  if (!spacesOn) return null;
  const space = zemResolveSpace(spaces, activeSpace);
  if (space === ZEM_ALL_SPACE) return null;
  return (thread) => spaceOf(thread) === space;
}

/**
 * Project predicate for the sidebar's projects and threads: hidden projects always; with Spaces
 * on, projects that belong to the active space or hold a thread moved into it; otherwise the
 * All / Work / Personal filter.
 */
export function useZemProjectFilter():
  | ((environmentId: string, projectId: string) => boolean)
  | null {
  const enabled = useZemFlag("sidebarFilter");
  const spacesOn = useZemFlag("spaces");
  const projects = useProjects();
  const shells = useQuietThreadShells();
  const filterMode = useZemStore((state) => state.filterMode);
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const threadSpaces = useZemStore((state) => state.threadSpaces);
  if (spacesOn) {
    const space = zemResolveSpace(spaces, activeSpace);
    if (space === ZEM_ALL_SPACE && hiddenProjects.length === 0) return null;
    const inSpace = new Set<string>();
    if (space !== ZEM_ALL_SPACE) {
      for (const project of projects) {
        if (zemProjectSpace(project, spaces, { projectSpaces }) === space) {
          inSpace.add(zemProjectKey(project));
        }
      }
      for (const shell of shells) {
        if (threadSpaces[`${shell.environmentId}:${shell.id}`] === space) {
          inSpace.add(`${shell.environmentId}:${shell.projectId}`);
        }
      }
    }
    const known = new Set(projects.map((project) => zemProjectKey(project)));
    return (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      if (hiddenProjects.includes(key)) return false;
      // Threads of a project this client does not know yet are judged by the thread filter.
      return space === ZEM_ALL_SPACE || inSpace.has(key) || !known.has(key);
    };
  }
  if (!enabled) return null;
  if (filterMode === "all" && hiddenProjects.length === 0) return null;
  const config = { filterMode, hiddenProjects, projectGroups, workPatterns };
  const visible = new Map<string, boolean>();
  for (const project of projects) {
    const key = zemProjectKey(project);
    visible.set(
      key,
      !hiddenProjects.includes(key) &&
        (filterMode === "all" || zemProjectGroup(project, config) === filterMode),
    );
  }
  return (environmentId, projectId) => visible.get(`${environmentId}:${projectId}`) ?? true;
}

/** Sidebar predicate on thread keys for the label filter: null when off or unset. */
export function useZemLabelFilter(): ((threadKey: string) => boolean) | null {
  const enabled = useZemFlag("threadLabels");
  const labelFilter = useZemStore((state) => state.labelFilter);
  const threadLabels = useZemStore((state) => state.threadLabels);
  if (!enabled || labelFilter === null) return null;
  return (threadKey) => threadLabels[threadKey]?.includes(labelFilter) ?? false;
}

/** Tint key for a sidebar row: null while the tint flag is off. */
export function useZemProjectKind(
  project: Parameters<typeof zemProjectGroup>[0] | null,
): "work" | "personal" | null {
  const enabled = useZemFlag("projectTint");
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  if (!enabled || !project) return null;
  return zemProjectGroup(project, { projectGroups, workPatterns });
}

// ── Image thumbnails in messages ──────────────────────────────────────────────

export function ZemImageThumb({ href }: { href: string | undefined }) {
  const enabled = useZemFlag("imagePreviews");
  const [failed, setFailed] = useState(false);
  if (!enabled || failed || !zemIsImageUrl(href)) return null;
  return (
    <span data-zem="image-thumb" className="mt-1.5 mb-1 block">
      <img
        src={href}
        alt=""
        className="block max-h-56 max-w-full sm:max-w-sm cursor-zoom-in rounded-lg border border-border object-cover"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onClick={(event) => {
          event.preventDefault();
          openUrl(href);
        }}
      />
    </span>
  );
}
