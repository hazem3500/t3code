/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban: every thread in the current space, in columns by live state. A read-only view:
 * cards open their thread, and nothing is moved or stored. The Board stays the only to-do list,
 * so a card that waits on you only links its Board card.
 */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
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
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { ProjectFavicon } from "../components/ProjectFavicon";
import type { Project } from "../types";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { cn, isMacPlatform } from "../lib/utils";
import { useProjects } from "../state/entities";
import { useThreadShells } from "./threadShells";
import {
  ZEM_KANBAN_COLUMNS,
  zemBuildKanban,
  zemFindBoardLink,
  zemKanbanIsRunning,
  zemRelativeTime,
  type ZemKanbanCard,
  type ZemKanbanColumnId,
  type ZemKanbanPr,
} from "./kanban";
import { zemAreaMatches, zemBacklogDedupe, zemBacklogFilter, zemBacklogInScope } from "./backlog";
import { ZemKanbanBacklogColumn, useZemBacklog } from "./ZemKanbanBacklog";
import { zemKanbanMove } from "./kanbanKeys";
import { ZemKanbanPrBlock } from "./ZemKanbanPr";
import { useOpenThread, openUrl } from "./ZemThreadChrome";
import { zemOpenInTab } from "./ZemTitleTabs";
import { useZemSpaceOf, zemSwitchSpace } from "./ZemSpaces";
import { ZEM_ALL_SPACE, zemProjectSpace, zemResolveSpace } from "./spaces";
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
  const next = open ?? !state.kanbanOpen;
  useZemStore.setState(next ? { kanbanOpen: true, boardAppOpen: false } : { kanbanOpen: false });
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

const CARD_OPEN = "[data-zem-kanban-open]";

/** Arrow keys walk the cards like a grid; Enter opens the one in focus. */
function onColumnsKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target as HTMLElement;
  if (!target.matches(CARD_OPEN)) return;
  const columns = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-zem-kanban-column]"),
  ].map((column) => [...column.querySelectorAll<HTMLElement>(CARD_OPEN)]);
  const column = columns.findIndex((cards) => cards.includes(target));
  if (column < 0) return;
  const next = zemKanbanMove(
    columns.map((cards) => cards.length),
    { column, row: columns[column]!.indexOf(target) },
    event.key,
  );
  if (!next) return;
  event.preventDefault();
  const card = columns[next.column]![next.row]!;
  card.focus();
  card.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** On a wide screen the first card that needs you takes focus, so arrows work at once. */
function focusFirstCard(columns: HTMLElement) {
  if (!window.matchMedia("(min-width: 640px)").matches) return;
  for (const id of ["waiting", "working", "review", "done"]) {
    const card = columns.querySelector<HTMLElement>(
      `[data-zem-kanban-column="${id}"] ${CARD_OPEN}`,
    );
    if (card) {
      card.focus({ preventScroll: true });
      return;
    }
  }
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- flags <html> so CSS hides the thread's fixed panel toggles, which would paint over the Kanban header
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.zemKanbanOpen = "";
    return () => {
      delete root.dataset.zemKanbanOpen;
    };
  }, []);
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
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const projects = useProjects();
  const spaceOf = useZemSpaceOf();
  const byKey = new Map(projects.map((project) => [zemProjectKey(project), project]));
  const shown = (project: Project) => !hiddenProjects.includes(zemProjectKey(project));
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
    const current = options.find((option) => option.id === active);
    return {
      options,
      value: active,
      all: active === ZEM_ALL_SPACE,
      pick: zemSwitchSpace,
      includes: (thread: { environmentId: string; projectId: string; id: string }) =>
        !hiddenProjects.includes(`${thread.environmentId}:${thread.projectId}`) &&
        (active === ZEM_ALL_SPACE || spaceOf(thread) === active),
      includesProject: (project: Project) =>
        shown(project) &&
        (active === ZEM_ALL_SPACE ||
          zemProjectSpace(project, spaces, { projectSpaces }) === active),
      includesArea: (area: string) => current !== undefined && zemAreaMatches(area, current),
    };
  }
  const options: KanbanScopeOption[] = SPACES.map((item) => ({
    id: item.mode,
    label: item.label,
    dot: item.dot,
    color: null,
  }));
  const includesProject = (project: Project) =>
    shown(project) &&
    (filterMode === "all" ||
      zemProjectGroup(project, { projectGroups, workPatterns }) === filterMode);
  const current = options.find((option) => option.id === filterMode);
  return {
    options,
    value: filterMode as string,
    all: filterMode === "all",
    pick: (id: string) => useZemStore.getState().update({ filterMode: id as ZemFilterMode }),
    includes: (thread: { environmentId: string; projectId: string; id: string }) => {
      const key = `${thread.environmentId}:${thread.projectId}`;
      if (hiddenProjects.includes(key)) return false;
      const project = byKey.get(key);
      return !project || includesProject(project);
    },
    includesProject,
    includesArea: (area: string) => current !== undefined && zemAreaMatches(area, current),
  };
}

