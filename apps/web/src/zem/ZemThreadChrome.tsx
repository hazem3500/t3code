/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { MoonIcon, SquareKanbanIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn } from "../lib/utils";
import { useThreadShell } from "../state/entities";
import { zemToggleSideView } from "./sideViewState";
import { buildThreadRouteParams } from "../threadRoutes";
import { useZemStore, zemProjectGuarded, zemIsGuardedDay, type ZemProjectLike } from "./store";

type ThreadStatusTone = "running" | "waiting" | "failed" | "idle";

export function threadTone(thread: ReturnType<typeof useThreadShell>): ThreadStatusTone {
  if (!thread) return "idle";
  if (thread.hasPendingApprovals || thread.hasPendingUserInput || thread.pendingSubagentRequest)
    return "waiting";
  const status = thread.runtime?.status;
  if (status === "running" || status === "waiting" || status === "starting" || status === "queued")
    return "running";
  if (status === "failed") return "failed";
  return "idle";
}

const TONE_LABEL: Record<ThreadStatusTone, string> = {
  running: "Running",
  waiting: "Waiting on you",
  failed: "Failed",
  idle: "Idle",
};

/** A thread's state as a dot, named for screen readers and on hover. */
export function ZemStatusDot({ tone }: { tone: ThreadStatusTone }) {
  return (
    <span
      role="img"
      aria-label={TONE_LABEL[tone]}
      data-zem-dot={tone}
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        tone === "running" && "bg-success motion-safe:animate-pulse",
        tone === "waiting" && "bg-warning",
        tone === "failed" && "bg-destructive",
        tone === "idle" && "bg-muted-foreground/70",
      )}
    />
  );
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

export function useOpenThread() {
  const navigate = useNavigate();
  return (ref: ScopedThreadRef) =>
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
}

// ── The strip under the header ────────────────────────────────────────────────

function Chip(props: {
  children: React.ReactNode;
  tone?: "default" | "warn" | "active";
  title?: string;
  onClick?: () => void;
  name: string;
  iconOnly?: boolean;
}) {
  const className = cn(
    "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border text-xs leading-none",
    props.iconOnly ? "w-6 justify-center" : "px-2",
    props.tone === "warn" && "border-warning/40 bg-warning/10 text-warning-foreground",
    props.tone === "active" && "border-success/50 bg-success/10 text-success-foreground",
    (props.tone ?? "default") === "default" && "border-border bg-background text-muted-foreground",
    props.onClick && "cursor-pointer hover:bg-accent",
  );
  const element = props.onClick ? (
    <button type="button" data-zem-chip={props.name} className={className} onClick={props.onClick}>
      {props.children}
    </button>
  ) : (
    <span data-zem-chip={props.name} className={className}>
      {props.children}
    </span>
  );
  return props.title ? <SharedTooltipTrigger render={element} label={props.title} /> : element;
}

export function openUrl(url: string) {
  void import("../localApi")
    .then(({ readLocalApi }) => {
      const api = readLocalApi();
      if (api?.shell?.openExternal) return api.shell.openExternal(url);
      window.open(url, "_blank", "noopener");
    })
    .catch(() => window.open(url, "_blank", "noopener"));
}

export function ZemThreadChrome(props: {
  environmentId: string | null;
  threadId: string | null;
  project: ZemProjectLike | null;
}) {
  const flags = useZemStore((state) => state.flags);
  const config = useZemStore();
  const [now, setNow] = useState(() => new Date());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-minute timer so the day-off banner flips at midnight
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const guard =
    flags.workdayGuard && props.project && zemProjectGuarded(props.project, config)
      ? zemIsGuardedDay(now, config)
      : { guarded: false, dayName: "" };

  const actions: React.ReactNode[] = [];
  // With thread tabs on, the Side view button sits in the title bar instead.
  if (flags.sideView && !flags.threadTabs) {
    actions.push(
      <Chip
        key="board"
        name="board"
        title="Show or put away the side view (Mod+Shift+B)"
        onClick={() =>
          props.environmentId && props.threadId
            ? zemToggleSideView(
                scopeThreadRef(props.environmentId as EnvironmentId, props.threadId as ThreadId),
              )
            : undefined
        }
      >
        <SquareKanbanIcon className="size-3" />
        Side view
      </Chip>,
    );
  }

  // The day-off guard is a small moon; the full text is in its tooltip. Sending still asks first.
  const guardText = `${guard.dayName}: work day off. Sending will ask first.`;
  const guardChip = guard.guarded ? (
    <Chip name="guard" tone="warn" iconOnly title={guardText}>
      <MoonIcon aria-hidden className="size-3" />
      <span className="sr-only">{guardText}</span>
    </Chip>
  ) : null;

  if (actions.length === 0) {
    // Only the moon: it floats at the top corner and takes no height from the thread.
    return guardChip ? (
      <div data-zem="thread-guard" className="relative z-10 h-0 shrink-0">
        <div className="absolute end-3 top-1.5 sm:end-5">{guardChip}</div>
      </div>
    ) : null;
  }

  const strip = (
    <div
      data-zem="thread-strip"
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5 sm:px-5"
    >
      {guardChip}
      <span className="flex-1" />
      {actions}
    </div>
  );

  return strip;
}
