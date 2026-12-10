/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the per-thread Overview tab. Everything comes from what T3 already holds for the
 * thread; the Board part only lists card links found in the thread and opens them in the Board.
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
  CircleAlertIcon,
  ExternalLinkIcon,
  FileDiffIcon,
  GitBranchIcon,
  KanbanSquareIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { RelativeTime } from "~/components/RelativeTime";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  useQuietThreadProjection,
  useQuietThreadShells,
  useThreadShell,
} from "~/state/entities";
import { useLinkedThreadPullRequestSummary } from "~/state/pullRequests";
import { buildThreadRouteParams } from "~/threadRoutes";

import {
  boardLinks,
  changeSummary,
  pendingDecisions,
  statusLine,
  todoProgress,
  type BoardLink,
  type OverviewChanges,
  type OverviewDecision,
  type OverviewMessage,
  type OverviewProgress,
  type OverviewRuntimeRequest,
  type OverviewTurnItem,
} from "./overview";
import { useZemStore } from "./store";
import { openUrl } from "./ZemThreadChrome";

const EMPTY: ReadonlyArray<never> = [];

function Section(props: {
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
}) {
  return (
    <section className="border-b border-border px-3 py-2.5 last:border-b-0">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
        {props.title}
        {props.count !== undefined && props.count > 0 ? (
          <span className="rounded-full bg-muted px-1.5 text-2xs tabular-nums">{props.count}</span>
        ) : null}
      </h3>
      {props.children}
    </section>
  );
}

function Empty(props: { readonly children: ReactNode }) {
  return <p className="text-xs text-muted-foreground/80">{props.children}</p>;
}

function Pill(props: {
  readonly tone: "good" | "bad" | "wait" | "plain";
  readonly children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded px-1 py-px text-2xs",
        props.tone === "good" && "bg-success/12 text-success",
        props.tone === "bad" && "bg-destructive/12 text-destructive",
        props.tone === "wait" && "bg-warning/14 text-warning",
        props.tone === "plain" && "bg-muted text-muted-foreground",
      )}
    >
      {props.children}
    </span>
  );
}

const rowClass =
  "flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-accent";

export interface PullRequestRowModel {
  readonly number: number;
  readonly title: string;
  readonly state: "open" | "closed" | "merged";
  readonly isDraft: boolean;
  readonly checks: "passing" | "failing" | "pending" | null;
  readonly review: "approved" | "changes-requested" | "review-required" | null;
  readonly mergeability: "mergeable" | "conflicting" | "unknown" | null;
}

export function PullRequestRowView(props: PullRequestRowModel & { readonly onOpen: () => void }) {
  const { state, checks, review, mergeability } = props;
  return (
    <button type="button" className={rowClass} onClick={props.onOpen}>
      <PullRequestGlyph.pullRequest className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-muted-foreground tabular-nums">#{props.number}</span> {props.title}
      </span>
      {state !== "open" ? (
        <Pill tone={state === "merged" ? "good" : "plain"}>{state}</Pill>
      ) : (
        <>
          {props.isDraft ? <Pill tone="plain">draft</Pill> : null}
          {checks === null ? null : (
            <Pill tone={checks === "passing" ? "good" : checks === "failing" ? "bad" : "wait"}>
              CI {checks}
            </Pill>
          )}
          {review === null ? null : (
            <Pill
              tone={
                review === "approved" ? "good" : review === "changes-requested" ? "bad" : "wait"
              }
            >
              {review === "review-required" ? "needs review" : review.replace("-", " ")}
            </Pill>
          )}
          {mergeability === "conflicting" ? <Pill tone="bad">conflicts</Pill> : null}
          {mergeability === "mergeable" ? <Pill tone="good">mergeable</Pill> : null}
        </>
      )}
    </button>
  );
}

function PullRequestRow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly link: ThreadPullRequestLink;
}) {
  const { threadRef, projectId, link } = props;
  // Mounted only while the Overview is open; the shared atom caches each PR's detail.
  const live = useLinkedThreadPullRequestSummary(threadRef.environmentId, projectId, link);
  const pr = live ?? link.snapshot;
  return (
    <PullRequestRowView
      number={link.number}
      title={pr?.title ?? link.repository}
      state={pr?.state ?? "open"}
      isDraft={pr?.isDraft ?? false}
      checks={pr?.checksState ?? null}
      review={pr?.reviewDecision ?? null}
      mergeability={pr?.mergeability ?? null}
      onOpen={() =>
        useRightPanelStore.getState().openPullRequest(threadRef, {
          projectId,
          host: link.host,
          repository: link.repository,
          number: link.number,
          url: link.url,
        })
      }
    />
  );
}