function ZemKanbanView({ floating }: { floating: boolean }) {
  const threads = useThreadShells();
  const projects = useProjects();
  const scope = useKanbanScope();
  const boardUrl = useZemStore((state) => state.boardUrl);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const now = useMinuteClock();

  const projectByKey = new Map(projects.map((project) => [zemProjectKey(project), project]));
  const needle = query.trim().toLowerCase();
  const board = zemBuildKanban(threads, now, (thread) => {
    if (!scope.includes(thread)) return false;
    const project = projectByKey.get(`${thread.environmentId}:${thread.projectId}`);
    if (!needle) return true;
    return `${thread.title} ${project?.title ?? ""}`.toLowerCase().includes(needle);
  });
  const backlogOn = useZemFlag("kanbanBacklog");
  const backlog = useZemBacklog(backlogOn);
  const backlogCards =
    backlog.status === "ready"
      ? zemBacklogFilter(
          zemBacklogInScope(zemBacklogDedupe(backlog.cards, threads), projects, scope),
          needle,
        )
      : [];
  const total =
    ZEM_KANBAN_COLUMNS.reduce((sum, column) => sum + board[column.id].length, 0) +
    (backlogOn && backlog.status !== "ready" ? 1 : backlogCards.length);
  const allSpaces = scope.options[0]?.id ?? null;
  const scopeLabel = scope.options.find((option) => option.id === scope.value)?.label ?? "";
  const close = () => zemToggleKanban(false);
  // On a phone the Backlog sits off to the left: open on Working, one swipe away from it.
  const landed = useRef(false);
  const landOnWorking = (node: HTMLDivElement | null) => {
    if (!node || landed.current) return;
    landed.current = true;
    if (!searchOpen) focusFirstCard(node);
    if (!backlogOn) return;
    if (!window.matchMedia("(max-width: 639px)").matches) return;
    const working = node.querySelector<HTMLElement>('[data-zem-kanban-column="working"]');
    if (working) {
      node.scrollLeft +=
        working.getBoundingClientRect().left - node.getBoundingClientRect().left - 16;
    }
  };

  return (
    <div
      data-zem="kanban"
      role="region"
      aria-label="Kanban"
      className={cn(
        "z-50 flex min-h-0 flex-col overflow-hidden bg-background text-foreground",
        floating ? "fixed inset-0" : "absolute inset-0 rounded-[inherit]",
      )}
    >
      <WorkspacePageHeader
        electron={isElectron}
        className="gap-2 border-b border-border/60 sm:gap-3"
      >
        <KanbanSquareIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
        <h1 className="shrink-0 text-sm font-medium">Kanban</h1>
        <div
          role="radiogroup"
          aria-label="Space"
          className={cn(
            "hidden min-w-0 items-center overflow-x-auto rounded-lg bg-muted/40 p-0.5 [scrollbar-width:none] sm:ms-2 sm:flex",
          )}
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
                "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs text-muted-foreground sm:h-6",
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
        {/* A phone has no room for every space: one picker instead of a strip that overflows. */}
        <Select
          modal={false}
          value={scope.value}
          items={scope.options.map(({ id, label }) => ({ value: id, label }))}
          onValueChange={(value: string | null) => {
            if (value) scope.pick(value);
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label="Space"
            data-zem="kanban-space-select"
            className={cn("w-auto min-w-0 sm:hidden", searchOpen && "hidden")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {scope.options.map(({ id, label }) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <label
            className={cn(
              "h-8 w-44 items-center gap-2 rounded-md border border-border/70 px-2 text-muted-foreground sm:flex sm:h-7 sm:w-52",
              searchOpen ? "flex" : "hidden",
            )}
          >
            <SearchIcon className="size-3.5 shrink-0" />
            <input
              aria-label="Filter threads"
              value={query}
              autoFocus={searchOpen}
              onChange={(event) => setQuery(event.target.value)}
              onBlur={() => {
                if (query.trim() === "") setSearchOpen(false);
              }}
              placeholder="Filter threads…"
              className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground sm:text-xs"
            />
          </label>
          {searchOpen ? null : (
            <Button
              variant="ghost-muted"
              size="icon"
              className="size-11 sm:hidden"
              aria-label="Filter threads"
              data-zem="kanban-search"
              onClick={() => setSearchOpen(true)}
            >
              <SearchIcon />
            </Button>
          )}
          {boardUrl.trim() ? (
            <Button
              variant="ghost-muted"
              size="xs"
              className="hidden sm:inline-flex"
              onClick={() => openUrl(boardUrl.trim())}
              aria-label="Open the Board, where your decisions live"
            >
              <ExternalLinkIcon /> Board
            </Button>
          ) : null}
          <Button
            variant="ghost-muted"
            size="icon"
            data-zem="kanban-close"
            aria-label="Close Kanban (Esc)"
            className="size-11 sm:size-8"
            onClick={close}
          >
            <XIcon />
          </Button>
        </div>
      </WorkspacePageHeader>
      {total === 0 ? (
        <KanbanEmpty
          filtered={needle !== ""}
          scopeLabel={scope.value === allSpaces ? null : scopeLabel}
          onClearFilter={() => {
            setQuery("");
            setSearchOpen(false);
          }}
          onShowAll={allSpaces ? () => scope.pick(allSpaces) : null}
        />
      ) : (
        <div
          ref={landOnWorking}
          className="flex min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto overscroll-x-contain p-4 sm:snap-none"
          aria-label="Kanban columns"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
          onKeyDown={onColumnsKeyDown}
        >
          {backlogOn ? (
            <ZemKanbanBacklogColumn
              state={backlog}
              cards={backlogCards}
              scopeLabel={scope.all ? null : scopeLabel}
              onStarted={close}
            />
          ) : null}
          {ZEM_KANBAN_COLUMNS.map((column) => {
            const cards = board[column.id];
            const running = cards.some(zemKanbanIsRunning);
            return (
              <section
                key={column.id}
                aria-label={`${column.title}, ${cards.length}`}
                data-zem-kanban-column={column.id}
                className="flex w-[85vw] shrink-0 snap-start flex-col rounded-xl border border-border/60 bg-muted/10 sm:w-auto sm:min-w-56 sm:flex-1 sm:shrink"
              >
                <SharedTooltipTrigger
                  render={
                    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/50 px-3" />
                  }
                  label={column.hint}
                  side="bottom"
                >
                  <ColumnIcon column={column.id} running={running} />
                  <h2 className="text-sm font-medium">{column.title}</h2>
                  <span className="rounded-full bg-muted/70 px-1.5 text-xs tabular-nums text-muted-foreground">
                    {cards.length}
                  </span>
                </SharedTooltipTrigger>
                <div className="min-h-20 flex-1 space-y-2 overflow-y-auto p-2">
                  {cards.length === 0 ? (
                    <p
                      data-zem="kanban-column-empty"
                      className="px-1 py-3 text-xs text-muted-foreground"
                    >
                      {column.empty}
                    </p>
                  ) : (
                    cards.map((card) => (
                      <KanbanCard
                        key={card.key}
                        card={card}
                        now={now}
                        project={projectByKey.get(
                          `${card.thread.environmentId}:${card.thread.projectId}`,
                        )}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** One calm empty state for the whole board, with a way forward instead of four empty columns. */
function KanbanEmpty(props: {
  filtered: boolean;
  scopeLabel: string | null;
  onClearFilter: () => void;
  onShowAll: (() => void) | null;
}) {
  const title = props.filtered
    ? "No thread matches"
    : props.scopeLabel
      ? `Nothing in ${props.scopeLabel} this week`
      : "No threads this week";
  const description = props.filtered
    ? "Try another word, or clear the filter."
    : props.scopeLabel
      ? "Threads in your other spaces are still here."
      : "Start a thread and it shows up here.";
  return (
    <Empty className="flex-1" data-zem="kanban-empty">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex justify-center gap-2">
          {props.filtered ? (
            <Button size="sm" onClick={props.onClearFilter}>
              Clear filter
            </Button>
          ) : props.scopeLabel && props.onShowAll ? (
            <Button size="sm" data-zem="kanban-show-all" onClick={props.onShowAll}>
              Show all spaces
            </Button>
          ) : null}
        </div>
      </EmptyContent>
    </Empty>
  );
}

function ColumnIcon({ column, running }: { column: ZemKanbanColumnId; running: boolean }) {
  switch (column) {
    case "working":
      // Moves only while an agent really runs; a static icon otherwise (no always-on animation).
      return running ? (
        <LoaderCircleIcon
          data-zem="kanban-working-spinner"
          className="size-4 text-success motion-safe:animate-spin"
        />
      ) : (
        <CircleDotIcon className="size-4 text-muted-foreground" />
      );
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
  // With the flag on, an open PR shows inside the card and its statuses replace the reason line.
  const prInline = useZemFlag("kanbanPr");
  const inlinePr = prInline && card.pr?.state === "open" ? card.pr : null;
  const open = (event: React.MouseEvent) => {
    const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
    if (mod && useZemStore.getState().flags.threadTabs) zemOpenInTab(ref);
    openThread(ref);
    zemToggleKanban(false);
  };
  return (
    <article
      data-zem-kanban-card={card.key}
      className="group relative rounded-lg border border-border/70 bg-card p-2.5 shadow-xs/5 transition-colors hover:border-border hover:bg-accent/40"
    >
      <button
        type="button"
        data-zem-kanban-open=""
        onClick={open}
        aria-label={`Open ${card.thread.title}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-2 focus-visible:outline-ring"
      />
      <div className="pointer-events-none relative flex items-center gap-1.5 text-xs text-muted-foreground">
        {project ? <ProjectFavicon project={project} className="size-3.5" defer /> : null}
        <span className="min-w-0 truncate">{project?.title ?? "Project"}</span>
        <span className="ms-auto shrink-0 tabular-nums">
          {zemRelativeTime(card.sortAt, props.now)}
        </span>
      </div>
      <h3 className="pointer-events-none relative mt-1 line-clamp-2 text-sm leading-snug font-medium">
        {card.thread.title || "Untitled thread"}
      </h3>
      {inlinePr && card.column === "review" ? null : (
        <p
          data-zem="kanban-reason"
          className={cn(
            "pointer-events-none relative mt-1 text-xs",
            card.pr?.checks === "failing" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {card.reason}
        </p>
      )}
      {inlinePr ? (
        <ZemKanbanPrBlock
          pr={inlinePr}
          threadRef={ref}
          threadTitle={card.thread.title}
          onOpened={() => {
            openThread(ref);
            zemToggleKanban(false);
          }}
        />
      ) : null}
      {(card.pr && !inlinePr) || card.workers > 0 || boardLink ? (
        <div className="pointer-events-none relative mt-2 flex flex-wrap items-center gap-1">
          {card.pr && !inlinePr ? <PrChip pr={card.pr} /> : null}
          {card.workers > 0 ? (
            <CardChip name="workers">
              <BotIcon className="size-3" />
              {card.workers} {card.workers === 1 ? "worker" : "workers"}
            </CardChip>
          ) : null}
          {boardLink ? (
            <CardChip
              name="board"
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

/** The PR number with its state glyph. The reason line already says the state in words. */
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
  const checks = pr.checks ? `, checks ${pr.checks}` : "";
  const label = `Open pull request #${pr.number} (${state}${checks})`;
  return (
    <CardChip name="pr" label={label} onClick={() => openUrl(pr.url)}>
      <Icon className="size-3" />#{pr.number}
    </CardChip>
  );
}

function CardChip(props: {
  children: ReactNode;
  name: string;
  label?: string;
  onClick?: () => void;
}) {
  const className = cn(
    "pointer-events-auto inline-flex h-6 items-center gap-1 rounded-full border border-border bg-background px-2 text-xs leading-none text-muted-foreground",
    props.onClick && "cursor-pointer hover:bg-accent hover:text-foreground",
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

/** Small state dot for the sidebar entry counts; the entry's label names each count. */
function ReasonDot({ column }: { column: "working" | "waiting" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        column === "working" ? "bg-success" : "bg-warning",
      )}
    />
  );
}

/** Sidebar entry above the space switch: opens the Kanban with live counts for the space. */
export function ZemKanbanEntry() {
  const enabled = useZemFlag("kanban");
  // The Status sidebar already groups threads by state, so this row would repeat it. The shortcut still opens the Kanban.
  const statusSidebar = useZemFlag("threadPulse");
  const open = useZemStore((state) => state.kanbanOpen);
  if (!enabled || statusSidebar) return null;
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
          <SharedTooltipTrigger
            render={<span className="flex items-center gap-1" />}
            label={`${counts.working} working`}
          >
            <ReasonDot column="working" />
            {counts.working}
          </SharedTooltipTrigger>
        ) : null}
        {counts.waiting > 0 ? (
          <SharedTooltipTrigger
            render={<span className="flex items-center gap-1" />}
            label={`${counts.waiting} waiting on you`}
          >
            <ReasonDot column="waiting" />
            {counts.waiting}
          </SharedTooltipTrigger>
        ) : null}
      </span>
    </button>
  );
}
