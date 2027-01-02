/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import {
  parseScopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  BellDotIcon,
  SquareKanbanIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { canShareWithGuestAtom } from "../components/chat/guestShareAvailability";
import { ProjectFavicon } from "../components/ProjectFavicon";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { contextMenuSourceOf } from "../contextMenuSource";
import { observeResize } from "../lib/observeResize";
import { useThreadActionMenu } from "../hooks/useThreadActionMenu";
import { cn, isMacPlatform } from "../lib/utils";
import { useProject, useProjects, useQuietThreadShells, useThreadShell } from "../state/entities";
import { useZemListedShells } from "./listedShells";
import { waitingElsewhere } from "./threadLinks";
import { zemToggleSideView } from "./sideViewState";
import { isStageViewShown } from "./stage/view";
import { useOpenThread } from "./ZemThreadChrome";
import { useZemFlag, useZemStore } from "./store";
import { ZEM_ALL_SPACE, zemDefaultSpace, zemSpaceResolver } from "./spaces";
import {
  ZEM_PREVIEW_PIN_MS,
  useZemTabs,
  zemBucketsSettled,
  zemBucketsSpaceOf,
  zemSpaceIds,
  zemTabsAdopt,
  zemTabsClose,
  zemTabsMove,
  zemTabsOpenPinned,
  zemTabsPin,
  zemTabsVisible,
  zemTabsVisit,
  zemThreadPath,
  type ZemTabsBucket,
  type ZemTabsState,
} from "./tabs";

// Tabs used to live in the device-wide Oz Lab config; a window with none starts from those.
if (
  typeof sessionStorage !== "undefined" &&
  sessionStorage.getItem("zem-tabs:v1") === null &&
  useZemStore.getState().tabs.length > 0
) {
  useZemTabs.setState({
    legacy: { tabs: [...useZemStore.getState().tabs], preview: null, at: {} },
  });
}

/** Puts a change on the space that holds `key`; a key no space holds goes to the default space. */
function applyTabKey(key: string, change: (state: ZemTabsState) => ZemTabsState) {
  const spaces = useZemStore.getState().spaces;
  const space =
    zemBucketsSpaceOf(useZemTabs.getState().buckets, key) ??
    zemDefaultSpace(spaces)?.id ??
    useZemStore.getState().activeSpace;
  useZemTabs.getState().apply(space, change);
}

function shellsByKey(shells: readonly EnvironmentThreadShell[]) {
  const map = new Map<string, EnvironmentThreadShell>();
  for (const shell of shells)
    map.set(scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)), shell);
  return map;
}

/** The strip's tabs: the active space's, or every space's in space order for All. */
function visibleTabs(
  buckets: Readonly<Record<string, ZemTabsBucket>>,
  spaces: ReturnType<typeof useZemStore.getState>["spaces"],
  activeSpace: string,
) {
  return zemTabsVisible(buckets, zemSpaceIds(spaces, buckets), activeSpace);
}

/** Cmd/Ctrl+click in the sidebar: the thread opens in a pinned tab once its route shows. */
export function zemOpenInTab(ref: ScopedThreadRef) {
  useZemTabs.setState({ pinNext: scopedThreadKey(ref) });
}

type Tone = "running" | "waiting" | "failed" | "idle";

function toneOf(thread: EnvironmentThreadShell | null): Tone {
  if (!thread) return "idle";
  if (thread.hasPendingApprovals || thread.hasPendingUserInput || thread.pendingSubagentRequest)
    return "waiting";
  const status = thread.runtime?.status ?? thread.latestRun?.status;
  if (
    status === "running" ||
    status === "waiting" ||
    status === "starting" ||
    status === "queued" ||
    status === "preparing"
  )
    return "running";
  if (status === "failed") return "failed";
  return "idle";
}

const TONE_LABEL = { running: "Running", waiting: "Waiting on you", failed: "Failed" } as const;

