/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban: every thread in the current space, in columns by live state. A read-only view:
 * cards open their thread, and nothing is moved or stored. The Board stays the only to-do list,
 * so a card that waits on you only links its Board card.
 */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  BotIcon,
  CheckCircle2Icon,
  CircleDotIcon,
  ExternalLinkIcon,
  HandIcon,
  KanbanSquareIcon,
  LoaderCircleIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { ProjectFavicon } from "../components/ProjectFavicon";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { cn, isMacPlatform } from "../lib/utils";
import { useProjects, useThreadShells } from "../state/entities";
import {
  ZEM_KANBAN_COLUMNS,
  zemBuildKanban,
  zemFindBoardLink,
  zemRelativeTime,
  type ZemKanbanCard,
  type ZemKanbanColumnId,
  type ZemKanbanPr,
} from "./kanban";
import { useOpenThread, openUrl } from "./ZemThreadChrome";
import { zemOpenInTab } from "./ZemTitleTabs";
import { useZemSpaceOf, zemSwitchSpace } from "./ZemSpaces";
import { ZEM_ALL_SPACE, zemResolveSpace } from "./spaces";
import {
  useZemFlag,
  useZemStore,
  zemProjectGroup,
  zemProjectKey,
  type ZemFilterMode,
} from "./store";

export function zemToggleKanban(open?: boolean): void {
  const state = useZemStore.getState();
  if (!state.flags.kanban) return;
  state.setKanbanOpen(open ?? !state.kanbanOpen);
}

/** Mod+Alt+K toggles the Kanban; Esc closes it. */
function useKanbanShortcut(enabled: boolean, open: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the Kanban shortcut
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.altKey && !event.shiftKey && event.code === "KeyK") {
        event.preventDefault();
        zemToggleKanban();
      } else if (open && event.key === "Escape" && !event.defaultPrevented) {
        const target = event.target as HTMLElement | null;
        if (target?.closest("[role=dialog],[role=menu]")) return;
        event.preventDefault();
        zemToggleKanban(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled, open]);
}

/** The main area to cover; falls back to the whole window. */
const noSubscribe = () => () => {};
const insetHost = () => document.querySelector<HTMLElement>('main[data-slot="sidebar-inset"]');
const noHost = () => null;
function useInsetHost(): HTMLElement | null {
  return useSyncExternalStore(noSubscribe, insetHost, noHost);
}

/** A clock that ticks each minute, for relative times and the Done window. */
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- interval timer for relative times
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function ZemKanban() {
  const enabled = useZemFlag("kanban");
  const open = useZemStore((state) => state.kanbanOpen) && enabled;
  useKanbanShortcut(enabled, open);
  if (!open) return null;
  return <ZemKanbanPortal />;
}

function ZemKanbanPortal() {
  const host = useInsetHost();
  const view = <ZemKanbanView floating={host === null} />;
  return host ? createPortal(view, host) : view;
}

const SPACES: ReadonlyArray<{ mode: ZemFilterMode; label: string; dot: string | null }> = [
  { mode: "all", label: "All", dot: null },
  { mode: "work", label: "Work", dot: "bg-blue-500" },
  { mode: "personal", label: "Personal", dot: "bg-emerald-500" },
];

interface KanbanScopeOption {
  readonly id: string;
  readonly label: string;
  readonly dot: string | null;
  readonly color: string | null;
}

/**
 * What the Kanban shows: with Spaces on, the active space (or All), switched together with the
 * sidebar; otherwise the All / Work / Personal filter. Hidden projects never show.
 */
function useKanbanScope() {
  const spacesOn = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const filterMode = useZemStore((state) => state.filterMode);
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  const projects = useProjects();
  const spaceOf = useZemSpaceOf();
  const byKey = new Map(projects.map((project) => [zemProjectKey(project), project]));
  if (spacesOn) {
    const active = zemResolveSpace(spaces, activeSpace);
    const options: KanbanScopeOption[] = [
      { id: ZEM_ALL_SPACE, label: "All", dot: null, color: null },
      ...spaces.map((space) => ({
        id: space.id,
        label: space.name,
        dot: null,
        color: space.color,
      })),
    ];
    return {
      options,
      value: active,
      pick: zemSwitchSpace,
      includes: (thread: { environmentId: string; projectId: string; id: string }) =>
        !hiddenProjects.includes(`${thread.environmentId}:${thread.projectId}`) &&
        (active === ZEM_ALL_SPACE || spaceOf(thread) === active),
    };
  }
  const options: KanbanScopeOption[] = SPACES.map((item) => ({
    id: item.mode,
    label: item.label,
    dot: item.dot,
    color: null,
  }));
  return {
    options,
    value: filterMode as string,
    pick: (id: string) => useZemStore.getState().update({ filterMode: id as ZemFilterMode }),
    includes: (thread: { environmentId: string; projectId: string; id: string }) => {
      const key = `${thread.environmentId}:${thread.projectId}`;
      if (hiddenProjects.includes(key)) return false;
      const project = byKey.get(key);
      return (
        filterMode === "all" ||
        !project ||
        zemProjectGroup(project, { projectGroups, workPatterns }) === filterMode
      );
    },
  };
}

