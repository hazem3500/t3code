/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the right panel's "Design" row. It goes straight into Design mode on the thread's page,
 * or opens the thread's browser and starts Design mode once a page shows there.
 */
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { SquareDashedMousePointerIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";

import { useDiscoveredLocalServers } from "../../components/preview/useDiscoveredLocalServers";
import { useThreadPreviewState } from "../../previewStateStore";
import { useRightPanelStore } from "../../rightPanelStore";
import { useZemFlag } from "../store";
import { useZemDesignStore } from "./store";

export const ZEM_DESIGN_LABEL = "Design";
export const ZEM_DESIGN_DESCRIPTION = "Point at the page and ask for changes.";
export const ZemDesignIcon = SquareDashedMousePointerIcon;

/** The "+" menu action; undefined while the Design mode flag is off. */
export function useZemDesignOpener(
  ref: ScopedThreadRef | null,
  openNewBrowser: () => void,
): (() => void) | undefined {
  const enabled = useZemFlag("designMode");
  const tabId = useThreadPreviewState(ref).activeTabId;
  if (!enabled || !ref) return undefined;
  return () => {
    useZemDesignStore.setState({ pendingThreadKey: scopedThreadKey(ref) });
    if (tabId) useRightPanelStore.getState().openBrowser(ref, tabId);
    else openNewBrowser();
  };
}

function dropPending(key: string): void {
  if (useZemDesignStore.getState().pendingThreadKey === key) {
    useZemDesignStore.setState({ pendingThreadKey: null });
  }
}

const leaving = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Shown by the preview while Design mode waits for a page. Opens a server this thread started (or
 * the project's configured one), and drops the wait when the preview goes away or is hidden.
 */
export function ZemDesignWaiting(props: {
  readonly threadRef: ScopedThreadRef;
  readonly visible: boolean;
  /** Nothing is open yet: the "pick a page" list shows underneath. */
  readonly empty: boolean;
  readonly configuredUrls: ReadonlyArray<string> | undefined;
  readonly onOpenUrl: (url: string) => void;
}) {
  const key = scopedThreadKey(props.threadRef);
  const servers = useDiscoveredLocalServers({
    environmentId: props.threadRef.environmentId,
    configuredUrls: props.configuredUrls,
  });
  const threadId = props.threadRef.threadId;
  const own = props.empty
    ? (servers.find(
        (server) => server.terminal?.threadId === threadId || server.agent?.threadId === threadId,
      ) ?? servers.find((server) => server.source === "configured"))
    : undefined;
  const ownUrl = own?.requestedUrl ?? null;
  const opened = useRef(false);
  const openOwn = useEffectEvent((url: string) => props.onOpenUrl(url));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- local servers are found asynchronously; the thread's own one opens once it shows up
  useEffect(() => {
    if (!ownUrl || opened.current) return;
    opened.current = true;
    openOwn(ownUrl);
  }, [ownUrl]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drops the wait once this preview unmounts; a timer, so StrictMode's remount and a tab swap keep it
  useEffect(() => {
    clearTimeout(leaving.get(key));
    leaving.delete(key);
    return () => {
      leaving.set(
        key,
        setTimeout(() => {
          leaving.delete(key);
          dropPending(key);
        }, 0),
      );
    };
  }, [key]);

  const wasVisible = useRef(props.visible);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- another panel tab took over: the wait ends instead of firing later
  useEffect(() => {
    if (wasVisible.current && !props.visible) dropPending(key);
    wasVisible.current = props.visible;
  }, [props.visible, key]);

  return (
    <div
      data-zem="design-waiting"
      className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3"
    >
      <div
        role="status"
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-border/70 bg-popover py-1 ps-3 pe-1 text-xs text-popover-foreground shadow-sm"
      >
        <ZemDesignIcon className="size-3.5 text-muted-foreground" aria-hidden />
        {props.empty
          ? "Pick a page; Design mode starts once it opens"
          : "Design mode starts once the page loads"}
        <button
          type="button"
          aria-label="Don't start Design mode"
          onClick={() => dropPending(key)}
          className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <XIcon className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