/** Only a thread that needs a look gets a mark; a finished or idle one shows its title alone. */
function TabDot({ tone }: { tone: Exclude<Tone, "idle"> }) {
  return (
    <span
      data-zem-dot={tone}
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        tone === "running" && "bg-info ring-2 ring-info/25",
        tone === "waiting" && "bg-warning",
        tone === "failed" && "bg-destructive",
      )}
    >
      <span className="sr-only">{TONE_LABEL[tone]}</span>
    </span>
  );
}

/** A leading "[from Somewhere]" marker costs the tab its whole width; the tooltip keeps it. */
function tabLabel(title: string) {
  const rest = title.replace(/^(\[[^\]]*\]\s*)+/, "");
  return rest.length > 0 ? rest : title;
}

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

function PathSegment(props: { threadKey: string; current: boolean; onOpen: () => void }) {
  const thread = useThreadShell(parseScopedThreadKey(props.threadKey));
  const title = thread?.title ?? "Thread";
  return props.current ? (
    <span className="min-w-0 truncate">{title}</span>
  ) : (
    <button
      type="button"
      className="min-w-0 max-w-40 shrink truncate rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      aria-label={`Back to ${title}`}
      onClick={(event) => {
        event.stopPropagation();
        props.onOpen();
      }}
    >
      {title}
    </button>
  );
}

function MiddleMenu(props: { keys: readonly string[]; onOpen: (key: string) => void }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <button
            type="button"
            aria-label="Show hidden levels"
            className="shrink-0 rounded-sm px-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={(event) => event.stopPropagation()}
          />
        }
      >
        …
      </MenuTrigger>
      <MenuPopup align="start">
        {props.keys.map((key) => (
          <MiddleItem key={key} threadKey={key} onOpen={() => props.onOpen(key)} />
        ))}
      </MenuPopup>
    </Menu>
  );
}

function MiddleItem(props: { threadKey: string; onOpen: () => void }) {
  const thread = useThreadShell(parseScopedThreadKey(props.threadKey));
  return <MenuItem onClick={props.onOpen}>{thread?.title ?? "Thread"}</MenuItem>;
}

