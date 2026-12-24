/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the per-thread Overview tab. Everything comes from what T3 already holds for the
 * thread; the Board part only lists card links found in the thread and opens them in the Board.
 * Calm by default: what is happening and what needs him on top, the rest a line each or folded.
 */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { useNavigate } from "@tanstack/react-router";
import {
  BotIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  GitBranchIcon,
  KanbanSquareIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { openSideThread } from "~/lib/sideChatPane";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useRelativeTimeState } from "~/hooks/useRelativeTimeState";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  useDescendantSubagentShells,
  useQuietThreadProjection,
  useThreadShell,
} from "~/state/entities";
import { useLinkedThreadPullRequestSummary } from "~/state/pullRequests";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  boardLinks,
  changeSummary,
  DEFAULT_BOARD_URL,
  pendingDecisions,
  pullRequestName,
  pullRequestStatus,
  relatedSummary,
  relatedWork,
  statusHeadline,
  todoProgress,
  uniqueTitle,
  type BoardLink,
  type ChipTone,
  type OverviewChanges,
  type OverviewDecision,
  type OverviewMessage,
  type OverviewProgress,
  type OverviewRuntimeRequest,
  type OverviewTurnItem,
  type RelatedPullRequest,
  type StatusHeadline,
  MERGED_PR_CLASS,
} from "./overview";
import { useZemStore } from "./store";
import { openUrl } from "./ZemThreadChrome";

const EMPTY: ReadonlyArray<never> = [];

/** Sentence-case heading over a group; no rule, the space between groups does the separating. */
function Section(props: {
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="px-4 pt-5">
      <h3 className="mb-1 flex items-baseline justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span>{props.title}</span>
        {props.aside ? (
          <span className="truncate font-normal tabular-nums">{props.aside}</span>
        ) : null}
      </h3>
      <div className="-mx-2">{props.children}</div>
    </section>
  );
}

// Light mode takes the 700 shades for 4.5:1 on the background; dark keeps the brighter base.
const TONE_TEXT = {
  good: "text-success-foreground dark:text-success",
  bad: "text-destructive-foreground dark:text-destructive",
  wait: "text-warning-foreground dark:text-warning",
  live: "text-info-foreground dark:text-info",
  plain: "text-muted-foreground",
} as const satisfies Record<ChipTone | "live", string>;

/** 32px rows with the pointer, 44px with a finger. */
const rowClass =
  "flex w-full min-w-0 min-h-8 items-center gap-2.5 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11";

function pullRequestIcon(pr: Pick<RelatedPullRequest, "state" | "isDraft">, className: string) {
  if (pr.state === "merged") return <PullRequestGlyph.merged className={className} />;
  if (pr.state === "closed") return <PullRequestGlyph.closed className={className} />;
  return pr.isDraft ? (
    <PullRequestGlyph.draft className={className} />
  ) : (
    <PullRequestGlyph.pullRequest className={className} />
  );
}

export function PullRequestRowView(
  props: RelatedPullRequest & {
    readonly showRepo: boolean;
    readonly threadTitle: string | null;
    readonly onOpen: () => void;
  },
) {
  const status = pullRequestStatus(props);
  return (
    <button type="button" className={cn(rowClass, "items-start py-1.5")} onClick={props.onOpen}>
      {pullRequestIcon(
        props,
        cn(
          "mt-0.5 size-4 shrink-0",
          props.state === "merged" ? MERGED_PR_CLASS : "text-muted-foreground",
        ),
      )}
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 leading-snug text-pretty">
          {props.title ? uniqueTitle(props.title, props.threadTitle) : props.repository}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground tabular-nums">
          {pullRequestName(props, props.showRepo)}
          {" · "}
          <span className={TONE_TEXT[status.tone]}>{status.text}</span>
        </span>
      </span>
    </button>
  );
}

function LivePullRequestRow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly link: ThreadPullRequestLink;
  readonly pr: RelatedPullRequest;
  readonly showRepo: boolean;
  readonly threadTitle: string | null;
}) {
  const { threadRef, projectId, link } = props;
  // Mounted only for the few visible rows; the shared atom caches each PR's detail.
  const live = useLinkedThreadPullRequestSummary(threadRef.environmentId, projectId, link);
  const pr = live
    ? {
        ...props.pr,
        title: live.title ?? props.pr.title,
        state: live.state ?? props.pr.state,
        isDraft: live.isDraft ?? props.pr.isDraft,
        checks: live.checksState ?? props.pr.checks,
        review: live.reviewDecision ?? props.pr.review,
        mergeability: live.mergeability ?? props.pr.mergeability,
      }
    : props.pr;
  return (
    <PullRequestRowView
      {...pr}
      showRepo={props.showRepo}
      threadTitle={props.threadTitle}
      onOpen={() => openLink(threadRef, projectId, link)}
    />
  );
}

