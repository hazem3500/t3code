/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the side view beside a thread: the newest picture or live preview, one plain
 * sentence, the one thing to do next, and everything else folded into one quiet line.
 * A column on wide windows, a strip that pulls open as a sheet on phones. Nothing to say: nothing.
 */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import {
  changeSummary,
  deriveSideView,
  latestHero,
  openPullRequests,
  pendingDecisions,
  pullRequestWords,
  todoProgress,
  type SideViewAction,
  type SideViewChanges,
  type SideViewMessage,
  type SideViewModel,
  type SideViewPullRequest,
  type SideViewRuntimeRequest,
  type SideViewTurnItem,
} from "@t3tools/client-runtime/thread-side-view";
import type { AssetResource } from "@t3tools/contracts/assets";
import type { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { visibleThreadPullRequests } from "@t3tools/shared/threadPullRequests";
import { useNavigate } from "@tanstack/react-router";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  FileDiffIcon,
  GlobeIcon,
  ImageIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { observeResize } from "~/lib/observeResize";
import { useAssetUrls } from "~/assets/assetUrls";
import { openExpandedImagePreview } from "~/components/chat/ExpandedImageDialog";
import { Button } from "~/components/ui/button";
import { useOpenLink } from "~/browser/useOpenLink";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { useStableCallback } from "~/hooks/useStableCallback";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import {
  useDescendantSubagentShells,
  useQuietThreadProjection,
  useThreadShell,
} from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";

import { openDesignMode, registerDesignModeFallback } from "./designMode";
import { useSideViewUi, zemToggleSideView } from "./sideViewState";
import { useZemFlag } from "./store";

const EMPTY: ReadonlyArray<never> = [];
const NO_RESOURCES: ReadonlyArray<AssetResource> = [];

/** Everything the content shows, already resolved: this is what the demo and tests feed. */
export interface SideViewContent {
  readonly model: SideViewModel;
  /** The picture's address once it resolved; null while it loads. */
  readonly pictureSrc: string | null;
  readonly pictureName: string;
  readonly previewUrl: string | null;
  readonly changes: SideViewChanges;
  readonly pullRequests: ReadonlyArray<{
    readonly key: string;
    readonly title: string;
    readonly words: string;
  }>;
  readonly workers: ReadonlyArray<{ readonly id: string; readonly title: string }>;
}

export interface SideViewHandlers {
  readonly onAction: (action: SideViewAction) => void;
  readonly onOpenHero: () => void;
  readonly onOpenChanges: () => void;
  readonly onOpenPullRequest: (key: string) => void;
  readonly onOpenWorker: (id: string) => void;
}

function pullRequestOf(link: ThreadPullRequestLink): SideViewPullRequest {
  const snap = link.snapshot;
  return {
    key: `${link.host}:${link.repository}#${link.number}`,
    number: link.number,
    title: snap?.title ?? null,
    state: snap?.state ?? "open",
    isDraft: snap?.isDraft ?? false,
    checks: snap?.checksState ?? null,
    review: snap?.reviewDecision ?? null,
    mergeability: snap?.mergeability ?? null,
    updatedAt: snap?.updatedAt ?? link.linkedAt,
  };
}

/** Reads the thread and builds what the view shows; null while there is nothing to show. */
function useSideView(threadRef: ScopedThreadRef) {
  const shell = useThreadShell(threadRef);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const workers = useDescendantSubagentShells(threadRef);
  const messages = (projection?.messages ?? EMPTY) as ReadonlyArray<SideViewMessage>;
  const hero = latestHero(messages);
  const attachmentId =
    hero?.kind === "picture" && hero.picture.kind === "attachment" ? hero.picture.id : null;
  const resolved = useAssetUrls(
    threadRef.environmentId,
    attachmentId === null ? NO_RESOURCES : [{ _tag: "attachment", attachmentId }],
  );
  if (shell === null) return null;

  const items = (projection?.turnItems ?? EMPTY) as ReadonlyArray<SideViewTurnItem>;
  const requests = (projection?.runtimeRequests ?? EMPTY) as ReadonlyArray<SideViewRuntimeRequest>;
  const links = visibleThreadPullRequests(shell.pullRequests);
  const pullRequests = links.map(pullRequestOf);
  const changes = changeSummary(items);
  const latest = shell.source.latestVisibleMessage;
  const model = deriveSideView({
    status: resolveThreadListStatus(shell),
    blockedOnThread: shell.blockedOnThreadWait === true,
    decisions: pendingDecisions(requests, items),
    progress: todoProgress(items),
    goal: shell.goal?.objective ?? null,
    title: shell.title,
    error: shell.runtime?.lastError ?? null,
    latestAssistantText: latest?.role === "assistant" ? latest.text : null,
    pullRequests,
    changes,
    hero,
    workers: workers.length,
  });
  if (model === null) return null;

  const picture = hero?.kind === "picture" ? hero.picture : null;
  const content: SideViewContent = {
    model,
    pictureSrc:
      picture === null ? null : picture.kind === "url" ? picture.url : (resolved[0] ?? null),
    pictureName: picture?.name ?? "",
    previewUrl: hero?.kind === "preview" ? hero.url : null,
    changes,
    pullRequests: [...pullRequests]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((pr) => ({
        key: pr.key,
        title: pr.title ?? `#${pr.number}`,
        words: pullRequestWords(pr),
      })),
    workers: workers.map((worker) => ({ id: worker.id, title: worker.title })),
  };
  return {
    content,
    links,
    projectId: shell.projectId as ProjectId,
    open: openPullRequests(pullRequests),
  };
}

function useSideViewHandlers(
  threadRef: ScopedThreadRef,
  data: NonNullable<ReturnType<typeof useSideView>>,
  onFocusComposer: () => void,
  afterAction: () => void,
): SideViewHandlers {
  const navigate = useNavigate();
  const { content, links, projectId, open } = data;
  const openPullRequest = (key: string) => {
    const link = links.find(
      (candidate) => `${candidate.host}:${candidate.repository}#${candidate.number}` === key,
    );
    if (link === undefined) return;
    useRightPanelStore.getState().openPullRequest(threadRef, {
      projectId,
      host: link.host,
      repository: link.repository,
      number: link.number,
      url: link.url,
    });
  };
  const openHero = () => {
    if (content.previewUrl !== null) {
      openDesignMode({ kind: "preview", threadRef, url: content.previewUrl });
    } else if (content.pictureSrc !== null) {
      openDesignMode({
        kind: "image",
        threadRef,
        src: content.pictureSrc,
        name: content.pictureName,
      });
    } else {
      useRightPanelStore.getState().open(threadRef, "diff");
    }
    afterAction();
  };
  return {
    onAction: (action) => {
      switch (action.kind) {
        case "answer":
        case "approve":
        case "continue":
          onFocusComposer();
          break;
        case "merge":
        case "openPullRequest": {
          const top = links
            .map((link) => `${link.host}:${link.repository}#${link.number}`)
            .find((key) => key === open[0]?.key);
          if (top !== undefined) openPullRequest(top);
          break;
        }
        case "open":
          openHero();
          return;
      }
      afterAction();
    },
    onOpenHero: openHero,
    onOpenChanges: () => {
      useRightPanelStore.getState().open(threadRef, "diff");
      afterAction();
    },
    onOpenPullRequest: (key) => {
      openPullRequest(key);
      afterAction();
    },
    onOpenWorker: (workerId) => {
      openSideThread({
        threadRef: scopeThreadRef(threadRef.environmentId, workerId as ThreadId),
        panelRef: threadRef,
        intent: "primary",
        navigate: (ref) =>
          void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) }),
      });
      afterAction();
    },
  };
}

