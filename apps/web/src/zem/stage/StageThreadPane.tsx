/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the pane beside an open thread. It shows the work rather than the talk: the live
 * picture, what the agent last said, and the pull request with its one next step. The messages,
 * composer and every panel stay T3's own; the pane steps aside while T3's right panel is open.
 */
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { GitBranchIcon, SquareDashedMousePointerIcon } from "lucide-react";

import { PullRequestGlyph } from "../../components/pullRequest/pullRequestIcons";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { useQuietThreadShell, useThreadOutline } from "../../state/entities";
import { isMacPlatform } from "../../lib/utils";
import { useZemDesignStore } from "../design/store";
import { useZemFlag } from "../store";
import { StageLivePicture, useStreamablePreview } from "./StageLivePicture";

/** The first paragraph of the agent's last reply, as plain words. */
function lastSaid(text: string): string | null {
  const paragraph = text
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0 && !part.startsWith("```") && !part.startsWith("|"));
  if (!paragraph) return null;
  return paragraph
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*|^[-*>]\s+/gm, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const CHECKS: Record<string, string> = {
  passing: "checks passed",
  failing: "checks failing",
  pending: "checks running",
};

function openPullRequestOf(thread: EnvironmentThreadShell): ThreadPullRequestLink | null {
  const links = thread.pullRequests.filter((link) => link.snapshot?.state !== "closed");
  return links.find((link) => link.snapshot?.state === "open") ?? links.at(-1) ?? null;
}

export function StageThreadPane() {
  const ref = useThreadRouteRef();
  const thread = useQuietThreadShell(ref);
  const panelOpen = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, ref).isOpen,
  );
  return thread && !panelOpen ? <Pane thread={thread} /> : null;
}

function Pane({ thread }: { readonly thread: EnvironmentThreadShell }) {
  const threadRef = scopeThreadRef(thread.environmentId, thread.id);
  const outline = useThreadOutline(threadRef);
  const preview = useStreamablePreview(thread);
  const { isMobile } = useSidebarMobile();
  const designOn = useZemFlag("designMode");
  const reply = outline?.projection.messages.findLast(
    (message) => message.role === "assistant" && !message.streaming && message.text.trim() !== "",
  );
  const said = reply ? lastSaid(reply.text) : null;
  const pr = openPullRequestOf(thread);
  const snapshot = pr?.snapshot ?? null;
  if (!preview && !pr) return null;

  const openPicture = () =>
    useRightPanelStore.getState().openBrowser(threadRef, preview?.tabId ?? null);
  // The preview opens straight into design mode: it fills the window, growing out of the page.
  const design = () => {
    useZemDesignStore.setState({ pendingThreadKey: scopedThreadKey(threadRef) });
    openPicture();
  };
  const openPr = () => {
    if (!pr) return;
    useRightPanelStore.getState().openPullRequest(threadRef, {
      environmentId: thread.environmentId,
      projectId: thread.projectId,
      host: pr.host,
      repository: pr.repository,
      number: pr.number,
      url: pr.url,
    });
  };
  const facts = [
    snapshot?.checksState ? CHECKS[snapshot.checksState] : null,
    snapshot?.changedFiles ? `${snapshot.changedFiles} files` : null,
  ].filter((fact) => fact !== null);
  const branch = snapshot?.headBranch ?? thread.branch;

  return (
    <aside className="zs-pane" aria-label="The work">
      {preview ? (
        <div className="zs-pane-picture">
          <StageLivePicture thread={thread} small={isMobile} />
          <button type="button" className="zs-pane-open" onClick={openPicture}>
            <span className="sr-only">Open the preview</span>
          </button>
          {designOn && !isMobile ? (
            <SharedTooltipTrigger
              side="top"
              label={`Design on the page (${isMacPlatform(navigator.platform) ? "⌘⇧D" : "Ctrl+Shift+D"})`}
              render={<button type="button" className="zs-pane-design" onClick={design} />}
            >
              <SquareDashedMousePointerIcon className="size-3.5" aria-hidden />
              Design
            </SharedTooltipTrigger>
          ) : null}
        </div>
      ) : null}
      {said ? <p className="zs-pane-said">{said}</p> : null}
      {pr ? (
        snapshot?.state === "merged" ? (
          <p className="zs-pane-merged">
            <PullRequestGlyph.merged className="size-4" aria-hidden />
            Merged
          </p>
        ) : (
          <button type="button" className="zs-pane-action" onClick={openPr}>
            <PullRequestGlyph.pullRequest className="size-4" aria-hidden />
            {snapshot?.isDraft ? "Review draft pull request" : "Review pull request"}
          </button>
        )
      ) : null}
      {pr || branch ? (
        <div className="zs-pane-facts">
          {facts.map((fact) => (
            <span key={fact}>{fact}</span>
          ))}
          {branch ? (
            <span className="zs-pane-branch">
              <GitBranchIcon className="size-3.5" aria-hidden />
              {branch}
            </span>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