function openLink(threadRef: ScopedThreadRef, projectId: ProjectId, link: ThreadPullRequestLink) {
  useRightPanelStore.getState().openPullRequest(threadRef, {
    projectId,
    host: link.host,
    repository: link.repository,
    number: link.number,
    url: link.url,
  });
}

/** The snapshot T3 keeps for each link, flattened; a link never read yet counts as open. */
function relatedOf(link: ThreadPullRequestLink): RelatedPullRequest {
  const snap = link.snapshot;
  return {
    id: `${link.host}:${link.repository}#${link.number}`,
    number: link.number,
    repository: link.repository,
    title: snap?.title ?? null,
    state: snap?.state ?? "open",
    isDraft: snap?.isDraft ?? false,
    checks: snap?.checksState ?? null,
    review: snap?.reviewDecision ?? null,
    mergeability: snap?.mergeability ?? null,
    updatedAt: snap?.updatedAt ?? link.linkedAt,
    watched: link.watch !== undefined,
  };
}

export function ZemOverviewPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
}) {
  const { threadRef } = props;
  const navigate = useNavigate();
  const shell = useThreadShell(threadRef);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const workers = useDescendantSubagentShells(threadRef);
  const boardUrl = useZemStore((state) => state.boardUrl).trim();

  if (shell === null) {
    return <p className="p-4 text-sm text-muted-foreground">Loading this thread…</p>;
  }

  const items = (projection?.turnItems ?? EMPTY) as ReadonlyArray<OverviewTurnItem>;
  const requests = (projection?.runtimeRequests ?? EMPTY) as ReadonlyArray<OverviewRuntimeRequest>;
  const messages = (projection?.messages ?? EMPTY) as ReadonlyArray<OverviewMessage>;
  const links = visibleThreadPullRequests(shell.pullRequests);
  const byKey = new Map(
    links.map((link) => [`${link.host}:${link.repository}#${link.number}`, link]),
  );
  const projectId = props.projectId ?? shell.projectId;
  const latest = shell.source.latestVisibleMessage;

  const openWorker = (workerId: string) => {
    openSideThread({
      threadRef: scopeThreadRef(threadRef.environmentId, workerId as ThreadId),
      panelRef: threadRef,
      intent: "primary",
      navigate: (ref) =>
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) }),
    });
  };

  return (
    <ZemOverviewView
      title={shell.title ?? null}
      status={resolveThreadListStatus(shell)}
      blockedOnThread={shell.blockedOnThreadWait === true}
      since={shell.runtime?.activityStartedAt ?? shell.runtime?.updatedAt ?? null}
      goal={shell.goal?.objective ?? null}
      progress={todoProgress(items)}
      error={shell.runtime?.lastError ?? null}
      latest={latest === null ? null : { role: latest.role, text: latest.text }}
      decisions={pendingDecisions(requests, items)}
      cards={boardLinks(messages, boardUrl || DEFAULT_BOARD_URL)}
      pullRequests={links.map(relatedOf)}
      renderPullRequest={(pr, showRepo, threadTitle) => {
        const link = byKey.get(pr.id);
        if (link === undefined) return null;
        // Only open rows read live; merged and closed ones stay as synced, so Show all costs no fetches.
        return pr.state === "open" ? (
          <LivePullRequestRow
            key={pr.id}
            threadRef={threadRef}
            projectId={projectId}
            link={link}
            pr={pr}
            showRepo={showRepo}
            threadTitle={threadTitle}
          />
        ) : (
          <PullRequestRowView
            key={pr.id}
            {...pr}
            showRepo={showRepo}
            threadTitle={threadTitle}
            onOpen={() => openLink(threadRef, projectId, link)}
          />
        );
      }}
      workers={workers.map((worker) => ({
        id: worker.id,
        title: worker.title,
        status: worker.status,
      }))}
      branch={shell.branch}
      changes={changeSummary(items)}
      onOpenWorker={openWorker}
      onOpenDiff={() => useRightPanelStore.getState().open(threadRef, "diff")}
      onOpenUrl={openUrl}
    />
  );
}

