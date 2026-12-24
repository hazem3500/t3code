/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Kanban: an open pull request inside its card. Title, the few statuses worth a glance and
 * the size of the change; a tap opens the PR in T3's own panel beside its thread. Behind the
 * "kanbanPr" flag.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleXIcon,
  MessageSquareWarningIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import { useOpenPrLink } from "../lib/openPullRequestLink";
import { cn } from "../lib/utils";
import { zemPrSignals, type ZemKanbanPr, type ZemPrSignal } from "./kanban";

const SIGNAL_ICON: Record<`${ZemPrSignal["kind"]}:${ZemPrSignal["tone"]}`, LucideIcon> = {
  "checks:ok": CircleCheckIcon,
  "checks:bad": CircleXIcon,
  "checks:wait": CircleDashedIcon,
  "checks:quiet": CircleDashedIcon,
  "review:ok": CircleCheckIcon,
  "review:bad": MessageSquareWarningIcon,
  "review:wait": CircleDotIcon,
  "review:quiet": CircleDotIcon,
  "conflicts:ok": TriangleAlertIcon,
  "conflicts:bad": TriangleAlertIcon,
  "conflicts:wait": TriangleAlertIcon,
  "conflicts:quiet": TriangleAlertIcon,
};

const TONE_ICON: Record<ZemPrSignal["tone"], string> = {
  ok: "text-success",
  bad: "text-destructive",
  wait: "text-warning",
  quiet: "text-muted-foreground",
};

/** Thousands as "1.2k" so the size stays one short glance. */
function compact(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k` : String(value);
}

export function ZemKanbanPrBlock(props: {
  pr: ZemKanbanPr;
  threadRef: ScopedThreadRef;
  /** The card's own title: a PR titled the same only shows its number. */
  threadTitle: string;
  /** Runs after the PR opened in the app (not for a modified click that opens the browser). */
  onOpened: () => void;
}) {
  const { pr, threadRef } = props;
  const openPr = useOpenPrLink(threadRef);
  const signals = zemPrSignals(pr);
  const Glyph = pr.isDraft ? PullRequestGlyph.draft : PullRequestGlyph.pullRequest;
  const title = pr.title ?? "Pull request";
  const sized = pr.additions !== null && pr.deletions !== null;
  const sameTitle = title.trim().toLowerCase() === props.threadTitle.trim().toLowerCase();
  const labels = [...(pr.isDraft ? ["Draft"] : []), ...signals.map((signal) => signal.label)];
  return (
    <SharedTooltipTrigger
      label={title}
      side="bottom"
      disabled={sameTitle}
      render={
        <button
          type="button"
          data-zem="kanban-pr"
          aria-label={`Read pull request #${pr.number}: ${title}${
            labels.length > 0 ? `. ${labels.join(", ")}` : ""
          }`}
          className="pointer-events-auto relative mt-2 flex min-h-11 w-full cursor-pointer flex-col justify-center gap-1 rounded-md bg-foreground/3 px-2 py-1.5 text-start transition-[background-color,scale] duration-150 ease-out select-none hover:bg-foreground/6 focus-visible:outline-2 focus-visible:outline-ring active:scale-98 motion-reduce:active:scale-100"
          onClick={(event) => {
            if (openPr(event, pr.url, threadRef)) props.onOpened();
          }}
        />
      }
    >
      <span className="flex min-w-0 items-start gap-1.5 text-xs leading-4">
        <Glyph
          className={cn(
            "size-3.5 shrink-0 translate-y-px",
            pr.isDraft ? "text-muted-foreground" : "text-info",
          )}
        />
        <span className="shrink-0 text-muted-foreground tabular-nums">#{pr.number}</span>
        {sameTitle ? null : (
          <span className="min-w-0 line-clamp-2 font-medium break-words text-foreground">
            {title}
          </span>
        )}
        {sized ? (
          <span
            data-zem="kanban-pr-size"
            aria-hidden
            className="ms-auto shrink-0 ps-1 font-mono text-xs tabular-nums"
          >
            <span className="text-diff-addition-foreground">+{compact(pr.additions ?? 0)}</span>{" "}
            <span className="text-diff-deletion-foreground">−{compact(pr.deletions ?? 0)}</span>
          </span>
        ) : null}
      </span>
      {signals.length > 0 || pr.isDraft ? (
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          {pr.isDraft ? <span data-zem-pr-signal="draft">Draft</span> : null}
          {signals.map((signal) => {
            const Icon = SIGNAL_ICON[`${signal.kind}:${signal.tone}`];
            return (
              <span
                key={signal.kind}
                data-zem-pr-signal={signal.kind}
                data-tone={signal.tone}
                className={cn(
                  "inline-flex items-center gap-1",
                  signal.tone === "bad" && "font-medium text-foreground",
                )}
              >
                <Icon className={cn("size-3 shrink-0", TONE_ICON[signal.tone])} />
                {signal.label}
              </span>
            );
          })}
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}