function ZemTitleTab(props: {
  root: string;
  /** Path from the root to the shown thread when this tab is active. */
  path: readonly string[] | null;
  preview: boolean;
  /** The open tabs span several projects, so each one names its own. */
  showProject: boolean;
  onActivate: () => void;
  onOpen: (key: string) => void;
  onClose: () => void;
  onPin: () => void;
  onContextMenu?: ((event: React.MouseEvent<HTMLElement>) => void) | undefined;
  onDragStart: () => void;
  onDrop: () => void;
}) {
  const ref = parseScopedThreadKey(props.root);
  const rootThread = useThreadShell(ref);
  const shownKey = props.path?.at(-1) ?? props.root;
  const shownThread = useThreadShell(parseScopedThreadKey(shownKey));
  const project = useProject(
    rootThread ? scopeProjectRef(rootThread.environmentId, rootThread.projectId) : null,
  );
  const active = props.path !== null;
  const path = props.path ?? [props.root];
  const nested = path.length > 1;
  const title = rootThread?.title ?? "Thread";
  const tone = toneOf(active ? shownThread : rootThread);
  const hint = [title, project?.title, props.preview ? "Preview: double-click to keep" : null]
    .filter(Boolean)
    .join(" · ");
  const segments: ReactNode[] = [];
  if (active && nested) {
    const middle = path.length > 3 ? path.slice(1, -1) : [];
    const shown = path.length > 3 ? [path[0]!, path.at(-1)!] : path;
    shown.forEach((key, index) => {
      if (index > 0) {
        segments.push(
          <span key={`sep-${key}`} aria-hidden className="shrink-0 text-muted-foreground/60">
            ›
          </span>,
        );
      }
      if (index === 1 && middle.length > 0) {
        segments.push(<MiddleMenu key="middle" keys={middle} onOpen={props.onOpen} />);
        segments.push(
          <span key="sep-middle" aria-hidden className="shrink-0 text-muted-foreground/60">
            ›
          </span>,
        );
      }
      segments.push(
        <PathSegment
          key={key}
          threadKey={key}
          current={index === shown.length - 1}
          onOpen={() => props.onOpen(key)}
        />,
      );
    });
  }
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={active ? 0 : -1}
      data-zem-tab={props.root}
      data-zem-tab-preview={props.preview || undefined}
      data-zem-tab-active={active || undefined}
      draggable={!props.preview}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        props.onDragStart();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        props.onDrop();
      }}
      onClick={props.onActivate}
      onDoubleClick={props.onPin}
      onAuxClick={(event) => {
        if (event.button === 1) props.onClose();
      }}
      onMouseDown={(event) => {
        // Middle-click would otherwise start autoscroll in the strip.
        if (event.button === 1) event.preventDefault();
      }}
      onContextMenu={props.onContextMenu}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          props.onActivate();
        }
      }}
      className={cn(
        // The pad behind the label is the hover and focus cue; the underline belongs to the open tab.
        "group/zemtab relative isolate flex h-full cursor-pointer select-none items-center gap-1.5 px-2.5 text-xs font-medium outline-none transition-colors before:absolute before:inset-x-0 before:inset-y-[11px] before:-z-10 before:rounded-md before:transition-colors focus-visible:before:ring-2 focus-visible:before:ring-ring focus-visible:before:ring-inset motion-reduce:transition-none motion-reduce:before:transition-none",
        active
          ? // A fixed cap: the strip is sized by its tabs, so a percentage of it collapses the tab.
            "max-w-[22rem] min-w-32 shrink text-foreground after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-t-full after:bg-foreground sm:min-w-44"
          : "max-w-56 min-w-20 shrink text-muted-foreground hover:text-foreground hover:before:bg-accent",
        props.preview && "italic",
      )}
    >
      {nested && active ? (
        <button
          type="button"
          aria-label="Up one level (Esc or Mod+[)"
          className="-ms-1 shrink-0 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={(event) => {
            event.stopPropagation();
            const parent = path.at(-2);
            if (parent) props.onOpen(parent);
          }}
        >
          <ArrowLeftIcon className="size-3" />
        </button>
      ) : null}
      {props.showProject && project ? (
        <SharedTooltipTrigger
          render={<span className="inline-flex shrink-0 items-center" />}
          label={project.title}
        >
          <ProjectFavicon project={project} className="size-3.5" />
        </SharedTooltipTrigger>
      ) : null}
      {tone === "idle" ? null : <TabDot tone={tone} />}
      {segments.length > 0 ? (
        <span className="flex min-w-0 items-center gap-1" data-zem="tab-path">
          {segments}
        </span>
      ) : (
        <SharedTooltipTrigger
          render={
            <span
              className={cn(
                "min-w-0 truncate",
                // The close button lies over the end of a resting tab's title, which fades under it.
                !active &&
                  "group-focus-within/zemtab:[mask-image:linear-gradient(to_left,transparent_1.25rem,black_2rem)] group-hover/zemtab:[mask-image:linear-gradient(to_left,transparent_1.25rem,black_2rem)]",
              )}
            />
          }
          label={hint}
        >
          {tabLabel(title)}
        </SharedTooltipTrigger>
      )}
      <button
        type="button"
        aria-label={`Close ${title}`}
        className={cn(
          "shrink-0 rounded-sm p-0.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          // Resting tabs keep no room for it, so their titles get the width and the gaps stay even.
          active
            ? "-me-1"
            : "absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/zemtab:opacity-100",
        )}
        onClick={(event) => {
          event.stopPropagation();
          props.onClose();
        }}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  );
}

/**
 * The thread tab strip, in the title bar where the thread breadcrumb was. Without the flag, or
 * off a server thread, it renders `fallback` (the upstream header) untouched.
 */
export function ZemTitleTabs(props: {
  currentRef: ScopedThreadRef | null;
  projectCwd: string | null;
  rightPanelOpen: boolean;
  fallback: ReactNode;
}) {
  const enabled = useZemFlag("threadTabs");
  if (!enabled || props.currentRef === null) return props.fallback;
  return <ZemTitleTabStrip {...props} currentRef={props.currentRef} />;
}

