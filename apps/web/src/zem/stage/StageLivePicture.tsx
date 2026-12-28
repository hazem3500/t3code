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
import { useThreadPreviewState } from "../../previewStateStore";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";

export function StageLivePicture({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  usePreviewSession(ref);
  const preview = useThreadPreviewState(ref);
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  // A page as wide as a desktop fills the frame from the top; a narrow one is shown whole, since
  // stretching it to the frame's width would blur it.
  const [wide, setWide] = useState(false);
  const snapshot = preview.snapshot;
  if (
    !snapshot ||
    snapshot.runtime !== "server" ||
    rendersServerTabNatively(thread.environmentId, primaryEnvironmentId, snapshot) ||
    snapshot.navStatus._tag === "Idle" ||
    snapshot.navStatus._tag === "LoadFailed"
  ) {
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
        followSize={false}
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
