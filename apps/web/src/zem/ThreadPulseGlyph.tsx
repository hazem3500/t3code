import { useMessages } from "gt-react";
import { cn } from "../lib/utils";
import { THREAD_PULSE_LABEL, type ThreadPulseStatus } from "./threadPulse";

/**
 * The state at the start of a row, one calm static mark: a ring while it works, a small accent dot
 * when it waits on you, a faint dot otherwise. Nothing repaints, so a long list costs nothing.
 */
export function ThreadPulseGlyph({ status }: { status: ThreadPulseStatus }) {
  const m = useMessages();
  return (
    <span
      role="img"
      aria-label={m(THREAD_PULSE_LABEL[status])}
      data-zem-status={status}
      className="flex size-3.5 shrink-0 items-center justify-center"
    >
      <span
        className={cn(
          "rounded-full",
          status === "running" && "size-2.5 border border-muted-foreground/60",
          status === "waiting" && "size-2 bg-warning-foreground",
          status !== "running" && status !== "waiting" && "size-1.5 bg-muted-foreground/35",
        )}
      />
    </span>
  );
}