function ZemTitleTabStrip(props: {
  currentRef: ScopedThreadRef;
  projectCwd: string | null;
  rightPanelOpen: boolean;
}) {
  const open = useOpenThread();
  const navigate = useNavigate();
  const router = useRouter();
  const boardOn = useZemFlag("sideView");
  const shells = useQuietThreadShells();
  const listedShells = useZemListedShells();
  const projects = useProjects();
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const threadSpaces = useZemStore((state) => state.threadSpaces);
  const buckets = useZemTabs((state) => state.buckets);
  const legacy = useZemTabs((state) => state.legacy);
  const apply = useZemTabs((state) => state.apply);
  const currentKey = scopedThreadKey(props.currentRef);
  const byKey = shellsByKey(shells);
  const path = zemThreadPath(currentKey, byKey);
  const root = path[0]!;
  const waiting = waitingElsewhere(
    listedShells,
    (shell) => scopedThreadKey(scopeThreadRef(shell.environmentId, shell.id)) === currentKey,
  );
  const current = useThreadShell(props.currentRef);
  const canShareWithGuest = useAtomValue(canShareWithGuestAtom(props.currentRef.environmentId));
  const { openMenu } = useThreadActionMenu({
    threadRef: props.currentRef,
    projectCwd: props.projectCwd,
    canShareWithGuest,
  });
  const spaceOf = zemSpaceResolver(projects, spaces, { projectSpaces, threadSpaces });
  const fallbackSpace = zemDefaultSpace(spaces)?.id ?? activeSpace;
  const spaceOfKey = (key: string) => {
    const shell = byKey.get(key);
    return (shell ? spaceOf(shell, key) : null) ?? fallbackSpace;
  };
  const rootSpace = zemBucketsSpaceOf(buckets, root) ?? spaceOfKey(root);
  const visible = visibleTabs(buckets, spaces, activeSpace);
  const order = visible.order;
  const rootPreview = buckets[rootSpace]?.preview ?? null;

  // Tabs saved before spaces move into the space of their thread, once threads are loaded.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time migration of saved tabs
  useEffect(() => {
    if (legacy === null || shells.length === 0) return;
    const keyed = shellsByKey(shells);
    const resolve = zemSpaceResolver(projects, spaces, { projectSpaces, threadSpaces });
    const fallback = zemDefaultSpace(spaces)?.id ?? activeSpace;
    const spaceOfSaved = (key: string) => {
      const shell = keyed.get(key);
      return (shell ? resolve(shell, key) : null) ?? fallback;
    };
    useZemTabs.setState((state) => ({
      buckets: zemTabsAdopt(legacy, spaceOfSaved, state.buckets),
      legacy: null,
    }));
  }, [legacy, shells, projects, spaces, projectSpaces, threadSpaces, activeSpace]);

  // Every route change lands in a tab: the pinned one for its root, else the preview. The route
  // also decides the space: a thread opened from another space switches to its own.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the route is the source; tabs follow it
  useEffect(() => {
    const { pinNext } = useZemTabs.getState();
    const space = useZemStore.getState().activeSpace;
    if (pinNext === currentKey) {
      useZemTabs.setState({ pinNext: null });
      apply(rootSpace, (state) => zemTabsOpenPinned(state, root, currentKey), root);
    } else {
      apply(rootSpace, (state) => zemTabsVisit(state, root, currentKey), root);
    }
    if (space !== ZEM_ALL_SPACE && space !== rootSpace)
      useZemStore.getState().update({ activeSpace: rootSpace });
  }, [apply, currentKey, root, rootSpace]);

  // Switching space shows that space's last tab; a space with none leaves the current view alone.
  const seenSpace = useRef(activeSpace);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a space switch moves the view
  useEffect(() => {
    if (seenSpace.current === activeSpace) return;
    seenSpace.current = activeSpace;
    if (activeSpace === ZEM_ALL_SPACE) return;
    // Stage's Home scopes to the space in place; jumping to a tab would leave it.
    if (isStageViewShown(router.state.location.pathname)) return;
    const state = useZemTabs.getState();
    if (zemBucketsSpaceOf(state.buckets, root) === activeSpace) return;
    const last = state.buckets[activeSpace]?.last;
    if (last) {
      const ref = parseScopedThreadKey(last);
      if (ref) open(ref);
    }
  }, [activeSpace, open, root, router]);

  // A preview that stays open long enough becomes a normal tab.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dwell timer for the preview tab
  useEffect(() => {
    if (rootPreview !== root) return;
    const timer = window.setTimeout(
      () => applyTabKey(root, (state) => zemTabsPin(state, root)),
      ZEM_PREVIEW_PIN_MS,
    );
    return () => window.clearTimeout(timer);
  }, [rootPreview, root]);

  // Sending a message in a preview pins it.
  const lastSent = useRef<{ key: string; at: string | null } | null>(null);
  const sentAt = current?.latestUserMessageAt ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a new user message is the pin signal
  useEffect(() => {
    const previous = lastSent.current;
    lastSent.current = { key: currentKey, at: sentAt };
    if (previous?.key === currentKey && sentAt !== null && previous.at !== sentAt) {
      applyTabKey(root, (state) => zemTabsPin(state, root));
    }
  }, [currentKey, root, sentAt]);

  // A settled tab closes unless it is the one on screen; moving away from it closes it then.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- settling happens on the server, the tabs follow
  useEffect(() => {
    const keyed = shellsByKey(shells);
    useZemTabs.setState((state) => {
      const next = zemBucketsSettled(
        state.buckets,
        root,
        (key) => keyed.get(key)?.settledOverride === "settled",
      );
      return next === state.buckets ? state : { buckets: next };
    });
  }, [root, shells]);

  const showProject = new Set(order.map((key) => byKey.get(key)?.projectId)).size > 1;
  const showKey = (key: string) => {
    const ref = parseScopedThreadKey(key);
    if (ref) open(ref);
  };
  const closeTab = (key: string) => {
    const state = useZemTabs.getState();
    const space = zemBucketsSpaceOf(state.buckets, key);
    if (space === null) return;
    const result = zemTabsClose(state.buckets[space]!, key);
    apply(space, () => result.state);
    if (key !== root) return;
    if (result.next) showKey(result.next);
    else void navigate({ to: "/" });
  };
  const up = () => {
    const parent = path.at(-2);
    if (parent) showKey(parent);
  };

  // Mod+Alt+←/→ cycles, Mod+Alt+1…9 jumps, Mod+Alt+W closes; Esc or Mod+[ goes up a level.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener while mounted
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      const now = useZemStore.getState();
      const shown = visibleTabs(useZemTabs.getState().buckets, now.spaces, now.activeSpace);
      const list = shown.order;
      if (mod && !event.altKey && !event.shiftKey && event.key === "[") {
        if (path.length < 2) return;
        event.preventDefault();
        up();
        return;
      }
      if (
        event.key === "Escape" &&
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        path.length > 1 &&
        !isEditable(event.target) &&
        document.querySelector("[role=dialog],[role=menu],[role=listbox]") === null
      ) {
        event.preventDefault();
        up();
        return;
      }
      // With Shift the arrows step spaces instead.
      if (!mod || !event.altKey || event.shiftKey || list.length === 0) return;
      const index = list.indexOf(root);
      let target: string | undefined;
      if (event.key === "ArrowRight") target = list[(index + 1) % list.length];
      else if (event.key === "ArrowLeft") target = list[(index - 1 + list.length) % list.length];
      else if (/^Digit[1-9]$/.test(event.code)) target = list[Number(event.code.slice(5)) - 1];
      else if (event.code === "KeyW" && index >= 0) {
        event.preventDefault();
        closeTab(root);
        return;
      }
      if (!target) return;
      event.preventDefault();
      showKey(shown.at[target] ?? target);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  // Overflow: keep the active tab in view and offer chevrons while the strip scrolls.
  const scroller = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ start: false, end: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the strip's scroll edges
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const measure = () =>
      setOverflow({
        start: node.scrollLeft > 1,
        end: node.scrollLeft + node.clientWidth < node.scrollWidth - 1,
      });
    measure();
    node.addEventListener("scroll", measure, { passive: true });
    const stopObserving = observeResize(node, measure);
    return () => {
      node.removeEventListener("scroll", measure);
      stopObserving();
    };
  }, []);
  // The active tab can join the strip a render after the route changes, so watch the order too.
  const activeIndex = order.indexOf(root);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the newly active tab into view
  useLayoutEffect(() => {
    if (activeIndex < 0) return;
    scroller.current
      ?.querySelector<HTMLElement>(`[data-zem-tab="${CSS.escape(root)}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [root, activeIndex]);
  const scrollBy = (direction: 1 | -1) =>
    scroller.current?.scrollBy({ left: direction * 200, behavior: "smooth" });

  const dragKey = useRef<string | null>(null);
  // A phone scrolls the strip by touch, so the chevrons leave their room to the tabs.
  const chevron =
    "shrink-0 self-center rounded-sm p-1 text-muted-foreground max-sm:hidden hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  return (
    <div
      data-zem="title-tabs"
      className={cn(
        "relative flex min-w-0 flex-1 items-stretch self-stretch",
        props.rightPanelOpen ? "pr-10" : "pr-28",
      )}
    >
      {overflow.start ? (
        <button
          type="button"
          aria-label="Scroll tabs left"
          className={chevron}
          onClick={() => scrollBy(-1)}
        >
          <ChevronLeftIcon className="size-3.5" />
        </button>
      ) : null}
      <div
        ref={scroller}
        role="tablist"
        aria-label="Open threads"
        data-drag-region-clipped-no-drag
        className="flex min-w-0 flex-initial items-stretch gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {order.map((key) => (
          <ZemTitleTab
            key={key}
            root={key}
            path={key === root ? path : null}
            preview={visible.previews.has(key)}
            showProject={showProject}
            onActivate={() => {
              if (key === root) return;
              showKey(visible.at[key] ?? key);
            }}
            onOpen={showKey}
            onClose={() => closeTab(key)}
            onPin={() => applyTabKey(key, (state) => zemTabsPin(state, key))}
            onContextMenu={
              key === root
                ? (event) => {
                    event.preventDefault();
                    openMenu({ x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
                  }
                : undefined
            }
            onDragStart={() => {
              dragKey.current = key;
            }}
            onDrop={() => {
              const from = dragKey.current;
              dragKey.current = null;
              // Tabs move within a space; across spaces in All there is nowhere to put them.
              const { buckets: now } = useZemTabs.getState();
              if (!from || zemBucketsSpaceOf(now, from) !== zemBucketsSpaceOf(now, key)) return;
              applyTabKey(key, (state) => zemTabsMove(state, from, key));
            }}
          />
        ))}
      </div>
      {overflow.end ? (
        <button
          type="button"
          aria-label="Scroll tabs right"
          className={chevron}
          onClick={() => scrollBy(1)}
        >
          <ChevronRightIcon className="size-3.5" />
        </button>
      ) : null}
      {/* The rest of the bar stays a window drag handle. */}
      <span className="min-w-6 flex-1 max-sm:min-w-1" />
      {waiting.length > 0 ? (
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              data-zem="title-waiting"
              className="inline-flex shrink-0 items-center gap-1 self-center rounded-md px-1.5 py-0.5 text-xs text-warning-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => open(scopeThreadRef(waiting[0]!.environmentId, waiting[0]!.id))}
            />
          }
          label={`Waiting on you: ${waiting
            .slice(0, 3)
            .map((shell) => shell.title)
            .join(", ")}${waiting.length > 3 ? "…" : ""}. Click for the oldest.`}
        >
          <BellDotIcon className="size-3.5" />
          <span className="tabular-nums">{waiting.length}</span>
          <span className="max-sm:sr-only">waiting elsewhere</span>
        </SharedTooltipTrigger>
      ) : null}
      {boardOn ? (
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              aria-label="Side view"
              data-zem="title-board"
              className="shrink-0 self-center rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => zemToggleSideView(props.currentRef)}
            />
          }
          label="Side view (Mod+Shift+B)"
        >
          <SquareKanbanIcon className="size-4" />
        </SharedTooltipTrigger>
      ) : null}
    </div>
  );
}
