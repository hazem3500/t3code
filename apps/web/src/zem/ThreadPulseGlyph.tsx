import { useMessages } from "gt-react";
import { cn } from "../lib/utils";
import { observeVisibleAnimation } from "../lib/visibleAnimation";
import { THREAD_PULSE_LABEL, type PulseGroup, type ThreadPulseStatus } from "./threadPulse";

/** The state at the start of a row: a dot, or a ring while it works. */
export function ThreadPulseGlyph({
  status,
  group,
}: {
  status: ThreadPulseStatus;
  group: PulseGroup;
}) {
  const m = useMessages();
  return (
    <span
      role="img"
      aria-label={m(THREAD_PULSE_LABEL[status])}
      data-zem-status={status}
      className="flex size-3.5 shrink-0 items-center justify-center"
    >
      {status === "running" ? (
        <span
          ref={observeVisibleAnimation}
          className="size-3 visible-animate-spin rounded-full border-2 border-info/40 border-t-info-foreground motion-reduce:animate-none"
        />
      ) : (
        <span
          className={cn(
            "size-2 rounded-full",
            status === "needs-you" && "bg-warning-foreground",
            status === "stuck" && "bg-destructive-foreground",
            status !== "needs-you" &&
              status !== "stuck" &&
              (group === "just-finished" ? "bg-success-foreground" : "bg-muted-foreground/40"),
          )}
        />
      )}
    </span>
  );
}
