/**
 * Oz Lab Stage: which of our own screens covers the main area (Home or the lead bot's chat), and
 * whether the thread list is open beside the rail. The thread underneath stays mounted.
 * A screen stays up only on the page it was opened on (or a blank new thread), so opening a thread
 * from anywhere, such as search, uncovers it.
 */
import { useLocation } from "@tanstack/react-router";
import { create } from "zustand";

import { useZemFlag, useZemStore } from "../store";

export type StageView = "home" | "chief";

const isBlankPage = (pathname: string) =>
  pathname === "/" || pathname === "/new" || pathname.startsWith("/draft/");

/** The router's path: the desktop app routes in the URL's hash, the web app in its path. */
function currentPath(): string {
  if (typeof window === "undefined") return "/";
  const { hash, pathname } = window.location;
  return hash.startsWith("#/") ? (hash.slice(1).split(/[?#]/)[0] ?? "/") : pathname;
}

const startPath = currentPath();

export const useStageView = create<{
  view: StageView | null;
  openedOn: string;
  list: boolean;
}>(() => ({
  view: isBlankPage(startPath) ? "home" : null,
  openedOn: startPath,
  list: false,
}));

/** Pass the router's own path where there is one; the URL is only a fallback. */
export const openStageView = (view: StageView, path: string = currentPath()) =>
  useStageView.setState({ view, openedOn: path, list: false });
export const closeStageView = () => useStageView.setState({ view: null });
export const setStageList = (list: boolean) => useStageView.setState({ list });
export const toggleStageList = () => useStageView.setState((state) => ({ list: !state.list }));

/** Outside React: whether one of our screens covers the main area on `pathname`. */
export function isStageViewShown(pathname: string): boolean {
  const { view, openedOn } = useStageView.getState();
  if (!useZemStore.getState().flags.stage || view === null) return false;
  return pathname === openedOn || isBlankPage(pathname);
}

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