function workerTone(status: string): "good" | "bad" | "wait" | "plain" {
  if (status === "completed") return "good";
  if (status === "failed" || status === "interrupted" || status === "cancelled") return "bad";
  if (status === "running" || status === "starting" || status === "waiting") return "wait";
  return "plain";
}

export function ZemOverviewPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId | null;
}) {
  const { threadRef } = props;
  const navigate = useNavigate();
  const shell = useThreadShell(threadRef);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  // 5905 has no descendant-subagent atom yet: direct subagent children from the thread list.
  const shells = useQuietThreadShells();
  const workers = shells
        .filter(
          (child) =>
            child.environmentId === threadRef.environmentId &&
            child.lineage.parentThreadId === threadRef.threadId &&
            child.lineage.relationshipToParent === "subagent",
        )
        .map((child) => child.source);
  const boardUrl = useZemStore((state) => state.boardUrl).trim();

  if (shell === null) {
    return <p className="p-4 text-sm text-muted-foreground">Loading this thread…</p>;
  }

  const items = (projection?.turnItems ?? EMPTY) as ReadonlyArray<OverviewTurnItem>;
  const requests = (projection?.runtimeRequests ?? EMPTY) as ReadonlyArray<OverviewRuntimeRequest>;
  const messages = (projection?.messages ?? EMPTY) as ReadonlyArray<OverviewMessage>;
  const status = resolveThreadListStatus(shell);
  const progress = todoProgress(items);
  const decisions = pendingDecisions(requests, items);
  const cards = boardLinks(messages, boardUrl);
  const changes = changeSummary(items);
  const pullRequests = visibleThreadPullRequests(shell.pullRequests);
  const projectId = props.projectId ?? shell.projectId;
  const latest = shell.source.latestVisibleMessage;
  const error = shell.runtime?.lastError ?? null;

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
      status={status}
      updatedAt={shell.runtime?.updatedAt ?? null}
      goal={shell.goal?.objective ?? null}
      progress={progress}
      error={error}
      latest={latest === null ? null : { role: latest.role, text: latest.text }}
      decisions={decisions}
      cards={cards}
      boardUrl={boardUrl}
      pullRequestCount={pullRequests.length}
      pullRequests={pullRequests.map((link) => (
        <PullRequestRow
          key={`${link.host}:${link.repository}#${link.number}`}
          threadRef={threadRef}
          projectId={projectId}
          link={link}
        />
      ))}
      workers={workers.map((worker) => ({
        id: worker.id,
        title: worker.title,
        status: worker.status,
      }))}
      branch={shell.branch}
      worktreePath={shell.worktreePath}
      changes={changes}
      onOpenWorker={openWorker}
      onOpenDiff={() => useRightPanelStore.getState().open(threadRef, "diff")}
      onOpenUrl={openUrl}
    />
  );
}

