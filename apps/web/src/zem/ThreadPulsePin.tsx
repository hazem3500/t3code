/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { useEffect, useRef } from "react";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { useThreadActions } from "../hooks/useThreadActions";
import { useThreadPulsePullRequests } from "../state/pullRequests";
import { useThreadHostPressureNote } from "../components/sidebar/SidebarThreadHostPressure";
import { threadPulseStatus, pulseTitle, shouldTidyPulsePin } from "./threadPulse";
import { useZemStore } from "./store";

export function ThreadPulsePin({
  thread,
  unpin,
}: {
  thread: EnvironmentThreadShell;
  unpin: ReturnType<typeof useThreadActions>["unpinThread"];
}) {
  const prs = useThreadPulsePullRequests(
    thread.environmentId,
    thread.projectId,
    thread.pullRequests,
  );
  const pressureNote = useThreadHostPressureNote(thread.environmentId, thread.id);
  const status = pressureNote ? "needs-you" : threadPulseStatus(thread, prs);
  const knownOpen = prs.some((pr) => pr.state === "open" && pr.stateKnown);
  const previous = useRef({ status, knownOpen });
  const ref = scopeThreadRef(thread.environmentId, thread.id);
  const key = scopedThreadKey(ref);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a live completion transition sends the server unpin command; mounting never changes pins
  useEffect(() => {
    const before = previous.current;
    previous.current = { status, knownOpen };
    if (!shouldTidyPulsePin(before, status, useZemStore.getState().pulseKeepPinned.includes(key)))
      return;
    const ending = prs.some((pr) => pr.state === "merged") ? "merged" : "finished";
    void unpin(ref, {
      summary: `“${pulseTitle(thread.title).title}” ${ending} and unpinned`,
      onUndo: () => {
        const store = useZemStore.getState();
        if (!store.pulseKeepPinned.includes(key))
          store.update({ pulseKeepPinned: [...store.pulseKeepPinned, key] });
      },
    });
  }, [status, knownOpen, key, prs, ref, thread.title, unpin]);
  return null;
}
