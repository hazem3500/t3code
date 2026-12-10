/* oxlint-disable t3code/no-untranslated-copy -- Zem lab is a personal, English-only fork layer */
import {
  parseScopedThreadKey,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRingIcon,
  CalendarOffIcon,
  CoinsIcon,
  KanbanSquareIcon,
  LinkIcon,
  PlusIcon,
  XIcon,
  TagIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";

import {
  readComposerDraftPrompt,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "../composerDraftStore";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { cn, isMacPlatform } from "../lib/utils";
import { useThreadShell } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  useZemFlag,
  useZemStore,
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

export function ZemStatusDot({ tone }: { tone: ThreadStatusTone }) {
  return (
    <span
      aria-hidden
      data-zem-dot={tone}
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        tone === "running" && "animate-pulse bg-success",
        tone === "waiting" && "bg-warning",
        tone === "failed" && "bg-destructive",
        tone === "idle" && "bg-muted-foreground/30",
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

/** Adds a thread to the tab bar (used by Ctrl/Cmd+click in the sidebar). */
export function zemOpenInTab(ref: ScopedThreadRef) {
  const key = scopedThreadKey(ref);
  const { tabs, update } = useZemStore.getState();
  if (!tabs.includes(key)) update({ tabs: [...tabs, key] });
}

function ZemTab(props: {
  tabKey: string;
  active: boolean;
  preview?: boolean;
  onClose?: () => void;
  onPin?: () => void;
  onDragStart?: (event: DragEvent) => void;
  onDrop?: (event: DragEvent) => void;
}) {
  const ref = parseScopedThreadKey(props.tabKey);
  const thread = useThreadShell(ref);
  const open = useOpenThread();
  const title = thread?.title ?? "Thread";
  return (
    <div
      role="tab"
      aria-selected={props.active}
      data-zem-tab={props.tabKey}
      draggable={!props.preview}
      onDragStart={props.onDragStart}
      onDragOver={(event) => event.preventDefault()}
      onDrop={props.onDrop}
      onAuxClick={(event) => {
        if (event.button === 1) props.onClose?.();
      }}
      className={cn(
        "group/zemtab flex h-7 max-w-52 min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs",
        props.active
          ? "border-border bg-background text-foreground shadow-xs"
          : "border-transparent text-muted-foreground hover:bg-accent/60",
        props.preview && "border-dashed italic",
      )}
      onClick={() => ref && open(ref)}
    >
      <ZemStatusDot tone={threadTone(thread)} />
      <span className="min-w-0 truncate">{title}</span>
      {props.preview ? (
        <button
          type="button"
          aria-label="Keep this thread as a tab"
          className="rounded p-0.5 hover:bg-accent"
          onClick={(event) => {
            event.stopPropagation();
            props.onPin?.();
          }}
        >
          <PlusIcon className="size-3" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Close ${title}`}
          className="rounded p-0.5 opacity-60 hover:bg-accent hover:opacity-100"
          onClick={(event) => {
            event.stopPropagation();
            props.onClose?.();
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  );
}

export function ZemThreadTabs({ currentKey }: { currentKey: string | null }) {
  const enabled = useZemFlag("threadTabs");
  const tabs = useZemStore((state) => state.tabs);
  const update = useZemStore((state) => state.update);
  const open = useOpenThread();
  const dragKey = useRef<string | null>(null);

  const closeTab = (key: string) => {
    const index = tabs.indexOf(key);
    const next = tabs.filter((tab) => tab !== key);
    update({ tabs: next });
    if (key === currentKey) {
      const neighbour = next[Math.min(index, next.length - 1)];
      const ref = neighbour ? parseScopedThreadKey(neighbour) : null;
      if (ref) open(ref);
    }
  };

  // Mod+Alt+←/→ cycles tabs, Mod+Alt+1…9 jumps, Mod+Alt+W closes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for tab shortcuts while mounted
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (!mod || !event.altKey) return;
      const { tabs: list } = useZemStore.getState();
      if (list.length === 0) return;
      const index = currentKey ? list.indexOf(currentKey) : -1;
      let target: string | undefined;
      if (event.key === "ArrowRight") target = list[(index + 1) % list.length];
      else if (event.key === "ArrowLeft") target = list[(index - 1 + list.length) % list.length];
      else if (/^Digit[1-9]$/.test(event.code)) target = list[Number(event.code.slice(5)) - 1];
      else if (event.code === "KeyW" && currentKey && list.includes(currentKey)) {
        event.preventDefault();
        closeTab(currentKey);
        return;
      }
      const ref = target ? parseScopedThreadKey(target) : null;
      if (!ref) return;
      event.preventDefault();
      open(ref);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  if (!enabled) return null;
  const showPreview = currentKey !== null && !tabs.includes(currentKey);
  if (tabs.length === 0 && !showPreview) return null;
  return (
    <div
      role="tablist"
      aria-label="Open threads"
      data-zem="thread-tabs"
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 bg-muted/30 px-3 py-1"
    >
      {tabs.map((key) => (
        <ZemTab
          key={key}
          tabKey={key}
          active={key === currentKey}
          onClose={() => closeTab(key)}
          onDragStart={(event) => {
            dragKey.current = key;
            event.dataTransfer.effectAllowed = "move";
          }}
          onDrop={(event) => {
            event.preventDefault();
            const from = dragKey.current;
            dragKey.current = null;
            if (!from || from === key) return;
            const next = tabs.filter((tab) => tab !== from);
            next.splice(next.indexOf(key), 0, from);
            update({ tabs: next });
          }}
        />
      ))}
      {showPreview ? (
        <ZemTab
          tabKey={currentKey}
          active
          preview
          onPin={() => update({ tabs: [...tabs, currentKey] })}
        />
      ) : null}
    </div>
  );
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
}) {
  const className = cn(
    "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-2xs leading-none",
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
      title={`${totals.turns} turns with usage reported · ${totals.input.toLocaleString()} input (${totals.cached.toLocaleString()} cached) · ${totals.output.toLocaleString()} output${cost === null ? " · set prices in Labs → Zem lab for a $ estimate" : ""}`}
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
  const group = props.project ? zemProjectGroup(props.project, config) : null;
  const guard =
    flags.workdayGuard && group === "work"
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
  if (flags.boardPanel) {
    actions.push(
      <Chip
        key="board"
        name="board"
        title="Open the Board panel (Mod+Shift+B)"
        onClick={() => config.setBoardOpen(!config.boardOpen)}
      >
        <KanbanSquareIcon className="size-3" />
        Board
      </Chip>,
    );
  }

  const strip =
    chips.length + actions.length === 0 && !guard.guarded ? null : (
      <div
        data-zem="thread-strip"
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/60 px-3 py-1.5 sm:px-5"
      >
        {guard.guarded ? (
          <Chip name="guard" tone="warn" title="Zem lab: workday guard">
            <CalendarOffIcon className="size-3" />
            {guard.dayName}: work day off. Sending will ask first.
          </Chip>
        ) : null}
        {chips}
        <span className="flex-1" />
        {actions}
      </div>
    );

  return (
    <>
      <ZemThreadTabs currentKey={currentKey} />
      {strip}
    </>
  );
}
