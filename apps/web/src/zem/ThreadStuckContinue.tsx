import { useState, type MouseEvent, type PointerEvent } from "react";
import { useGT, useMessages, msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { stackedThreadToast, toastManager } from "../components/ui/toast";
import { newMessageId } from "../lib/utils";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { DEFAULT_INTERACTION_MODE } from "../types";

/** Sent to the agent as the user's own words, so it stays English. */
export const STUCK_CONTINUE_TEXT =
  "Continue where you left off. If you were waiting on something that has finished or died, check it and carry on.";

/** The small button on a Stuck row: sends the thread a follow-up so the agent picks its work back up. */
export function ThreadStuckContinue({
  thread,
}: {
  thread: Pick<EnvironmentThreadShell, "environmentId" | "id" | "modelSelection" | "runtimeMode">;
}) {
  const gt = useGT();
  const m = useMessages();
  const [sending, setSending] = useState(false);
  const startThreadTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const onClick = async (event: MouseEvent) => {
    // The row behind the button opens the thread.
    event.preventDefault();
    event.stopPropagation();
    if (sending) return;
    setSending(true);
    const result = await startThreadTurn({
      environmentId: thread.environmentId,
      input: {
        threadId: thread.id,
        message: {
          messageId: newMessageId(),
          role: "user",
          text: STUCK_CONTINUE_TEXT,
          attachments: [],
        },
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        interactionMode: DEFAULT_INTERACTION_MODE,
        dispatchMode: "queue",
      },
    });
    setSending(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: m(msg("Could not continue the thread")),
          description: thrownErrorMessage(squashAtomCommandFailure(result), m) ?? undefined,
        }),
      );
    }
  };
  return (
    <button
      type="button"
      data-zem="thread-stuck-continue"
      aria-label={gt`Continue this thread`}
      disabled={sending}
      onClick={onClick}
      onPointerDown={(event: PointerEvent) => event.stopPropagation()}
      className="ms-auto inline-flex h-5 shrink-0 cursor-pointer items-center rounded-md border border-border bg-transparent px-1.5 text-2xs font-medium text-foreground hover:bg-accent disabled:cursor-default disabled:opacity-50"
    >
      {gt({ context: "button on a stuck thread that sends it a follow-up" })`Continue`}
    </button>
  );
}
