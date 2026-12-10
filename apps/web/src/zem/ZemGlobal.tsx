/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { ExternalLinkIcon, KanbanSquareIcon, XIcon } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { cn, isMacPlatform } from "../lib/utils";
import { useProjects } from "../state/entities";
import { ZemJumpPalette } from "./ZemPalette";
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

/** Global Oz Lab pieces. Mounted once beside the sidebar layout. */
export function ZemGlobal() {
  return (
    <>
      <ZemBoardDrawer />
      <ZemJumpPalette />
    </>
  );
}

/** Board drawer and its shortcut. */
function ZemBoardDrawer() {
  const enabled = useZemFlag("boardPanel");
  const open = useZemStore((state) => state.boardOpen);
  const setOpen = useZemStore((state) => state.setBoardOpen);
  const boardUrl = useZemStore((state) => state.boardUrl);
  const [reloadKey, setReloadKey] = useState(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the Board shortcut while mounted
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.shiftKey && event.code === "KeyB") {
        event.preventDefault();
        setOpen(!useZemStore.getState().boardOpen);
      } else if (event.key === "Escape" && useZemStore.getState().boardOpen) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, setOpen]);

  if (!enabled || !open) return null;
  return (
    <aside
      data-zem="board-drawer"
      aria-label="Board"
      className="fixed top-0 right-0 bottom-0 z-50 flex w-[min(440px,100vw)] flex-col border-s border-border bg-background shadow-2xl"
    >
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-sm">
        <KanbanSquareIcon className="size-4" />
        <span className="font-medium">Board</span>
        <span className="truncate text-muted-foreground text-xs">{boardUrl}</span>
        <span className="flex-1" />
        <button
          type="button"
          className="rounded px-1.5 py-1 text-xs hover:bg-accent"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          Reload
        </button>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-accent"
          onClick={() => openUrl(boardUrl)}
        >
          <ExternalLinkIcon className="size-3" /> Own window
        </button>
        <button
          type="button"
          aria-label="Close the Board"
          className="rounded p-1 hover:bg-accent"
          onClick={() => setOpen(false)}
        >
          <XIcon className="size-4" />
        </button>
      </div>
      <p className="border-b border-border bg-muted/40 px-3 py-1.5 text-2xs text-muted-foreground">
        Blank or a sign-in error? The Board's sign-in may refuse to load inside the app. Use{" "}
        <button type="button" className="underline" onClick={() => openUrl(boardUrl)}>
          Own window
        </button>{" "}
        instead.
      </p>
      {boardUrl.trim() === "" ? (
        <p className="p-4 text-sm text-muted-foreground">
          Set your board's address in Settings → Labs → Oz Lab → Board URL.
        </p>
      ) : (
        // oxlint-disable-next-line react/iframe-missing-sandbox -- cross-origin Board needs its own scripts and cookies to sign in
        <iframe
          key={reloadKey}
          title="Board"
          src={boardUrl}
          className="min-h-0 w-full flex-1 bg-background"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      )}
    </aside>
  );
}

// ── Sidebar quick switch ──────────────────────────────────────────────────────

const MODES: ReadonlyArray<{ mode: ZemFilterMode; label: string }> = [
  { mode: "all", label: "All" },
  { mode: "work", label: "Work" },
  { mode: "personal", label: "Personal" },
];

export function ZemSidebarFilterBar() {
  const enabled = useZemFlag("sidebarFilter");
  const labelsOn = useZemFlag("threadLabels");
  const threadLabels = useZemStore((state) => state.threadLabels);
  const labelFilter = useZemStore((state) => state.labelFilter);
  const allLabels = zemAllLabels(threadLabels);
  const labelSelect =
    labelsOn && (allLabels.length > 0 || labelFilter !== null) ? (
      <select
        aria-label="Show threads with label"
        data-zem="label-filter"
        className="h-6 min-w-0 max-w-28 rounded-md border border-border bg-transparent px-1 text-xs"
        value={labelFilter ?? ""}
        onChange={(event) =>
          useZemStore.getState().update({ labelFilter: event.target.value || null })
        }
      >
        <option value="">Any label</option>
        {allLabels.map((label) => (
          <option key={label} value={label}>
            #{label}
          </option>
        ))}
      </select>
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
  const bar = (
    <div data-zem="sidebar-filter" className="flex items-center gap-1 px-2 pt-1 pb-2">
      <div
        role="radiogroup"
        aria-label="Show projects"
        className="flex rounded-md border border-border p-0.5"
      >
        {MODES.map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={filterMode === mode}
            className={cn(
              "rounded px-2 py-0.5 text-xs",
              filterMode === mode
                ? "bg-accent font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
            onClick={() => update({ filterMode: mode })}
          >
            {label}
          </button>
        ))}
      </div>
      {presets.length > 0 ? (
        <select
          aria-label="Filter preset"
          className="h-6 min-w-0 flex-1 rounded-md border border-border bg-transparent px-1 text-xs"
          value={activePreset?.name ?? ""}
          onChange={(event) => {
            const preset = presets.find((item) => item.name === event.target.value);
            if (preset) update({ filterMode: preset.mode, hiddenProjects: [...preset.hidden] });
          }}
        >
          <option value="">Preset…</option>
          {presets.map((preset) => (
            <option key={preset.name} value={preset.name}>
              {preset.name}
            </option>
          ))}
        </select>
      ) : null}
      {labelSelect}
      {hidden.length > 0 ? (
        <span className="ms-auto text-2xs text-muted-foreground">{hidden.length} hidden</span>
      ) : null}
    </div>
  );
  const groupEmpty =
    filterMode !== "all" &&
    !projects.some(
      (project) =>
        !hidden.includes(zemProjectKey(project)) &&
        zemProjectGroup(project, { projectGroups, workPatterns }) === filterMode,
    );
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

/** Sidebar predicate: null while the filter flag is off. */
export function useZemProjectFilter():
  | ((environmentId: string, projectId: string) => boolean)
  | null {
  const enabled = useZemFlag("sidebarFilter");
  const projects = useProjects();
  const filterMode = useZemStore((state) => state.filterMode);
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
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
