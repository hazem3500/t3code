/**
 * Oz Lab Stage: the two places it takes over in T3's layout, the sidebar and the main area.
 * With the Stage switch off both hand back T3's own views untouched.
 */
import type { ReactNode } from "react";

import ThreadSidebar from "../../components/Sidebar";
import { useZemFlag } from "../store";
import { useStageChief } from "./chief";
import StageChief from "./StageChief";
import StageSidebar from "./StageSidebar";

export function ZemSidebarSlot(props: Parameters<typeof ThreadSidebar>[0]) {
  return useZemFlag("stage") ? <StageSidebar /> : <ThreadSidebar {...props} />;
}

/** The chat covers the main area; the thread underneath stays mounted and keeps its place. */
export function ZemMainSlot({ children }: { children: ReactNode }) {
  const stage = useZemFlag("stage");
  // The chat sends the open thread to the bridge, so it waits for the chat's own security switch.
  const chat = useZemFlag("cosChat");
  const chiefOpen = useStageChief((state) => state.open) && stage && chat;
  return (
    <>
      <div style={{ display: chiefOpen ? "none" : "contents" }}>{children}</div>
      {chiefOpen ? <StageChief /> : null}
    </>
  );
}
