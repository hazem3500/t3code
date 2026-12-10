/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the per-thread Overview tab. Everything comes from what T3 already holds for the
 * thread; the Board part only lists card links found in the thread and opens them in the Board.
 */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type {
  OrchestrationV2ThreadShell,
  ProjectId,
  ScopedThreadRef,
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
  GitPullRequestIcon,
  KanbanSquareIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
} from "lucide-react";
import type { ReactNode } from "react";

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
  statusLine,
  todoProgress,
  type OverviewMessage,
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
        props.tone === "good" && "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
        props.tone === "bad" && "bg-red-500/12 text-red-700 dark:text-red-300",
        props.tone === "wait" && "bg-amber-500/14 text-amber-700 dark:text-amber-300",
        props.tone === "plain" && "bg-muted text-muted-foreground",
      )}
    >
      {props.children}
    </span>
  );
}

const rowClass =
  "flex w-full min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left text-xs hover:bg-accent";

function PullRequestRow(props: {
  readonly threadRef: ScopedThreadRef;
  readonly projectId: ProjectId;
  readonly link: ThreadPullRequestLink;
}) {
  const { threadRef, projectId, link } = props;
  // Mounted only while the Overview is open; the shared atom caches each PR's detail.
  const live = useLinkedThreadPullRequestSummary(threadRef.environmentId, projectId, link);
  const pr = live ?? link.snapshot;
  const state = pr?.state ?? "open";
  const checks = pr?.checksState ?? null;
  const review = pr?.reviewDecision ?? null;
  const mergeability = live?.mergeability ?? link.snapshot?.mergeability ?? null;
  return (
    <button
      type="button"
      className={rowClass}
      onClick={() =>
        useRightPanelStore.getState().openPullRequest(threadRef, {
          projectId,
          host: link.host,
          repository: link.repository,
          number: link.number,
          url: link.url,
        })
      }
    >
      <GitPullRequestIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-muted-foreground tabular-nums">#{link.number}</span>{" "}
        {pr?.title ?? link.repository}
      </span>
      {state !== "open" ? (
        <Pill tone={state === "merged" ? "good" : "plain"}>{state}</Pill>
      ) : (
        <>
          {pr?.isDraft ? <Pill tone="plain">draft</Pill> : null}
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

function workerTone(
  status: OrchestrationV2ThreadShell["status"],
): "good" | "bad" | "wait" | "plain" {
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
  const workers = useDescendantSubagentShells(threadRef);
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
  const ownCards = cards.filter((card) => card.kind === "card");
  const mentions = cards.filter((card) => card.kind === "mention");

  const openWorker = (worker: OrchestrationV2ThreadShell) => {
    openSideThread({
      threadRef: scopeThreadRef(threadRef.environmentId, worker.id),
      panelRef: threadRef,
      intent: "primary",
      navigate: (ref) =>
        void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) }),
    });
  };

  return (
    <div data-zem="overview" className="h-full min-h-0 overflow-y-auto">
      <Section title="Status">
        <div className="flex items-center gap-2 text-sm">
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              status === "working" || status === "preparing"
                ? "animate-pulse bg-sky-500"
                : status === "approval" || status === "input" || status === "request"
                  ? "bg-amber-500"
                  : status === "failed" || status === "limited"
                    ? "bg-red-500"
                    : "bg-muted-foreground/40",
            )}
          />
          <span className="font-medium">{statusLine(status)}</span>
          {shell.runtime?.updatedAt ? (
            <span className="text-xs text-muted-foreground">
              <RelativeTime timestamp={shell.runtime.updatedAt} />
            </span>
          ) : null}
        </div>
        {shell.goal ? (
          <p className="mt-1 text-xs">
            <span className="text-muted-foreground">Goal:</span> {shell.goal.objective}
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
          <p className="mt-1.5 flex gap-1 text-xs text-red-700 dark:text-red-300">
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
              <ShieldCheckIcon className="mt-px size-3.5 shrink-0 text-amber-600" />
            ) : (
              <MessageCircleQuestionIcon className="mt-px size-3.5 shrink-0 text-amber-600" />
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

      <Section title="Pull requests" count={pullRequests.length}>
        {pullRequests.length === 0 ? <Empty>No pull requests linked.</Empty> : null}
        {pullRequests.map((link) => (
          <PullRequestRow
            key={`${link.host}:${link.repository}#${link.number}`}
            threadRef={threadRef}
            projectId={projectId}
            link={link}
          />
        ))}
      </Section>

      <Section title="Workers" count={workers.length}>
        {workers.length === 0 ? <Empty>No workers started from this thread.</Empty> : null}
        {workers.map((worker) => (
          <button
            key={worker.id}
            type="button"
            className={rowClass}
            onClick={() => openWorker(worker)}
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
            <span className="truncate font-mono text-2xs">{shell.branch ?? "No branch"}</span>
          </p>
          {shell.worktreePath ? (
            <p
              className="truncate pl-5 font-mono text-2xs text-muted-foreground"
              title={shell.worktreePath}
            >
              {shell.worktreePath}
            </p>
          ) : null}
          <button
            type="button"
            className={rowClass}
            onClick={() => useRightPanelStore.getState().open(threadRef, "diff")}
          >
            <FileDiffIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="flex-1">
              {changes.files === 0
                ? "No file edits yet"
                : `${changes.files} file${changes.files === 1 ? "" : "s"} edited`}
            </span>
            {changes.files > 0 ? (
              <span className="font-mono text-2xs tabular-nums">
                <span className="text-emerald-600 dark:text-emerald-400">+{changes.additions}</span>{" "}
                <span className="text-red-600 dark:text-red-400">−{changes.deletions}</span>
              </span>
            ) : null}
          </button>
        </div>
      </Section>
    </div>
  );
}
