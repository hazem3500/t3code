/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRingIcon,
  CoinsIcon,
  KanbanSquareIcon,
  PanelRightIcon,
  LinkIcon,
  MoonIcon,
  XIcon,
  TagIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import {
  readComposerDraftPrompt,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "../composerDraftStore";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn } from "../lib/utils";
import { useThreadShell } from "../state/entities";
import { zemToggleSideView } from "./sideViewState";
import { zemFindBoardLink } from "./kanban";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  useZemStore,
  zemProjectGuarded,
  zemCompact,
  zemCostUsd,
  zemDetectOrigin,
  zemIsGuardedDay,
  zemProjectGroup,
  zemSumTokens,
  type ZemProjectLike,
} from "./store";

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

interface ProjectionLike {
  readonly messages: ReadonlyArray<{
    readonly role: string;
    readonly text: string;
    readonly createdBy?: string;
    readonly creationSource?: string;
    readonly senderThreadId?: string | undefined;
    readonly linkedSender?: { readonly title: string } | undefined;
  }>;
  readonly providerTurns: ReadonlyArray<Parameters<typeof zemSumTokens>[0][number]>;
}

function Chip(props: {
  children: React.ReactNode;
  tone?: "default" | "warn" | "work" | "active";
  title?: string;
  onClick?: () => void;
  name: string;
  iconOnly?: boolean;
}) {
  const className = cn(
    "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border text-xs leading-none",
    props.iconOnly ? "w-6 justify-center" : "px-2",
    props.tone === "warn" && "border-warning/40 bg-warning/10 text-warning-foreground",
    props.tone === "work" && "border-info/40 bg-info/10 text-info-foreground",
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

function OriginChip({
  projection,
  environmentId,
}: {
  projection: ProjectionLike;
  environmentId: string;
}) {
  const boardUrl = useZemStore((state) => state.boardUrl);
  const first = projection.messages.find((message) => message.role === "user");
  const origin = zemDetectOrigin(first, boardUrl);
  const senderRef = origin?.senderThreadId
    ? scopeThreadRef(
        environmentId as ScopedThreadRef["environmentId"],
        origin.senderThreadId as ScopedThreadRef["threadId"],
      )
    : null;
  const sender = useThreadShell(senderRef);
  const open = useOpenThread();
  if (!origin) return null;
  const label = sender && origin.label === "another thread" ? sender.title : origin.label;
  return (
    <>
      <Chip
        name="origin"
        title="Who started this thread"
        {...(senderRef && sender ? { onClick: () => open(senderRef) } : {})}
      >
        <LinkIcon className="size-3" />
        Started by {label}
      </Chip>
      {origin.boardLink ? (
        <Chip
          name="origin-board"
          title={origin.boardLink}
          onClick={() => openUrl(origin.boardLink!)}
        >
          <KanbanSquareIcon className="size-3" />
          Board card
        </Chip>
      ) : null}
    </>
  );
}

function CostChip({ projection }: { projection: ProjectionLike }) {
  const config = useZemStore();
  const totals = zemSumTokens(projection.providerTurns);
  if (totals.turns === 0) return null;
  const cost = zemCostUsd(totals, config);
  const heavy = totals.input + totals.output >= config.heavyTokens;
  return (
    <Chip
      name="cost"
      tone={heavy ? "warn" : "default"}
      title={`${totals.turns} turns with usage reported · ${totals.input.toLocaleString()} input (${totals.cached.toLocaleString()} cached) · ${totals.output.toLocaleString()} output${cost === null ? " · set prices in Labs → Oz Lab for a $ estimate" : ""}`}
    >
      <CoinsIcon className="size-3" />
      {zemCompact(totals.input)} in · {zemCompact(totals.output)} out
      {cost !== null ? ` · ≈ $${cost.toFixed(2)}` : ""}
    </Chip>
  );
}

function AppendToggle({
  target,
  text,
  name,
  icon,
  label,
}: {
  target: ComposerThreadTarget;
  text: string;
  name: string;
  icon: React.ReactNode;
  label: string;
}) {
  const prompt = useComposerDraftStore(() => readComposerDraftPrompt(target) ?? "");
  const on = prompt.includes(text);
  return (
    <Chip
      name={name}
      tone={on ? "active" : "default"}
      title={
        on ? "Added to your next message. Click to remove." : `Adds to your next message: "${text}"`
      }
      onClick={() => {
        const current = readComposerDraftPrompt(target) ?? "";
        const next = on
          ? current.replace(`\n\n${text}`, "").replace(text, "")
          : `${current}${current.trim().length > 0 ? "\n\n" : ""}${text}`;
        useComposerDraftStore.getState().setPrompt(target, next);
      }}
    >
      {icon}
      {label}
    </Chip>
  );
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

function LabelChips({ threadKey }: { threadKey: string }) {
  const labels = useZemStore((state) => state.threadLabels[threadKey]) ?? [];
  const setLabels = (next: readonly string[]) => {
    const all = { ...useZemStore.getState().threadLabels };
    if (next.length === 0) delete all[threadKey];
    else all[threadKey] = next;
    useZemStore.getState().update({ threadLabels: all });
  };
  return (
    <>
      {labels.map((label) => (
        <Chip
          key={label}
          name="label"
          title={`Remove the label ${label}`}
          onClick={() => setLabels(labels.filter((item) => item !== label))}
        >
          #{label}
          <XIcon className="size-3 opacity-60" />
        </Chip>
      ))}
      <Chip
        name="label-add"
        title="Add a label to this thread"
        onClick={() => {
          const raw = window.prompt("Label for this thread (comma separated for several)");
          if (!raw) return;
          const added = raw
            .split(",")
            .map((label) => label.trim().replace(/^#/, "").toLowerCase())
            .filter((label) => label.length > 0 && label.length <= 32);
          setLabels([...new Set([...labels, ...added])]);
        }}
      >
        <TagIcon className="size-3" />
        Label
      </Chip>
    </>
  );
}

export function ZemThreadChrome(props: {
  environmentId: string | null;
  threadId: string | null;
  project: ZemProjectLike | null;
  projection: ProjectionLike | null;
  composerTarget: ComposerThreadTarget | null;
}) {
  const flags = useZemStore((state) => state.flags);
  const config = useZemStore();
  const [now, setNow] = useState(() => new Date());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-minute timer so the day-off banner flips at midnight
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const currentKey =
    props.environmentId && props.threadId ? `${props.environmentId}:${props.threadId}` : null;
  // Oz Lab Kanban: remember the Board card a thread was started from, for its card.
  const firstUserText = props.projection?.messages.find((message) => message.role === "user")?.text;
  const originBoardLink = flags.kanban ? zemFindBoardLink(firstUserText, config.boardUrl) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- caches the origin Board link for the Kanban card
  useEffect(() => {
    if (currentKey && originBoardLink) {
      useZemStore.getState().rememberBoardLink(currentKey, originBoardLink);
    }
  }, [currentKey, originBoardLink]);
  const group = props.project ? zemProjectGroup(props.project, config) : null;
  const guard =
    flags.workdayGuard && props.project && zemProjectGuarded(props.project, config)
      ? zemIsGuardedDay(now, config)
      : { guarded: false, dayName: "" };

  const chips: React.ReactNode[] = [];
  if (flags.projectTint && group === "work") {
    chips.push(
      <Chip key="group" name="group" tone="work">
        Work
      </Chip>,
    );
  }
  if (flags.originChip && props.projection && props.environmentId) {
    chips.push(
      <OriginChip key="origin" projection={props.projection} environmentId={props.environmentId} />,
    );
  }
  if (flags.threadLabels && currentKey) {
    chips.push(<LabelChips key="labels" threadKey={currentKey} />);
  }
  if (flags.costHints && props.projection) {
    chips.push(<CostChip key="cost" projection={props.projection} />);
  }
  const actions: React.ReactNode[] = [];
  if (flags.pingButtons && props.composerTarget) {
    actions.push(
      <AppendToggle
        key="ping"
        name="ping"
        target={props.composerTarget}
        text={config.pingText}
        icon={<BellRingIcon className="size-3" />}
        label="Ping me when done"
      />,
      <AppendToggle
        key="board-ask"
        name="board-ask"
        target={props.composerTarget}
        text={config.boardText}
        icon={<KanbanSquareIcon className="size-3" />}
        label="Ask via Board"
      />,
    );
  }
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
        <PanelRightIcon className="size-3" />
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

  if (chips.length + actions.length === 0) {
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
      {chips}
      <span className="flex-1" />
      {actions}
    </div>
  );

  return strip;
}
