/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the live picture of a thread's work, from its open browser preview. Shows nothing
 * when the thread has no preview the browser can stream; never a stand-in image.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useState } from "react";

import { ServerBrowserSurface } from "../../browser/ServerBrowserSurface";
import { rendersServerTabNatively } from "../../browser/previewRuntime";
import { usePreviewSession } from "../../components/preview/usePreviewSession";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { useThreadPreviewState } from "../../previewStateStore";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";

/** The thread's preview tab when this browser can stream it from the server, else null. */
export function useStreamablePreview(thread: EnvironmentThreadShell) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  usePreviewSession(ref);
  const snapshot = useThreadPreviewState(ref).snapshot;
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  return snapshot &&
    snapshot.runtime === "server" &&
    !rendersServerTabNatively(thread.environmentId, primaryEnvironmentId, snapshot) &&
    snapshot.navStatus._tag !== "Idle" &&
    snapshot.navStatus._tag !== "LoadFailed"
    ? snapshot
    : null;
}

export function StageLivePicture({
  thread,
  small = false,
}: {
  readonly thread: EnvironmentThreadShell;
  /** Too small to lay the page out in; the page keeps its own size. */
  readonly small?: boolean;
}) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  // A page as wide as a desktop fills the frame from the top; a narrow one is shown whole, since
  // stretching it to the frame's width would blur it.
  const [wide, setWide] = useState(false);
  // The page takes this frame's size unless T3's own panel is showing it for the open thread: that
  // panel keeps its last size and would not ask again.
  const routeRef = useThreadRouteRef();
  const panelOpen = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, ref).isOpen,
  );
  const follow = !small && !(panelOpen && routeRef?.threadId === thread.id);
  const snapshot = useStreamablePreview(thread);
  if (!snapshot || snapshot.navStatus._tag === "Idle" || snapshot.navStatus._tag === "LoadFailed") {
    return null;
  }
  const host = URL.canParse(snapshot.navStatus.url)
    ? new URL(snapshot.navStatus.url).host
    : snapshot.navStatus.url;
  return (
    <span className="zs-live" data-wide={wide ? "" : undefined} aria-hidden inert>
      <ServerBrowserSurface
        environmentId={thread.environmentId}
        threadId={thread.id}
        tabId={snapshot.tabId}
        visible
        followSize={follow}
        onViewport={(viewport) => setWide(viewport.width >= 720)}
        className="zs-live-surface"
      />
      <span className="zs-live-tag">
        <i />
        Live · {host}
      </span>
    </span>
  );
}