function ZemKanbanView({ floating }: { floating: boolean }) {
  const threads = useThreadShells();
  const projects = useProjects();
  const scope = useKanbanScope();
  const projectGroups = useZemStore((state) => state.projectGroups);
  const workPatterns = useZemStore((state) => state.workPatterns);
  const boardUrl = useZemStore((state) => state.boardUrl);
  const tint = useZemFlag("projectTint");
  const [query, setQuery] = useState("");
  const now = useMinuteClock();

  const projectByKey = new Map(projects.map((project) => [zemProjectKey(project), project]));
  const config = { projectGroups, workPatterns };
  const needle = query.trim().toLowerCase();
  const board = zemBuildKanban(threads, now, (thread) => {
    if (!scope.includes(thread)) return false;
    const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
    if (!needle) return true;
    return `${thread.title} ${project?.title ?? ""}`.toLowerCase().includes(needle);
  });
  const total = ZEM_KANBAN_COLUMNS.reduce((sum, column) => sum + board[column.id].length, 0);

  return (
    <div
      data-zem="kanban"
      role="region"
      aria-label="Kanban"
      className={cn(
        "z-50 flex min-h-0 flex-col bg-background text-foreground",
        floating ? "fixed inset-0" : "absolute inset-0 rounded-[inherit]",
      )}
    >
      <WorkspacePageHeader electron={isElectron} className="border-b border-border/60">
        <KanbanSquareIcon className="size-4 text-muted-foreground" />
        <span className="text-sm font-medium">Kanban</span>
        <span className="text-xs tabular-nums text-muted-foreground">{total} threads</span>
        <div
          role="radiogroup"
          aria-label="Space"
          className="ms-2 flex items-center rounded-lg bg-muted/40 p-0.5"
        >
          {scope.options.map(({ id, label, dot, color }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={scope.value === id}
              data-zem-kanban-space={id}
              onClick={() => scope.pick(id)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs text-muted-foreground",
                scope.value === id && "bg-background text-foreground shadow-xs/10 dark:bg-input/72",
              )}
            >
              {dot ? <span aria-hidden className={cn("size-1.5 rounded-full", dot)} /> : null}
              {color ? (
                <span
                  aria-hidden
                  data-zem="space-dot-tag"
                  style={{ "--zem-c": `var(--zem-color-${color})` } as CSSProperties}
                  className="size-1.5 rounded-full"
                />
              ) : null}
              {label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex items-center gap-2">
          <label className="flex h-7 w-52 items-center gap-2 rounded-md border border-border/70 px-2 text-muted-foreground">
            <SearchIcon className="size-3.5 shrink-0" />
            <input
              aria-label="Filter threads"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter threads…"
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/60"
            />
          </label>
          {boardUrl.trim() ? (
            <button
              type="button"
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
              onClick={() => openUrl(boardUrl.trim())}
              aria-label="Open the Board, where your decisions live"
            >
              <ExternalLinkIcon className="size-3" /> Board
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Close Kanban (Esc)"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => zemToggleKanban(false)}
          >
            <XIcon className="size-4" />
          </button>
        </div>
      </WorkspacePageHeader>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-4" aria-label="Kanban columns">
        {ZEM_KANBAN_COLUMNS.map((column) => {
          const cards = board[column.id];
          return (
            <section
              key={column.id}
              aria-label={`${column.title}, ${cards.length}`}
              data-zem-kanban-column={column.id}
              className="flex min-w-[250px] flex-1 flex-col rounded-xl border border-border/60 bg-muted/10"
            >
              <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/50 px-3">
                <ColumnIcon column={column.id} />
                <h2 className="text-sm font-medium">{column.title}</h2>
                <span className="rounded-full bg-muted/70 px-1.5 text-xs tabular-nums text-muted-foreground">
                  {cards.length}
                </span>
              </div>
              <div className="min-h-20 flex-1 space-y-2 overflow-y-auto p-2">
                {cards.length === 0 ? (
                  <p className="px-1 py-3 text-xs text-muted-foreground/70">{column.hint}.</p>
                ) : (
                  cards.map((card) => (
                    <KanbanCard
                      key={card.key}
                      card={card}
                      now={now}
                      project={projectByKey.get(
                        `${card.thread.environmentId}:${card.thread.projectId}`,
                      )}
                      group={tint ? groupOf(card, projectByKey, config) : null}
                    />
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function groupOf(
  card: ZemKanbanCard,
  projectByKey: ReadonlyMap<string, ReturnType<typeof useProjects>[number]>,
  config: Parameters<typeof zemProjectGroup>[1],
): "work" | "personal" | null {
  const project = projectByKey.get(`${card.thread.environmentId}:${card.thread.projectId}`);
  return project ? zemProjectGroup(project, config) : null;
}

function ColumnIcon({ column }: { column: ZemKanbanColumnId }) {
  switch (column) {
    case "working":
      return <LoaderCircleIcon className="size-4 text-success motion-safe:animate-spin" />;
    case "waiting":
      return <HandIcon className="size-4 text-warning" />;
    case "review":
      return <PullRequestGlyph.pullRequest className="size-4 text-info" />;
    case "done":
      return <CheckCircle2Icon className="size-4 text-muted-foreground" />;
  }
}

function KanbanCard(props: {
  card: ZemKanbanCard;
  now: Date;
  project: ReturnType<typeof useProjects>[number] | undefined;
  group: "work" | "personal" | null;
}) {
  const { card, project } = props;
  const openThread = useOpenThread();
  const boardUrl = useZemStore((state) => state.boardUrl);
  const remembered = useZemStore((state) => state.boardLinks[card.key]);
  const boardLink =
    card.column === "waiting"
      ? (zemFindBoardLink(card.thread.source?.latestVisibleMessage?.text, boardUrl) ??
        remembered ??
        null)
      : null;
  const ref = scopeThreadRef(card.thread.environmentId, card.thread.id) as ScopedThreadRef;
  const open = (event: React.MouseEvent) => {
    const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
    if (mod && useZemStore.getState().flags.threadTabs) zemOpenInTab(ref);
    openThread(ref);
    zemToggleKanban(false);
  };
  return (
    <article
      data-zem-kanban-card={card.key}
      className={cn(
        "group relative rounded-lg border border-border/70 bg-card p-2.5 shadow-xs/5 transition-colors hover:border-border hover:bg-accent/40",
        props.group === "work" && "border-s-2 border-s-info/70",
        props.group === "personal" && "border-s-2 border-s-success/70",
      )}
    >
      <button
        type="button"
        onClick={open}
        aria-label={`Open ${card.thread.title}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
      />
      <div className="pointer-events-none relative flex items-center gap-1.5 text-2xs text-muted-foreground">
        {project ? <ProjectFavicon project={project} className="size-3.5" defer /> : null}
        <span className="min-w-0 truncate">{project?.title ?? "Project"}</span>
        <span className="ms-auto shrink-0 tabular-nums">
          {zemRelativeTime(card.sortAt, props.now)}
        </span>
      </div>
      <h3 className="pointer-events-none relative mt-1 line-clamp-2 text-sm leading-snug font-medium">
        {card.thread.title || "Untitled thread"}
      </h3>
      <p className="pointer-events-none relative mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ReasonDot column={card.column} />
        {card.reason}
      </p>
      {card.pr || card.workers > 0 || boardLink ? (
        <div className="pointer-events-none relative mt-2 flex flex-wrap items-center gap-1">
          {card.pr ? <PrChip pr={card.pr} /> : null}
          {card.workers > 0 ? (
            <CardChip name="workers" tone="active">
              <BotIcon className="size-3" />
              {card.workers} {card.workers === 1 ? "worker" : "workers"}
            </CardChip>
          ) : null}
          {boardLink ? (
            <CardChip
              name="board"
              tone="warn"
              label={`Open the Board decision (read-only): ${boardLink}`}
              onClick={() => openUrl(boardLink)}
            >
              <KanbanSquareIcon className="size-3" />
              Board decision
              <ExternalLinkIcon className="size-2.5" />
            </CardChip>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function ReasonDot({ column }: { column: ZemKanbanColumnId }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        column === "working" && "bg-success motion-safe:animate-pulse",
        column === "waiting" && "bg-warning",
        column === "review" && "bg-info",
        column === "done" && "bg-muted-foreground/40",
      )}
    />
  );
}

function PrChip({ pr }: { pr: ZemKanbanPr }) {
  const Icon =
    pr.state === "merged"
      ? PullRequestGlyph.merged
      : pr.state === "closed"
        ? PullRequestGlyph.closed
        : pr.isDraft
          ? PullRequestGlyph.draft
          : pr.state === null
            ? CircleDotIcon
            : PullRequestGlyph.pullRequest;
  const state =
    pr.state === null ? "linked" : pr.isDraft && pr.state === "open" ? "draft" : pr.state;
  const checks =
    pr.checks === "passing"
      ? "✓"
      : pr.checks === "failing"
        ? "✗"
        : pr.checks === "pending"
          ? "…"
          : null;
  return (
    <CardChip
      name="pr"
      tone={pr.checks === "failing" ? "bad" : pr.state === "open" ? "info" : "default"}
      label={`Open pull request #${pr.number}`}
      onClick={() => openUrl(pr.url)}
    >
      <Icon className="size-3" />#{pr.number} {state}
      {checks ? <span aria-label={`checks ${pr.checks}`}>{checks}</span> : null}
    </CardChip>
  );
}

function CardChip(props: {
  children: ReactNode;
  name: string;
  tone?: "default" | "info" | "warn" | "active" | "bad";
  label?: string;
  onClick?: () => void;
}) {
  const className = cn(
    "pointer-events-auto inline-flex h-5 items-center gap-1 rounded-full border px-1.5 text-2xs leading-none",
    props.tone === "info" && "border-info/40 bg-info/10 text-info-foreground",
    props.tone === "warn" && "border-warning/40 bg-warning/10 text-warning-foreground",
    props.tone === "active" && "border-success/50 bg-success/10 text-success-foreground",
    props.tone === "bad" && "border-destructive/40 bg-destructive/10 text-destructive-foreground",
    (props.tone ?? "default") === "default" && "border-border bg-background text-muted-foreground",
    props.onClick && "cursor-pointer hover:brightness-110",
  );
  return props.onClick ? (
    <button
      type="button"
      data-zem-kanban-chip={props.name}
      aria-label={props.label}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        props.onClick?.();
      }}
    >
      {props.children}
    </button>
  ) : (
    <span data-zem-kanban-chip={props.name} className={className}>
      {props.children}
    </span>
  );
}

/** Sidebar entry above the space switch: opens the Kanban with live counts for the space. */
export function ZemKanbanEntry() {
  const enabled = useZemFlag("kanban");
  const open = useZemStore((state) => state.kanbanOpen);
  if (!enabled) return null;
  return <ZemKanbanEntryButton open={open} />;
}

function ZemKanbanEntryButton({ open }: { open: boolean }) {
  const threads = useThreadShells();
  const scope = useKanbanScope();
  const now = useMinuteClock();
  const board = zemBuildKanban(threads, now, scope.includes);
  const counts = { working: board.working.length, waiting: board.waiting.length };
  const shortcut = isMacPlatform(navigator.platform) ? "⌘⌥K" : "Ctrl+Alt+K";
  return (
    <button
      type="button"
      data-zem="kanban-entry"
      aria-pressed={open}
      aria-label={`Kanban (${shortcut}): ${counts.working} working, ${counts.waiting} waiting on you`}
      onClick={() => zemToggleKanban()}
      className={cn(
        "mb-1.5 flex h-7 w-full items-center gap-2 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground",
        open && "bg-accent text-foreground",
      )}
    >
      <KanbanSquareIcon className="size-3.5 shrink-0" />
      <span className="font-medium">Kanban</span>
      <span className="ms-auto flex items-center gap-2 tabular-nums">
        {counts.working > 0 ? (
          <span className="flex items-center gap-1">
            <ReasonDot column="working" />
            {counts.working}
          </span>
        ) : null}
        {counts.waiting > 0 ? (
          <span className="flex items-center gap-1">
            <ReasonDot column="waiting" />
            {counts.waiting}
          </span>
        ) : null}
      </span>
    </button>
  );
}