export interface ZemOverviewModel {
  readonly status: ThreadListStatus;
  readonly updatedAt: string | null;
  readonly goal: string | null;
  readonly progress: OverviewProgress | null;
  readonly error: string | null;
  readonly latest: { readonly role: string; readonly text: string } | null;
  readonly decisions: ReadonlyArray<OverviewDecision>;
  readonly cards: ReadonlyArray<BoardLink>;
  readonly boardUrl: string;
  readonly pullRequestCount: number;
  /** Rendered rows, so each live row can fetch its own PR detail while mounted. */
  readonly pullRequests: ReactNode;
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

/** The Overview's look, from plain data; the live panel and the demo test both render it. */
export function ZemOverviewView(props: ZemOverviewModel) {
  const { status, progress, error, latest, decisions, cards, boardUrl, workers, changes } = props;
  const openUrl = props.onOpenUrl;
  const ownCards = cards.filter((card) => card.kind === "card");
  const mentions = cards.filter((card) => card.kind === "mention");
  return (
    <div data-zem="overview" className="h-full min-h-0 overflow-y-auto">
      <Section title="Status">
        <div className="flex items-center gap-2 text-sm">
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              status === "working" || status === "preparing"
                ? "animate-pulse bg-info"
                : status === "approval" || status === "input" || status === "request"
                  ? "bg-warning"
                  : status === "failed" || status === "limited"
                    ? "bg-destructive"
                    : "bg-muted-foreground/40",
            )}
          />
          <span className="font-medium">{statusLine(status)}</span>
          {props.updatedAt ? (
            <span className="text-xs text-muted-foreground">
              <RelativeTime timestamp={props.updatedAt} />
            </span>
          ) : null}
        </div>
        {props.goal ? (
          <p className="mt-1 text-xs">
            <span className="text-muted-foreground">Goal:</span> {props.goal}
          </p>
        ) : null}
        {progress ? (
          <div className="mt-1.5">
            <div className="flex justify-between text-2xs text-muted-foreground">
              <span className="truncate">{progress.current ?? "All steps done"}</span>
              <span className="tabular-nums">
                {progress.done}/{progress.total}
              </span>
            </div>
            <div className="mt-0.5 h-1 overflow-hidden rounded bg-muted">
              <div
                className="h-full rounded bg-primary/70"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
        {error && (status === "failed" || status === "limited") ? (
          <p className="mt-1.5 flex gap-1 text-xs text-destructive">
            <CircleAlertIcon className="mt-px size-3.5 shrink-0" />
            <span className="line-clamp-2">{error}</span>
          </p>
        ) : null}
        {latest ? (
          <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">
            <span className="text-foreground/80">{latest.role === "user" ? "You" : "Agent"}:</span>{" "}
            {latest.text.trim().split("\n", 1)[0]}
          </p>
        ) : null}
      </Section>

      <Section title="Decisions needed" count={decisions.length}>
        {decisions.length === 0 && ownCards.length === 0 ? (
          <Empty>Nothing waiting on you.</Empty>
        ) : null}
        {decisions.map((decision) => (
          <div key={decision.id} className="flex items-start gap-2 px-1.5 py-1 text-xs">
            {decision.kind === "approval" ? (
              <ShieldCheckIcon className="mt-px size-3.5 shrink-0 text-warning" />
            ) : (
              <MessageCircleQuestionIcon className="mt-px size-3.5 shrink-0 text-warning" />
            )}
            <span className="min-w-0 flex-1 line-clamp-2">{decision.text}</span>
            <Pill tone="wait">{decision.kind === "approval" ? "approve" : "answer"} in chat</Pill>
          </div>
        ))}
        {ownCards.map((card) => (
          <button
            key={card.card}
            type="button"
            className={rowClass}
            onClick={() => openUrl(card.url)}
          >
            <KanbanSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">Board card {card.card}</span>
            <span className="inline-flex shrink-0 items-center gap-1 text-2xs text-muted-foreground">
              Open in Board <ExternalLinkIcon className="size-3" />
            </span>
          </button>
        ))}
        {mentions.length > 0 ? (
          <p className="mt-1 px-1.5 text-2xs text-muted-foreground">
            Mentions:{" "}
            {mentions.map((card, index) => (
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
          </p>
        ) : null}
        {boardUrl !== "" && cards.length === 0 ? (
          <button
            type="button"
            className={cn(rowClass, "text-muted-foreground")}
            onClick={() => openUrl(boardUrl)}
          >
            <KanbanSquareIcon className="size-3.5 shrink-0" />
            <span className="flex-1">No Board card in this thread</span>
            <span className="inline-flex items-center gap-1 text-2xs">
              Open Board <ExternalLinkIcon className="size-3" />
            </span>
          </button>
        ) : null}
      </Section>

      <Section title="Pull requests" count={props.pullRequestCount}>
        {props.pullRequestCount === 0 ? <Empty>No pull requests linked.</Empty> : null}
        {props.pullRequests}
      </Section>

      <Section title="Workers" count={workers.length}>
        {workers.length === 0 ? <Empty>No workers started from this thread.</Empty> : null}
        {workers.map((worker) => (
          <button
            key={worker.id}
            type="button"
            className={rowClass}
            onClick={() => props.onOpenWorker(worker.id)}
          >
            <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{worker.title || "Worker"}</span>
            <Pill tone={workerTone(worker.status)}>{worker.status}</Pill>
          </button>
        ))}
      </Section>

      <Section title="Changes">
        <div className="space-y-1 text-xs">
          <p className="flex items-center gap-1.5">
            <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-mono text-2xs">{props.branch ?? "No branch"}</span>
          </p>
          {props.worktreePath ? (
            <p className="truncate pl-5 font-mono text-2xs text-muted-foreground">
              {props.worktreePath}
            </p>
          ) : null}
          <button type="button" className={rowClass} onClick={props.onOpenDiff}>
            <FileDiffIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="flex-1">
              {changes.files === 0
                ? "No file edits yet"
                : `${changes.files} file${changes.files === 1 ? "" : "s"} edited`}
            </span>
            {changes.files > 0 ? (
              <span className="font-mono text-2xs tabular-nums">
                <span className="text-success">+{changes.additions}</span>{" "}
                <span className="text-destructive">−{changes.deletions}</span>
              </span>
            ) : null}
          </button>
        </div>
      </Section>
    </div>
  );
}
