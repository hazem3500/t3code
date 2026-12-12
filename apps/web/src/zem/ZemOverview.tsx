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
import type {
  ProjectId,
  ScopedThreadRef,
  ThreadId,
  ThreadPullRequestLink,
} from "@t3tools/contracts";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { useNavigate } from "@tanstack/react-router";
import {
  BotIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  KanbanSquareIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { RelativeTime } from "~/components/RelativeTime";
import { openSideThread } from "~/lib/sideChatPane";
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
  pendingDecisions,
  pullRequestChip,
  pullRequestName,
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
} from "./overview";
import { useZemStore } from "./store";
import { openUrl } from "./ZemThreadChrome";

const EMPTY: ReadonlyArray<never> = [];

function Section(props: {
  readonly title: string;
  readonly aside?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="border-t border-border px-3 py-3 dark:border-white/12">
      <h3 className="mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {props.title}
        {props.aside ? (
          <span className="truncate font-normal normal-case tracking-normal tabular-nums">
            {props.aside}
          </span>
        ) : null}
      </h3>
      {props.children}
    </section>
  );
}

function Pill(props: { readonly tone: ChipTone | "live"; readonly children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-xs font-medium",
        // Light mode takes the 700 shades for 4.5:1 on the tint; dark keeps the brighter base.
        props.tone === "good" && "bg-success/10 text-success-foreground dark:text-success",
        props.tone === "bad" && "bg-destructive/10 text-destructive-foreground dark:text-destructive",
        props.tone === "wait" && "bg-warning/10 text-warning-foreground dark:text-warning",
        props.tone === "live" && "bg-info/10 text-info-foreground dark:text-info",
        props.tone === "plain" && "bg-muted text-muted-foreground",
      )}
    >
      {props.tone === "live" ? (
        <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />
      ) : null}
      {props.children}
    </span>
  );
}

/** 32px rows with the pointer, 44px with a finger. */
const rowClass =
  "flex w-full min-w-0 min-h-8 items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11";

const CHECKS_LABEL = {
  passing: "CI passing",
  failing: "CI failing",
  pending: "CI running",
} as const;

export function PullRequestRowView(
  props: RelatedPullRequest & {
    readonly showRepo: boolean;
    readonly threadTitle: string | null;
    readonly onOpen: () => void;
  },
) {
  const chip = pullRequestChip(props);
  // CI keeps a fixed slot so chips line up; empty when there is no run or the chip already says it.
  const checks =
    props.state === "open" && props.checks !== null && chip?.label !== "CI failing"
      ? props.checks
      : null;
  return (
    <button type="button" className={cn(rowClass, "items-start")} onClick={props.onOpen}>
      <PullRequestGlyph.pullRequest
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          props.state === "merged" ? "text-violet-500" : "text-muted-foreground",
        )}
      />
      <span className="min-w-0 flex-1 line-clamp-2 leading-snug">
        <span className="text-muted-foreground tabular-nums">
          {pullRequestName(props, props.showRepo)}
        </span>{" "}
        {props.title ? uniqueTitle(props.title, props.threadTitle) : props.repository}
      </span>
      <span className="flex h-[1lh] w-2 shrink-0 items-center justify-center leading-snug">
        {checks ? (
          <span
            role="img"
            title={CHECKS_LABEL[checks]}
            aria-label={CHECKS_LABEL[checks]}
            className={cn(
              "size-1.5 rounded-full",
              checks === "passing"
                ? "bg-success"
                : checks === "failing"
                  ? "bg-destructive"
                  : "bg-warning",
            )}
          />
        ) : null}
      </span>
      {chip ? <Pill tone={chip.tone}>{chip.label}</Pill> : null}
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
      updatedAt={shell.runtime?.updatedAt ?? null}
      goal={shell.goal?.objective ?? null}
      progress={todoProgress(items)}
      error={shell.runtime?.lastError ?? null}
      latest={latest === null ? null : { role: latest.role, text: latest.text }}
      decisions={pendingDecisions(requests, items)}
      cards={boardLinks(messages, boardUrl)}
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
      worktreePath={shell.worktreePath}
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
  readonly updatedAt: string | null;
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
  readonly worktreePath: string | null;
  readonly changes: OverviewChanges;
  readonly onOpenWorker: (id: string) => void;
  readonly onOpenDiff: () => void;
  readonly onOpenUrl: (url: string) => void;
}

const RUNNING_WORKER = new Set(["running", "starting", "waiting"]);
const GROUP_LABEL = { open: "Open", merged: "Merged", closed: "Closed" } as const;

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
          "size-3.5 shrink-0 transition-transform motion-reduce:transition-none",
          !props.open && "-rotate-90",
        )}
      />
      <span className="flex-1 tabular-nums">{props.label}</span>
    </button>
  );
}

