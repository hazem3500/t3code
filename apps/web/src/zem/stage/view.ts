/**
 * Oz Lab Stage: which of our own screens covers the main area (Home or the lead bot's chat), and
 * whether the thread list is open beside the rail. The thread underneath stays mounted.
 * A screen stays up only on the page it was opened on (or a blank new thread), so opening a thread
 * from anywhere, such as search, uncovers it.
 */
import { useLocation } from "@tanstack/react-router";
import { create } from "zustand";

import { useZemFlag } from "../store";

export type StageView = "home" | "chief";

const isBlankPage = (pathname: string) =>
  pathname === "/" || pathname === "/new" || pathname.startsWith("/draft/");

const startPath = typeof window === "undefined" ? "/" : window.location.pathname;

export const useStageView = create<{
  view: StageView | null;
  openedOn: string;
  list: boolean;
}>(() => ({
  view: isBlankPage(startPath) ? "home" : null,
  openedOn: startPath,
  list: false,
}));

export const openStageView = (view: StageView) =>
  useStageView.setState({ view, openedOn: window.location.pathname, list: false });
export const closeStageView = () => useStageView.setState({ view: null });
export const setStageList = (list: boolean) => useStageView.setState({ list });
export const toggleStageList = () => useStageView.setState((state) => ({ list: !state.list }));

/** The screen actually showing, after the page and the chat's security switch have had their say. */
export function useShownStageView(): StageView | null {
  const pathname = useLocation({ select: (location) => location.pathname });
  const stage = useZemFlag("stage");
  const chatAllowed = useZemFlag("cosChat");
  const view = useStageView((state) => state.view);
  const openedOn = useStageView((state) => state.openedOn);
  if (!stage || view === null) return null;
  if (view === "chief" && !chatAllowed) return null;
  return pathname === openedOn || isBlankPage(pathname) ? view : null;
}