/** Image viewer and preview page: what answers `openDesignMode` until Design mode registers. */
function useDesignFallback(threadRef: ScopedThreadRef) {
  const openLink = useOpenLink(threadRef);
  const openPage = useStableCallback((url: string) => openLink(url));
  const threadKey = scopedThreadKey(threadRef);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the fallback with the Design mode door while the side view is on screen
  useEffect(
    () =>
      registerDesignModeFallback((target) => {
        if (target.kind === "image") {
          openExpandedImagePreview(threadKey, {
            images: [{ src: target.src, name: target.name }],
            index: 0,
          });
        } else {
          void openPage(target.url).catch(() => undefined);
        }
      }),
    [threadKey, openPage],
  );
}

function canEmbed(url: string): boolean {
  try {
    const target = new URL(url);
    if (window.location.protocol !== "https:") return true;
    return (
      target.protocol === "https:" ||
      target.hostname === "localhost" ||
      target.hostname === "127.0.0.1"
    );
  } catch {
    return false;
  }
}

const FRAME_WIDTH = 1280;
const FRAME_HEIGHT = 960;

/** A live page drawn at desktop size and scaled to the width it has. Looks only; no input. */
function ScaledPage(props: { readonly url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the box so the page scales to its width
  useEffect(() => {
    const element = box.current;
    if (element === null) return;
    return observeResize(element, ([entry]) => {
      if (entry) setScale(entry.contentRect.width / FRAME_WIDTH);
    });
  }, []);
  return (
    <div ref={box} className="aspect-4/3 w-full overflow-hidden bg-background">
      <iframe
        src={props.url}
        title="Live preview"
        loading="lazy"
        tabIndex={-1}
        sandbox="allow-scripts"
        className="pointer-events-none block origin-top-left border-0"
        style={{ width: FRAME_WIDTH, height: FRAME_HEIGHT, transform: `scale(${scale})` }}
      />
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function Hero(props: {
  readonly content: SideViewContent;
  readonly onOpen: () => void;
  readonly live: boolean;
}) {
  const { content } = props;
  const frame =
    "group relative block w-full overflow-hidden rounded-2xl bg-muted/50 text-left ring-1 ring-inset ring-foreground/8 outline-none transition-[box-shadow,scale] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:scale-[0.99]";
  if (content.pictureSrc !== null) {
    return (
      <button
        type="button"
        className={frame}
        onClick={props.onOpen}
        aria-label="Open this picture in Design mode"
      >
        <img
          src={content.pictureSrc}
          alt={content.pictureName}
          draggable={false}
          className="aspect-4/3 w-full object-cover object-top"
        />
        <OpenHint />
      </button>
    );
  }
  if (content.model.hero?.kind === "picture") {
    return (
      <div className={cn(frame, "grid aspect-4/3 place-items-center")} aria-busy>
        <ImageIcon className="size-6 text-muted-foreground/60" />
      </div>
    );
  }
  if (content.previewUrl !== null) {
    return (
      <button
        type="button"
        className={frame}
        onClick={props.onOpen}
        aria-label="Open the live preview in Design mode"
      >
        {props.live && canEmbed(content.previewUrl) ? (
          <ScaledPage url={content.previewUrl} />
        ) : (
          <span className="grid aspect-4/3 w-full place-items-center gap-1 p-4 text-center">
            <GlobeIcon className="mx-auto size-6 text-muted-foreground/70" />
            <span className="max-w-full truncate text-sm text-muted-foreground">
              {hostOf(content.previewUrl)}
            </span>
          </span>
        )}
        <OpenHint />
      </button>
    );
  }
  return (
    <button type="button" className={cn(frame, "px-4 py-4")} onClick={props.onOpen}>
      <span className="flex items-start gap-3">
        <FileDiffIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0">
          <span className="block text-base leading-6 text-pretty">{content.model.changeWords}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
            +{content.changes.additions} −{content.changes.deletions}
          </span>
        </span>
      </span>
    </button>
  );
}

function OpenHint() {
  return (
    <span className="pointer-events-none absolute right-2 bottom-2 rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium text-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:hidden">
      Open in Design
    </span>
  );
}

function Folded(props: {
  readonly content: SideViewContent;
  readonly handlers: SideViewHandlers;
  readonly hasHero: boolean;
}) {
  const { content, handlers } = props;
  const [open, setOpen] = useState(false);
  if (content.model.folded === "") return null;
  const row =
    "flex min-h-8 w-full min-w-0 items-baseline gap-3 rounded-md px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:items-center";
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="-mx-2 flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11"
      >
        <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        <span className="tabular-nums">{content.model.folded}</span>
      </button>
      {open ? (
        <div className="-mx-2 pb-1">
          {content.pullRequests.map((pr) => (
            <button
              key={pr.key}
              type="button"
              className={row}
              onClick={() => handlers.onOpenPullRequest(pr.key)}
            >
              <span className="min-w-0 flex-1 truncate">{pr.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{pr.words}</span>
            </button>
          ))}
          {content.workers.map((worker) => (
            <button
              key={worker.id}
              type="button"
              className={row}
              onClick={() => handlers.onOpenWorker(worker.id)}
            >
              <span className="min-w-0 flex-1 truncate">{worker.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">Helper</span>
            </button>
          ))}
          {content.changes.files > 0 && props.hasHero ? (
            <button type="button" className={row} onClick={handlers.onOpenChanges}>
              <span className="min-w-0 flex-1 truncate">{content.model.changeWords}</span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                +{content.changes.additions} −{content.changes.deletions}
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The full content: picture, sentence, button, folded line. One column, generous space. */
export function SideViewBody(props: {
  readonly content: SideViewContent;
  readonly handlers: SideViewHandlers;
  readonly live?: boolean;
  readonly children?: ReactNode;
}) {
  const { content, handlers } = props;
  const { model } = content;
  return (
    <div className="flex flex-col gap-4">
      {model.hero !== null || content.changes.files > 0 ? (
        <Hero content={content} onOpen={handlers.onOpenHero} live={props.live !== false} />
      ) : null}
      {model.sentence !== "" ? (
        <p className="text-base leading-6 text-pretty text-foreground">{model.sentence}</p>
      ) : null}
      {model.action !== null ? (
        <Button
          size="lg"
          className="w-full"
          onClick={() => handlers.onAction(model.action as SideViewAction)}
        >
          {model.action.label}
        </Button>
      ) : null}
      <Folded content={content} handlers={handlers} hasHero={model.hero !== null} />
      {props.children}
    </div>
  );
}

export function SideViewColumn(props: {
  readonly content: SideViewContent;
  readonly handlers: SideViewHandlers;
  readonly onClose: () => void;
}) {
  return (
    <aside
      aria-label="Side view"
      data-zem="side-view"
      className="relative flex w-80 shrink-0 flex-col overflow-y-auto overscroll-contain border-l border-border/60 bg-background px-5 pt-11 pb-6"
    >
      <button
        type="button"
        aria-label="Put the side view away"
        onClick={props.onClose}
        className="absolute top-2 right-2 grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <XIcon className="size-3.5" />
      </button>
      <SideViewBody content={props.content} handlers={props.handlers} />
    </aside>
  );
}

const SHEET_EASE = "transform 320ms cubic-bezier(0.32, 0.72, 0, 1)";
const DRAG_START_PX = 6;

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Moves the sheet and its scrim by transform and opacity only; nothing here lays out. */
function placeSheet(
  panel: HTMLElement | null,
  scrim: HTMLElement | null,
  progress: number,
  height: number,
  animate: boolean,
) {
  const transition = animate && !reducedMotion() ? SHEET_EASE : "none";
  if (panel !== null) {
    panel.style.transition = transition;
    panel.style.transform = `translateY(${(progress - 1) * height}px)`;
  }
  if (scrim !== null) {
    scrim.style.transition = animate && !reducedMotion() ? "opacity 320ms ease-out" : "none";
    scrim.style.opacity = String(Math.min(1, Math.max(0, progress)));
    scrim.style.pointerEvents = progress > 0.5 ? "auto" : "none";
  }
}

/**
 * The strip stays in the page; the sheet hangs from it. The sheet is always laid out and only
 * moves by transform, so a drag follows the hand one to one and a release carries its speed.
 */
export function SideViewSheet(props: {
  readonly content: SideViewContent;
  readonly handlers: SideViewHandlers;
  readonly expanded: boolean;
  readonly onExpandedChange: (expanded: boolean) => void;
}) {
  const { content, handlers, expanded } = props;
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    readonly pointerId: number;
    readonly startY: number;
    readonly startProgress: number;
    readonly height: number;
    lastY: number;
    lastT: number;
    velocity: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [everOpened, setEverOpened] = useState(expanded);
  if (expanded && !everOpened) setEverOpened(true);

  const scrim = useRef<HTMLDivElement>(null);
  const place = (progress: number, height: number, animate: boolean) =>
    placeSheet(panel.current, scrim.current, progress, height, animate);

  const begin = (event: React.PointerEvent, fromProgress: number) => {
    const element = panel.current;
    if (element === null || (event.target as HTMLElement).closest("[data-no-drag]")) return;
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startProgress: fromProgress,
      height: element.offsetHeight,
      lastY: event.clientY,
      lastT: event.timeStamp,
      velocity: 0,
      moved: false,
    };
  };
  const move = (event: React.PointerEvent) => {
    const state = drag.current;
    if (state === null || state.pointerId !== event.pointerId) return;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.abs(dy) < DRAG_START_PX) return;
    if (!state.moved) {
      state.moved = true;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      setEverOpened(true);
    }
    const dt = Math.max(1, event.timeStamp - state.lastT);
    state.velocity = state.velocity * 0.6 + ((event.clientY - state.lastY) / dt) * 0.4;
    state.lastY = event.clientY;
    state.lastT = event.timeStamp;
    const raw = state.startProgress + dy / state.height;
    // Past either end the sheet gives only a little, like a stretched sheet of rubber.
    const progress = raw < 0 ? raw * 0.2 : raw > 1 ? 1 + (raw - 1) * 0.2 : raw;
    place(progress, state.height, false);
  };
  const end = (event: React.PointerEvent) => {
    const state = drag.current;
    drag.current = null;
    if (state === null || state.pointerId !== event.pointerId || !state.moved) return;
    suppressClick.current = true;
    const raw = state.startProgress + (event.clientY - state.startY) / state.height;
    const projected = raw + (state.velocity * 200) / state.height;
    const open = projected > 0.5;
    place(open ? 1 : 0, state.height, true);
    props.onExpandedChange(open);
  };

  // Keeps the sheet's resting place right after content or size changes (no drag in flight).
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- places the sheet by transform from the expanded flag and keeps it right when its height changes
  useEffect(() => {
    const element = panel.current;
    if (element === null) return;
    placeSheet(element, scrim.current, expanded ? 1 : 0, element.offsetHeight, true);
    return observeResize(element, () => {
      if (drag.current === null) {
        placeSheet(element, scrim.current, expanded ? 1 : 0, element.offsetHeight, false);
      }
    });
  }, [expanded]);

  const onExpandedChange = props.onExpandedChange;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape puts the sheet away while it is open
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onExpandedChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, onExpandedChange]);

  const { model } = content;
  const thumb =
    content.pictureSrc !== null ? (
      <img
        src={content.pictureSrc}
        alt=""
        draggable={false}
        className="size-10 shrink-0 rounded-lg object-cover object-top ring-1 ring-inset ring-foreground/8"
      />
    ) : (
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground">
        {content.previewUrl !== null ? (
          <GlobeIcon className="size-4" />
        ) : (
          <FileDiffIcon className="size-4" />
        )}
      </span>
    );

  return (
    <>
      <div
        ref={scrim}
        aria-hidden
        className="pointer-events-none fixed inset-0 z-30 bg-black/20 opacity-0"
        onClick={() => onExpandedChange(false)}
      />
      {/* The strip's own height is the page space it takes; the sheet hangs from its top edge. */}
      <div
        data-zem="side-view"
        className="relative z-40 h-14 shrink-0 [clip-path:inset(0_-24px_-100vh_-24px)]"
      >
        <div
          ref={panel}
          className="absolute inset-x-0 top-0 flex flex-col rounded-b-3xl bg-background shadow-2xl ring-1 ring-foreground/8"
          style={{ transform: "translateY(-100%)", transition: "none" }}
        >
          <div
            inert={!expanded}
            className="max-h-[min(74dvh,36rem)] overflow-y-auto overscroll-contain px-4 pt-4 pb-2"
          >
            {everOpened ? <SideViewBody content={content} handlers={handlers} live /> : null}
          </div>
          <div
            onPointerDown={(event) => begin(event, 1)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            className="grid h-7 shrink-0 touch-none place-items-center"
          >
            <span aria-hidden className="h-1 w-9 rounded-full bg-foreground/15" />
          </div>
        </div>
        <div
          onPointerDown={(event) => begin(event, 0)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          className={cn(
            "absolute inset-0 flex touch-none items-center gap-3 border-b border-border/60 bg-background px-3 transition-opacity duration-150",
            expanded && "pointer-events-none opacity-0",
          )}
        >
          <button
            type="button"
            aria-expanded={expanded}
            aria-label="Show the side view"
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              props.onExpandedChange(true);
            }}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {thumb}
            <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug text-pretty text-foreground">
              {model.sentence || model.changeWords}
            </span>
          </button>
          {model.action !== null ? (
            <Button
              size="sm-touch"
              data-no-drag
              className="shrink-0"
              onClick={() => handlers.onAction(model.action as SideViewAction)}
            >
              {model.action.label}
            </Button>
          ) : (
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * `placement` says which of the two ChatView mounts this is; each shows only in its own window
 * size, so one thread never carries both. The column needs room: a wide window and no right
 * panel beside the chat.
 */
export function ZemSideView(props: {
  readonly threadRef: ScopedThreadRef | null;
  readonly placement: "column" | "strip";
  readonly rightPanelOpen: boolean;
  readonly onFocusComposer: () => void;
}) {
  const enabled = useZemFlag("sideView");
  const wide = useMediaQuery("xl");
  const column = wide && !props.rightPanelOpen;
  if (!enabled || props.threadRef === null) return null;
  if ((props.placement === "column") !== column) return null;
  return (
    <SideViewMounted
      key={scopedThreadKey(props.threadRef)}
      threadRef={props.threadRef}
      placement={props.placement}
      onFocusComposer={props.onFocusComposer}
    />
  );
}

function SideViewMounted(props: {
  readonly threadRef: ScopedThreadRef;
  readonly placement: "column" | "strip";
  readonly onFocusComposer: () => void;
}) {
  const { threadRef } = props;
  const key = scopedThreadKey(threadRef);
  const hidden = useSideViewUi((state) => state.hidden[key] === true);
  const expanded = useSideViewUi((state) => state.expanded[key] === true);
  const data = useSideView(threadRef);
  useDesignFallback(threadRef);
  if (hidden || data === null) return null;
  return (
    <SideViewConnected
      threadRef={threadRef}
      data={data}
      placement={props.placement}
      expanded={expanded}
      onFocusComposer={props.onFocusComposer}
    />
  );
}

function SideViewConnected(props: {
  readonly threadRef: ScopedThreadRef;
  readonly data: NonNullable<ReturnType<typeof useSideView>>;
  readonly placement: "column" | "strip";
  readonly expanded: boolean;
  readonly onFocusComposer: () => void;
}) {
  const key = scopedThreadKey(props.threadRef);
  const setExpanded = (value: boolean) => useSideViewUi.getState().setExpanded(key, value);
  const handlers = useSideViewHandlers(props.threadRef, props.data, props.onFocusComposer, () =>
    setExpanded(false),
  );
  return props.placement === "column" ? (
    <SideViewColumn
      content={props.data.content}
      handlers={handlers}
      onClose={() => zemToggleSideView(props.threadRef)}
    />
  ) : (
    <SideViewSheet
      content={props.data.content}
      handlers={handlers}
      expanded={props.expanded}
      onExpandedChange={setExpanded}
    />
  );
}