/** The Overview's look, from plain data; the live panel and the demo test both render it. */
export function ZemOverviewView(props: ZemOverviewModel) {
  const { progress, decisions, cards, workers, changes } = props;
  const openUrl = props.onOpenUrl;
  const [showAll, setShowAll] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set(["open"]));
  const [workersOpen, setWorkersOpen] = useState(false);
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

  return (
    <div data-zem="overview" className="h-full min-h-0 overflow-y-auto">
      <section aria-label="Status" className="px-3 pt-3 pb-3">
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-sm font-semibold leading-snug text-pretty line-clamp-2">
            {props.title || "This thread"}
          </h2>
          <Pill tone={head.tone}>{head.chip}</Pill>
        </div>
        <p
          className={cn(
            "mt-1 text-xs leading-relaxed line-clamp-3",
            head.tone === "bad" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {head.tone === "bad" ? (
            <CircleAlertIcon className="mr-1 inline size-3.5 align-[-2px]" />
          ) : null}
          {head.sentence}
          {props.updatedAt ? (
            <span className="text-muted-foreground/70">
              {" · "}
              <RelativeTime timestamp={props.updatedAt} />
            </span>
          ) : null}
        </p>
        {progress ? (
          <div
            className="mt-2 flex items-center gap-2"
            title={progress.current ?? "All steps done"}
          >
            <div className="h-1 flex-1 overflow-hidden rounded bg-muted">
              <div
                className="h-full rounded bg-primary/70"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {progress.done}/{progress.total}
            </span>
          </div>
        ) : null}
        {props.goal ? (
          <p className="mt-1.5 text-xs text-muted-foreground line-clamp-2">Goal: {props.goal}</p>
        ) : null}
        {decisions.length > 1
          ? decisions.slice(1).map((decision) => (
              <p key={decision.id} className="mt-1.5 flex items-start gap-1.5 text-xs">
                {decision.kind === "approval" ? (
                  <ShieldCheckIcon className="mt-px size-3.5 shrink-0 text-warning" />
                ) : (
                  <MessageCircleQuestionIcon className="mt-px size-3.5 shrink-0 text-warning" />
                )}
                <span className="min-w-0 flex-1 line-clamp-2">{decision.text}</span>
              </p>
            ))
          : null}
        {ownCards.map((card) => (
          <button
            key={card.card}
            type="button"
            className={cn(rowClass, "mt-1 -mx-1.5 w-[calc(100%+0.75rem)]")}
            onClick={() => openUrl(card.url)}
          >
            <KanbanSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">Board card {card.card}</span>
            <ExternalLinkIcon className="size-3 shrink-0 text-muted-foreground" />
          </button>
        ))}
        {mentions.length > 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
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
      </section>

      {work.total > 0 ? (
        <Section
          title="Related work"
          aside={
            <span title="As of the last sync; the rows shown refresh live">
              {relatedSummary(work)}
            </span>
          }
        >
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
                    {open ? <div className="pl-3">{group.items.map(row)}</div> : null}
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
        <Section title="Workers">
          <Disclosure
            open={workersOpen}
            label={`${workers.length} worker${workers.length === 1 ? "" : "s"}${running.length > 0 ? ` · ${running.length} running` : ""}`}
            onToggle={() => setWorkersOpen((now) => !now)}
          />
          {workersOpen
            ? workers.map((worker) => (
                <button
                  key={worker.id}
                  type="button"
                  className={cn(rowClass, "pl-5")}
                  onClick={() => props.onOpenWorker(worker.id)}
                >
                  <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{worker.title || "Worker"}</span>
                  {RUNNING_WORKER.has(worker.status) ? (
                    <Pill tone="live">{worker.status}</Pill>
                  ) : worker.status === "failed" ? (
                    <Pill tone="bad">failed</Pill>
                  ) : null}
                </button>
              ))
            : null}
        </Section>
      ) : null}

      {props.branch === null && changes.files === 0 ? null : (
        <Section title="Changes">
          <button
            type="button"
            className={rowClass}
            onClick={props.onOpenDiff}
            title={props.worktreePath ?? undefined}
          >
            <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-mono text-xs">{props.branch ?? "No branch"}</span>
              <span className="text-muted-foreground">
                {" · "}
                {changes.files === 0
                  ? "no edits yet"
                  : `${changes.files} file${changes.files === 1 ? "" : "s"}`}
              </span>
            </span>
            {changes.files > 0 ? (
              <span className="font-mono text-xs tabular-nums">
                <span className="text-success">+{changes.additions}</span>{" "}
                <span className="text-destructive">−{changes.deletions}</span>
              </span>
            ) : null}
          </button>
        </Section>
      )}
    </div>
  );
}
