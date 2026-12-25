/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab Board view: the real Board, in the main area. The desktop app shows it in its own
 * browser view, signed in once and kept loaded so the sidebar count stays live. Anywhere that
 * cannot host it (a phone, a plain browser) the sidebar row opens the Board itself instead.
 */
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { DesktopPreviewWebviewConfig } from "@t3tools/contracts/ipc";
import { threadLinkCandidates } from "@t3tools/shared/threadLinks";
import { useRouter } from "@tanstack/react-router";
import {
  ExternalLinkIcon,
  InboxIcon,
  LoaderCircleIcon,
  RotateCwIcon,
  WifiOffIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { previewBridge } from "../components/preview/previewBridge";
import { Button } from "../components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { isElectron } from "../env";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";
import {
  ZEM_BOARD_SESSION,
  ZEM_BOARD_VIEW_CSS,
  ZEM_BOARD_VIEW_SCRIPT,
  zemBoardIsHome,
  zemBoardIsSignIn,
  zemBoardSignInCss,
  zemBoardLinkTarget,
  zemBoardUrl,
  zemBoardZoom,
  zemParseBoardMessage,
} from "./boardApp";
import { useThreadShells } from "./threadShells";
import { openUrl, useOpenThread } from "./ZemThreadChrome";
import { useZemFlag, useZemStore } from "./store";

const setCount = (count: number | null) => useZemStore.setState({ boardAppCount: count });

/** Only the desktop app can host another signed-in site; older shells and browsers cannot. */
const boardEmbeds = () => typeof previewBridge?.getPreviewConfig === "function";

export function zemToggleBoardApp(open?: boolean): void {
  const state = useZemStore.getState();
  if (!state.flags.boardApp) return;
  if (!boardEmbeds()) {
    openUrl(zemBoardUrl(state.boardUrl));
    return;
  }
  const next = open ?? !state.boardAppOpen;
  useZemStore.setState(next ? { boardAppOpen: true, kanbanOpen: false } : { boardAppOpen: false });
}

interface BoardWebview extends HTMLElement {
  getURL: () => string;
  reload: () => void;
  executeJavaScript: (code: string) => Promise<unknown>;
  insertCSS: (css: string) => Promise<string>;
  removeInsertedCSS: (key: string) => Promise<void>;
  setZoomFactor: (factor: number) => void;
}

type BoardSession =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly config: DesktopPreviewWebviewConfig }
  | { readonly status: "failed" };