export interface ZemOverviewModel {
  readonly title: string | null;
  readonly status: ThreadListStatus;
  readonly blockedOnThread?: boolean;
  /** When the current state began (the running turn's start, else the last change). */
  readonly since: string | null;
  readonly goal: string | null;
  readonly progress: OverviewProgress | null;
  readonly error: string | null;
  readonly latest: { readonly role: string; readonly text: string } | null;
  readonly decisions: ReadonlyArray<OverviewDecision>;
  readonly cards: ReadonlyArray<BoardLink>;
  readonly pullRequests: ReadonlyArray<RelatedPullRequest>;
  /** Renders one row live (the panel); without it rows show the synced snapshot. */
  readonly renderPullRequest?: (
    pr: RelatedPullRequest,
    showRepo: boolean,
    threadTitle: string | null,
  ) => ReactNode;
  /** Opens a row when no live renderer is given (demo). */
  readonly onOpenPullRequest?: (pr: RelatedPullRequest) => void;
  readonly workers: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly status: string;
  }>;
  readonly branch: string | null;
  readonly changes: OverviewChanges;
  readonly onOpenWorker: (id: string) => void;
  readonly onOpenDiff: () => void;
  readonly onOpenUrl: (url: string) => void;
}

const RUNNING_WORKER = new Set(["running", "starting", "waiting"]);
const GROUP_LABEL = { open: "Open", merged: "Merged", closed: "Closed" } as const;

const WORKERS_SHOWN = 3;

function Disclosure(props: {
  readonly label: ReactNode;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={props.open}
      className={cn(rowClass, "text-muted-foreground")}
      onClick={props.onToggle}
    >
      <ChevronDownIcon
        className={cn(
          "size-4 shrink-0 transition-transform motion-reduce:transition-none",
          !props.open && "-rotate-90",
        )}
      />
      <span className="flex-1 tabular-nums">{props.label}</span>
    </button>
  );
}

const DOT = {
  good: "bg-success",
  bad: "bg-destructive",
  wait: "bg-warning",
  live: "bg-info",
  plain: "bg-muted-foreground/50",
} as const satisfies Record<ChipTone | "live", string>;

/** "Working for 12m": the state and how long it has held; under a minute it says no duration. */
function StatusLine(props: { readonly head: StatusHeadline; readonly since: string | null }) {
  const time = useRelativeTimeState(props.since);
  const lasting = time.status === "relative" && time.suffix !== null ? time.value : null;
  return (
    <p className={cn("flex items-center gap-1.5 text-xs font-medium", TONE_TEXT[props.head.tone])}>
      <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[props.head.tone])} />
      <span>{props.head.chip}</span>
      {lasting ? (
        <span className="font-normal text-muted-foreground tabular-nums">for {lasting}</span>
      ) : null}
    </p>
  );
}

function BranchButton(props: { readonly branch: string }) {
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <button
      type="button"
      className={rowClass}
      aria-label={`Copy branch ${props.branch}`}
      onClick={() => copyToClipboard(props.branch, undefined)}
    >
      <GitBranchIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-mono text-xs">{props.branch}</span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {isCopied ? "Copied" : <CopyIcon className="size-3.5" />}
      </span>
    </button>
  );
}

