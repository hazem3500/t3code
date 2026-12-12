/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban: the Backlog column. Board cards nobody has started, read-only, with a Start
 * action that opens a new thread draft carrying the card. Behind the "kanbanBacklog" flag.
 */
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { ExternalLinkIcon, InboxIcon, OctagonPauseIcon, PlayIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { ProjectFavicon } from "../components/ProjectFavicon";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useProjects } from "../state/entities";
import { useEnvironments } from "../state/environments";
import {
  ZEM_BACKLOG_CAP,
  zemBacklogPrompt,
  zemBacklogProject,
  zemFetchBacklog,
  type ZemBacklogCard,
} from "./backlog";
import { useZemOmbBridge } from "./ZemCos";
import { openUrl } from "./ZemThreadChrome";

export type ZemBacklogState =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string; readonly retry: () => void }
  | { readonly status: "ready"; readonly cards: readonly ZemBacklogCard[] };

const cache = new Map<string, { at: number; cards: Promise<ZemBacklogCard[]> }>();
const CACHE_MS = 60_000;

/** The Board's backlog from the Oz Lab server; refetched at most once a minute. */
export function useZemBacklog(enabled: boolean): ZemBacklogState {
  const { environments } = useEnvironments();
  const bridge = useZemOmbBridge(environments.map((environment) => environment.displayUrl));
  const base = bridge.base;
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    cards: ZemBacklogCard[] | null;
    error: string | null;
  } | null>(null);
  const key = `${base ?? ""}#${nonce}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the Board backlog over the network when the server is found
  useEffect(() => {
    if (!enabled || !base) return;
    let cancelled = false;
    let entry = cache.get(base);
    if (!entry || Date.now() - entry.at > CACHE_MS || nonce > 0) {
      entry = { at: Date.now(), cards: zemFetchBacklog(base) };
      cache.set(base, entry);
    }
    entry.cards.then(
      (cards) => {
        if (!cancelled) setResult({ key, cards, error: null });
      },
      (error: unknown) => {
        cache.delete(base);
        if (!cancelled) {
          setResult({
            key,
            cards: null,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, base, nonce, key]);
  const retry = () => {
    bridge.refresh();
    setNonce((value) => value + 1);
  };
  if (bridge.status === "missing") {
    return { status: "error", message: "Couldn't reach the Oz Lab server.", retry };
  }
  if (!result || result.key !== key) return { status: "loading" };
  if (result.error !== null || result.cards === null) {
    return { status: "error", message: result.error ?? "The Board didn't answer.", retry };
  }
  return { status: "ready", cards: result.cards };
}

export function ZemKanbanBacklogColumn(props: {
  state: ZemBacklogState;
  cards: readonly ZemBacklogCard[];
  /** The selected space, or null under All. */
  scopeLabel: string | null;
  onStarted: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { state, cards } = props;
  const projects = useProjects();
  const { handleNewThread, defaultProjectRef } = useHandleNewThread();
  const targetOf = (card: ZemBacklogCard) => {
    const project = zemBacklogProject(card, projects);
    return {
      project,
      ref: project ? scopeProjectRef(project.environmentId, project.id) : defaultProjectRef,
    };
  };
  const start = async (card: ZemBacklogCard) => {
    const { ref } = targetOf(card);
    if (!ref) return;
    const started = await handleNewThread(ref, { prompt: zemBacklogPrompt(card) });
    if (started) props.onStarted();
  };
  const shown = expanded ? cards : cards.slice(0, ZEM_BACKLOG_CAP);
  const hidden = cards.length - shown.length;
  const count = state.status === "ready" ? cards.length : null;
  return (
    <section
      aria-label={`Backlog${count === null ? "" : `, ${count}`}`}
      data-zem-kanban-column="backlog"
      className="flex w-[85vw] shrink-0 snap-start flex-col rounded-xl border border-dashed border-border/70 sm:w-auto sm:min-w-56 sm:flex-1 sm:shrink"
    >
      <SharedTooltipTrigger
        render={
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border/50 px-3" />
        }
        label="Board cards nobody has started yet"
        side="bottom"
      >
        <InboxIcon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-medium">Backlog</h2>
        {count === null ? null : (
          <span className="rounded-full bg-muted/70 px-1.5 text-xs tabular-nums text-muted-foreground">
            {count}
          </span>
        )}
      </SharedTooltipTrigger>
      <div className="min-h-20 flex-1 space-y-2 overflow-y-auto p-2">
        {state.status === "loading" ? (
          <p data-zem="kanban-column-empty" className="px-1 py-3 text-xs text-muted-foreground">
            Loading the Board…
          </p>
        ) : state.status === "error" ? (
          <div data-zem="kanban-backlog-error" className="px-1 py-3 text-xs text-muted-foreground">
            <p>Couldn't load the Board. {state.message}</p>
            <Button size="xs" variant="ghost" className="mt-2" onClick={state.retry}>
              Try again
            </Button>
          </div>
        ) : cards.length === 0 ? (
          <p data-zem="kanban-column-empty" className="px-1 py-3 text-xs text-muted-foreground">
            {props.scopeLabel
              ? `Nothing in the backlog for ${props.scopeLabel}.`
              : "Nothing waiting in the backlog"}
          </p>
        ) : (
          <>
            {shown.map((card) => (
              <BacklogCard
                key={card.id}
                card={card}
                project={targetOf(card).project}
                canStart={targetOf(card).ref !== null}
                onStart={() => void start(card)}
              />
            ))}
            {cards.length > ZEM_BACKLOG_CAP ? (
              <Button
                size="sm-touch"
                variant="ghost-muted"
                data-zem="kanban-backlog-fold"
                className="w-full"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? "Show fewer" : `Show ${hidden} more`}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

/** Only the priorities worth a glance; "Later" and "Someday" are the backlog's default. */
const PRIORITY_CUE: Record<string, string> = { Now: "font-medium text-foreground", Next: "" };

function BacklogCard(props: {
  card: ZemBacklogCard;
  project: ReturnType<typeof useProjects>[number] | null;
  canStart: boolean;
  onStart: () => void;
}) {
  const { card, project } = props;
  const where = project?.title ?? card.project ?? card.repo?.split("/").at(-1) ?? "Board";
  const cue = card.priority ? PRIORITY_CUE[card.priority] : undefined;
  const blocked = Boolean(card.blockedBy);
  const actions = (place: "phone" | "desktop") => (
    <>
      {blocked ? null : (
        <Button
          size="sm-touch"
          variant={card.priority === "Now" ? "outline" : "ghost"}
          data-zem="kanban-backlog-start"
          disabled={!props.canStart}
          aria-label={`Start a thread for ${card.title}${project ? ` in ${project.title}` : ""}`}
          onClick={props.onStart}
          className={place === "phone" ? "-ms-1" : undefined}
        >
          <PlayIcon />
          Start
        </Button>
      )}
      {card.url ? (
        <Button
          size="sm-touch"
          variant="ghost-muted"
          aria-label={`Open ${card.repo ?? "the card"}${card.number ? ` #${card.number}` : ""}`}
          onClick={() => openUrl(card.url ?? "")}
          className={place === "phone" && blocked ? "-ms-2.5" : undefined}
        >
          {card.number ? `#${card.number}` : "Open"}
          <ExternalLinkIcon />
        </Button>
      ) : null}
    </>
  );
  return (
    <article
      data-zem-kanban-backlog-card={card.id}
      className="group rounded-lg border border-border/70 bg-card p-2.5 shadow-xs/5 transition-colors hover:border-border"
    >
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground sm:h-7 sm:-mt-1">
        {project ? <ProjectFavicon project={project} className="size-3.5" defer /> : null}
        <span className="min-w-0 truncate">{where}</span>
        {cue === undefined ? null : (
          <span
            className={`ms-auto shrink-0 sm:group-focus-within:hidden sm:group-hover:hidden ${cue}`}
          >
            {card.priority}
          </span>
        )}
        {/* Desktop: the actions take the priority's place on hover, so nothing is covered. */}
        <div
          data-zem="kanban-backlog-actions"
          className="ms-auto hidden shrink-0 items-center gap-1 sm:group-focus-within:flex sm:group-hover:flex"
        >
          {actions("desktop")}
        </div>
      </div>
      <h3 className="mt-1 line-clamp-2 text-sm leading-snug font-medium text-balance sm:mt-0">
        {card.title}
      </h3>
      {blocked ? (
        <p
          data-zem="kanban-backlog-blocked"
          className="mt-1 flex items-center gap-1 text-xs font-medium text-warning-foreground"
        >
          <OctagonPauseIcon className="size-3.5" aria-hidden />
          Blocked by another card
        </p>
      ) : null}
      <div className="mt-2 flex items-center gap-2 sm:hidden">{actions("phone")}</div>
    </article>
  );
}