function useBoardSession(): BoardSession {
  const [session, setSession] = useState<BoardSession>({
    status: previewBridge ? "loading" : "failed",
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the desktop shell for the Board's browser session, once
  useEffect(() => {
    let live = true;
    const request = previewBridge?.getPreviewConfig(ZEM_BOARD_SESSION as EnvironmentId);
    if (!request) return;
    request.then(
      (config) => live && setSession({ status: "ready", config }),
      () => live && setSession({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, []);
  return session;
}

const noSubscribe = () => () => {};
const insetHost = () => document.querySelector<HTMLElement>('main[data-slot="sidebar-inset"]');
const noHost = () => null;

/** Mounted once. In the desktop app the Board stays loaded behind the scenes while closed. */
export function ZemBoardApp() {
  const enabled = useZemFlag("boardApp");
  const open = useZemStore((state) => state.boardAppOpen) && enabled;
  const host = useSyncExternalStore(noSubscribe, insetHost, noHost);
  if (!enabled || !boardEmbeds()) return null;
  const view = <ZemBoardAppView open={open} floating={host === null} />;
  return host ? createPortal(view, host) : view;
}

type Load = "loading" | "ready" | "failed";

function ZemBoardAppView({ open, floating }: { open: boolean; floating: boolean }) {
  const boardUrl = zemBoardUrl(useZemStore((state) => state.boardUrl));
  const session = useBoardSession();
  const threads = useThreadShells();
  const openThread = useOpenThread();
  const router = useRouter({ warn: false }) as ReturnType<typeof useRouter> | undefined;
  const [webview, setWebview] = useState<BoardWebview | null>(null);
  const [load, setLoad] = useState<Load>("loading");
  const regionRef = useRef<HTMLDivElement | null>(null);

  const attach = (node: HTMLElement | null) => setWebview(node as BoardWebview | null);
  const close = () => zemToggleBoardApp(false);
  const reload = () => {
    setLoad("loading");
    if (webview && !zemBoardIsHome(boardUrl, webview.getURL())) {
      webview.setAttribute("src", boardUrl);
    } else {
      webview?.reload();
    }
  };

  const onMessage = useEffectEvent((line: string, from: string) => {
    const message = zemParseBoardMessage(line);
    if (!message) return;
    if (message.type === "close") return close();
    // Only the Board itself is believed; a sign-in page it was sent to is not.
    if (!zemBoardIsHome(boardUrl, from)) return;
    if (message.type === "count") return setCount(message.count);
    if (!open) return;
    const target = zemBoardLinkTarget(message.url, [window.location.origin]);
    if (!target) return;
    if (target.kind === "external") return openUrl(target.url);
    const { link } = target;
    const thread =
      link.environmentId === null
        ? undefined
        : threadLinkCandidates(link, link.environmentId)
            .map((ref) =>
              threads.find(
                (shell) => shell.environmentId === ref.environmentId && shell.id === ref.threadId,
              ),
            )
            .find((shell) => shell !== undefined);
    if (!thread) return openUrl(target.href);
    close();
    openThread({ environmentId: thread.environmentId, threadId: thread.id });
  });
  const fitPage = useEffectEvent((view: BoardWebview) => {
    let home = true;
    try {
      home = zemBoardIsHome(boardUrl, view.getURL());
    } catch {}
    view.setZoomFactor?.(zemBoardZoom(home, view.clientWidth));
  });
  const skin = useRef<string | null>(null);
  const dressSignIn = useEffectEvent((view: BoardWebview) => {
    const previous = skin.current;
    skin.current = null;
    if (previous) void view.removeInsertedCSS(previous).catch(() => {});
    const region = regionRef.current;
    if (!region || !zemBoardIsSignIn(view.getURL())) return;
    const header = region.querySelector("header");
    const css = zemBoardSignInCss(
      getComputedStyle(region).backgroundColor,
      header ? getComputedStyle(header).borderBottomColor : "transparent",
    );
    void view.insertCSS(css).then(
      (key) => {
        skin.current = key;
      },
      () => {},
    );
  });
  const onPage = useEffectEvent((view: BoardWebview) => {
    const url = view.getURL();
    setCount(null);
    skin.current = null;
    if (zemBoardIsHome(boardUrl, url)) void view.insertCSS(ZEM_BOARD_VIEW_CSS).catch(() => {});
    dressSignIn(view);
    fitPage(view);
    void view.executeJavaScript(ZEM_BOARD_VIEW_SCRIPT).catch(() => {});
  });
  const onGone = useEffectEvent(() => {
    setLoad("failed");
    setCount(null);
  });
  const onOnline = useEffectEvent(() => {
    if (load === "failed") reload();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the Board's browser view: page loads, failures and what its script reports
  useEffect(() => {
    if (!webview) return;
    const ready = () => {
      setLoad("ready");
      onPage(webview);
    };
    const failed = (event: Event) => {
      const { errorCode, isMainFrame } = event as Event & {
        errorCode: number;
        isMainFrame: boolean;
      };
      // -3 is a load the page itself replaced, such as the redirect to sign in.
      if (isMainFrame && errorCode !== -3) onGone();
    };
    const message = (event: Event) =>
      onMessage((event as Event & { message: string }).message, webview.getURL());
    const events: ReadonlyArray<[string, (event: Event) => void]> = [
      ["dom-ready", ready],
      ["did-fail-load", failed],
      ["render-process-gone", onGone],
      ["console-message", message],
    ];
    for (const [name, listener] of events) webview.addEventListener(name, listener);
    window.addEventListener("online", onOnline);
    const stopResize = observeResize(webview, () => fitPage(webview));
    // T3's theme can change while the sign-in page is up; it follows.
    const theme = new MutationObserver(() => dressSignIn(webview));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      theme.disconnect();
      for (const [name, listener] of events) webview.removeEventListener(name, listener);
      window.removeEventListener("online", onOnline);
      stopResize();
      setCount(null);
    };
  }, [webview]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer: a browser view the shell refused to attach never reports anything
  useEffect(() => {
    if (load !== "loading" || session.status !== "ready") return;
    const id = window.setTimeout(() => setLoad("failed"), 20_000);
    return () => window.clearTimeout(id);
  }, [load, session.status]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown and router listeners and keyboard focus for the open Board, plus the <html> flag CSS reads
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.dataset.zemBoardAppOpen = "";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role=dialog],[role=menu]")) return;
      event.preventDefault();
      zemToggleBoardApp(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    // Picking a thread in the sidebar shows that thread, not the Board still on top of it.
    const offNavigate = router?.subscribe("onBeforeNavigate", (event) => {
      if (event.pathChanged) zemToggleBoardApp(false);
    });
    // Keys go to the Board straight away: its own shortcuts, and Esc to come back.
    webview?.focus();
    return () => {
      delete root.dataset.zemBoardAppOpen;
      window.removeEventListener("keydown", onKeyDown, true);
      offNavigate?.();
      webview?.blur();
    };
  }, [open, webview, router]);

  const cover =
    session.status === "failed" ? (
      <BoardCover
        icon={<ExternalLinkIcon />}
        title="The Board can't open inside this version of the app"
        description="It still opens in your browser, with everything on it."
        action={{ label: "Open the Board", run: () => openUrl(boardUrl) }}
      />
    ) : load === "failed" ? (
      <BoardCover
        icon={<WifiOffIcon />}
        title="Can't reach the Board"
        description="Check your connection. It tries again by itself when you're back online."
        action={{ label: "Try again", run: reload }}
      />
    ) : load === "loading" ? (
      <BoardCover icon={<LoaderCircleIcon />} title="Opening the Board…" />
    ) : null;

  return (
    <div
      ref={regionRef}
      data-zem="board-app"
      role="region"
      aria-label="Board"
      aria-hidden={!open}
      inert={!open}
      className={cn(
        "z-50 flex min-h-0 flex-col overflow-hidden bg-background text-foreground",
        floating ? "fixed inset-0" : "absolute inset-0 rounded-[inherit]",
        !open && "pointer-events-none invisible",
      )}
    >
      <WorkspacePageHeader
        electron={isElectron}
        className="gap-2 border-b border-border/60 sm:gap-3"
      >
        <InboxIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
        <h1 className="shrink-0 text-sm font-medium">Board</h1>
        <div className="ms-auto flex shrink-0 items-center gap-1">
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon"
                data-zem="board-app-reload"
                aria-label="Reload the Board"
                className="size-11 sm:size-8"
                onClick={reload}
                disabled={session.status !== "ready"}
              />
            }
            label="Reload"
          >
            <RotateCwIcon />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon"
                data-zem="board-app-external"
                aria-label="Open the Board in your browser"
                className="size-11 sm:size-8"
                onClick={() => openUrl(boardUrl)}
              />
            }
            label="Open in browser"
          >
            <ExternalLinkIcon />
          </SharedTooltipTrigger>
          <Button
            variant="ghost-muted"
            size="icon"
            data-zem="board-app-close"
            aria-label="Close Board (Esc)"
            className="size-11 sm:size-8"
            onClick={close}
          >
            <XIcon />
          </Button>
        </div>
      </WorkspacePageHeader>
      <div className="relative min-h-0 flex-1">
        {session.status === "ready" ? (
          <webview
            ref={attach}
            src={boardUrl}
            partition={session.config.partition}
            webpreferences={session.config.webPreferences}
            {...(session.config.preloadUrl ? { preload: session.config.preloadUrl } : {})}
            data-zem="board-app-view"
            // Hidden, not removed: a browser view that leaves the page loads from scratch.
            className={cn("absolute inset-0 size-full", cover && "invisible")}
          />
        ) : null}
        {cover}
      </div>
    </div>
  );
}

function BoardCover({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: { readonly label: string; readonly run: () => void };
}) {
  return (
    <div data-zem="board-app-cover" className="absolute inset-0 flex bg-background">
      <Empty>
        <EmptyHeader>
          <div className="text-muted-foreground [&>svg]:size-5">{icon}</div>
          <EmptyTitle>{title}</EmptyTitle>
          {description ? <EmptyDescription>{description}</EmptyDescription> : null}
        </EmptyHeader>
        {action ? (
          <EmptyContent>
            <Button variant="outline" size="sm" className="h-11 sm:h-8" onClick={action.run}>
              {action.label}
            </Button>
          </EmptyContent>
        ) : null}
      </Empty>
    </div>
  );
}

/** Sidebar row: opens the Board, with the number the Board itself says is waiting on you. */
export function ZemBoardAppEntry() {
  const open = useZemStore((state) => state.boardAppOpen);
  const count = useZemStore((state) => state.boardAppCount);
  const embeds = boardEmbeds();
  const needs = count !== null && count > 0 ? count : null;
  return (
    <button
      type="button"
      data-zem="board-app-entry"
      {...(embeds ? { "aria-pressed": open } : {})}
      aria-label={
        embeds
          ? needs === null
            ? "Board"
            : `Board: ${needs} waiting on you`
          : "Open the Board in your browser"
      }
      onClick={() => zemToggleBoardApp()}
      className={cn(
        "@container/board-row mb-1.5 flex h-7 w-full items-center gap-2 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground",
        open && "bg-accent text-foreground",
      )}
    >
      <InboxIcon className="size-3.5 shrink-0" />
      <span className="font-medium">Board</span>
      <span className="ms-auto flex items-center gap-1 tabular-nums">
        {!embeds ? (
          <ExternalLinkIcon className="size-3 opacity-70" />
        ) : needs !== null ? (
          <SharedTooltipTrigger
            render={<span className="flex items-center gap-1" />}
            label={`${needs} waiting on you`}
          >
            <span aria-hidden className="size-1.5 rounded-full bg-warning-foreground" />
            {needs}
            <span className="@max-[10rem]/board-row:hidden">waiting</span>
          </SharedTooltipTrigger>
        ) : null}
      </span>
    </button>
  );
}