/** The Overview's look, from plain data; the live panel and the demo test both render it. */
export function ZemOverviewView(props: ZemOverviewModel) {
  const { progress, decisions, cards, workers, changes } = props;
  const openUrl = props.onOpenUrl;
  const [showAll, setShowAll] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set(["open"]));
  const [allWorkers, setAllWorkers] = useState(false);
  const work = relatedWork(props.pullRequests);
  const ownCards = cards.filter((card) => card.kind === "card");
  const mentions = cards.filter((card) => card.kind === "mention");
  const agentLine =
    props.latest && props.latest.role !== "user"
      ? props.latest.text.trim().split("\n", 1)[0] || null
      : null;
  const head: StatusHeadline = statusHeadline({
    status: props.status,
    decisions,
    progress,
    goal: props.goal,
    latestAgentLine: agentLine,
    error: props.error,
    work,
    blockedOnThread: props.blockedOnThread === true,
  });
  const row = (pr: RelatedPullRequest) =>
    props.renderPullRequest ? (
      props.renderPullRequest(pr, work.manyRepos, props.title)
    ) : (
      <PullRequestRowView
        key={pr.id}
        {...pr}
        showRepo={work.manyRepos}
        threadTitle={props.title}
        onOpen={() => props.onOpenPullRequest?.(pr)}
      />
    );
  const running = workers.filter((worker) => RUNNING_WORKER.has(worker.status));
  const shownWorkers = allWorkers ? workers : workers.slice(0, WORKERS_SHOWN);

  return (
    <div data-zem="overview" className="h-full min-h-0 overflow-y-auto pb-4">
      <section aria-label="Status" className="px-4 pt-4">
        <StatusLine head={head} since={props.since} />
        <p className="mt-1.5 text-sm font-medium leading-snug text-pretty line-clamp-3">
          {head.tone === "bad" ? (
            <CircleAlertIcon className="mr-1 inline size-4 align-[-3px] text-destructive" />
          ) : null}
          {head.sentence}
        </p>
        {props.goal && props.goal !== head.sentence ? (
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground line-clamp-2">
            {props.goal}
          </p>
        ) : null}
        {progress ? (
          <div
            className="mt-2.5 flex items-center gap-2"
            role="img"
            aria-label={progress.current ?? "Progress"}
          >
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary/70"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {progress.done} of {progress.total} steps
            </span>
          </div>
        ) : null}
        {decisions.slice(1).map((decision) => (
          <p key={decision.id} className="mt-1.5 flex items-start gap-1.5 text-xs">
            {decision.kind === "approval" ? (
              <ShieldCheckIcon className="mt-px size-3.5 shrink-0 text-warning" />
            ) : (
              <MessageCircleQuestionIcon className="mt-px size-3.5 shrink-0 text-warning" />
            )}
            <span className="min-w-0 flex-1 line-clamp-2">{decision.text}</span>
          </p>
        ))}
        {ownCards.length > 0 || mentions.length > 0 ? (
          <div className="mt-2 -mx-2">
            {ownCards.map((card) => (
              <button
                key={card.card}
                type="button"
                className={rowClass}
                onClick={() => openUrl(card.url)}
              >
                <KanbanSquareIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  Board card <span className="text-muted-foreground">{card.card}</span>
                </span>
                <ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
            {mentions.length > 0 ? (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                Mentions{" "}
                {mentions.slice(0, 3).map((card, index) => (
                  <span key={card.card}>
                    {index > 0 ? ", " : null}
                    <button
                      type="button"
                      className="underline-offset-2 hover:underline"
                      onClick={() => openUrl(card.url)}
                    >
                      {card.card}
                    </button>
                  </span>
                ))}
                {mentions.length > 3 ? ` +${mentions.length - 3}` : null}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {work.total > 0 ? (
        <Section title="Pull requests" aside={<span>{relatedSummary(work)}</span>}>
          {showAll
            ? work.groups.map((group) => {
                const open = openGroups.has(group.state);
                return (
                  <div key={group.state}>
                    <Disclosure
                      open={open}
                      label={`${GROUP_LABEL[group.state]} ${group.items.length}`}
                      onToggle={() =>
                        setOpenGroups((now) => {
                          const next = new Set(now);
                          if (next.has(group.state)) next.delete(group.state);
                          else next.add(group.state);
                          return next;
                        })
                      }
                    />
                    {open ? group.items.map(row) : null}
                  </div>
                );
              })
            : work.top.map(row)}
          {work.total > work.top.length ? (
            <button
              type="button"
              aria-expanded={showAll}
              className={cn(rowClass, "text-muted-foreground")}
              onClick={() => setShowAll((now) => !now)}
            >
              <span className="flex-1">{showAll ? "Show less" : `Show all ${work.total}`}</span>
            </button>
          ) : null}
        </Section>
      ) : null}

      {workers.length > 0 ? (
        <Section
          title="Workers"
          aside={running.length > 0 ? `${running.length} running` : undefined}
        >
          {shownWorkers.map((worker) => {
            const live = RUNNING_WORKER.has(worker.status);
            const failed = worker.status === "failed";
            return (
              <button
                key={worker.id}
                type="button"
                className={rowClass}
                onClick={() => props.onOpenWorker(worker.id)}
              >
                <BotIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{worker.title || "Worker"}</span>
                {live || failed ? (
                  <span className={cn("shrink-0 text-xs", TONE_TEXT[live ? "live" : "bad"])}>
                    {live ? "Running" : "Failed"}
                  </span>
                ) : null}
              </button>
            );
          })}
          {workers.length > WORKERS_SHOWN ? (
            <button
              type="button"
              aria-expanded={allWorkers}
              className={cn(rowClass, "text-muted-foreground")}
              onClick={() => setAllWorkers((now) => !now)}
            >
              <span className="flex-1">
                {allWorkers ? "Show less" : `Show all ${workers.length}`}
              </span>
            </button>
          ) : null}
        </Section>
      ) : null}

      {props.branch === null && changes.files === 0 ? null : (
        <Section title="Changes">
          {props.branch !== null ? <BranchButton branch={props.branch} /> : null}
          {changes.files > 0 ? (
            <button type="button" className={rowClass} onClick={props.onOpenDiff}>
              <FileDiffIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                {changes.files} file{changes.files === 1 ? "" : "s"} changed
              </span>
              <span className="font-mono text-xs tabular-nums">
                <span className="text-success-foreground dark:text-success">
                  +{changes.additions}
                </span>{" "}
                <span className="text-destructive-foreground dark:text-destructive">
                  −{changes.deletions}
                </span>
              </span>
            </button>
          ) : null}
        </Section>
      )}
    </div>
  );
}
