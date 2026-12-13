import { CheckIcon } from "lucide-react";
import {
  PullRequestGlyph,
  PULL_REQUEST_STATE_PRESENTATION,
} from "../components/pullRequest/pullRequestIcons";
import { cn } from "../lib/utils";
import { observeVisibleAnimation } from "../lib/visibleAnimation";
import { THREAD_PULSE_LABEL, type ThreadPulseStatus } from "./threadPulse";

export function ThreadPulseGlyph({ status }: { status: ThreadPulseStatus }) {
  return (
    <span
      role="img"
      aria-label={THREAD_PULSE_LABEL[status]}
      data-zem-status={status}
      className="flex size-4 shrink-0 items-center justify-center"
    >
      {status === "needs-you" ? (
        <span className="size-2 rounded-full bg-warning-foreground" />
      ) : status === "running" ? (
        <span
          ref={observeVisibleAnimation}
          className="size-3 visible-animate-spin rounded-full border-2 border-info/40 border-t-info-foreground motion-reduce:animate-none"
        />
      ) : status === "pr-waiting" ? (
        <PullRequestGlyph.pullRequest
          aria-hidden
          className={cn("size-3.5", PULL_REQUEST_STATE_PRESENTATION.merged.toneClassName)}
        />
      ) : (
        <CheckIcon aria-hidden className="size-3.5 text-muted-foreground" />
      )}
    </span>
  );
}
