/**
 * Oz Lab Stage: the two places it takes over in T3's layout, the sidebar (our rail) and the main
 * area (Home or the lead bot's chat over the thread). With the Stage switch off both hand back
 * T3's own views untouched.
 */
import type { ReactNode } from "react";

import ThreadSidebar from "../../components/Sidebar";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { useZemFlag } from "../store";
import StageChief from "./StageChief";
import StageHome from "./StageHome";
import StageRail, { StageTabBar } from "./StageRail";
import { StageThreadPane } from "./StageThreadPane";
import { useShownStageView } from "./view";

export function ZemSidebarSlot(props: Parameters<typeof ThreadSidebar>[0]) {
  return useZemFlag("stage") ? <StageRail /> : <ThreadSidebar {...props} />;
}

/** Our screens cover the main area; the thread underneath stays mounted and keeps its place. */
export function ZemMainSlot({ children }: { children: ReactNode }) {
  const { isMobile } = useSidebarMobile();
  const view = useShownStageView();
  const stage = useZemFlag("stage");
  return (
    <>
      <div style={{ display: view ? "none" : "contents" }}>{children}</div>
      {view === "home" ? <StageHome /> : null}
      {view === "chief" ? <StageChief /> : null}
      {stage && !view ? <StageThreadPane /> : null}
      {/* On a thread, T3's own phone header leads back through the list. */}
      {view && isMobile ? <StageTabBar /> : null}
    </>
  );
}
