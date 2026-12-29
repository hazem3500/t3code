/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the thin icon rail that replaces T3's sidebar, giving the width to the work.
 * Home, the thread list (also on T3's sidebar shortcut), the lead bot's chat once it is allowed, Settings.
 * On a phone the same places sit in a bottom bar, and the thread list is T3's own sheet.
 */
import { useAtomValue } from "@effect/atom-react";
import { useRouter } from "@tanstack/react-router";
import { HouseIcon, ListIcon, MessageCircleIcon, SettingsIcon } from "lucide-react";
import { useEffect, type ComponentType } from "react";

import { isAppModalPage, useCloseAppModal } from "../../components/sidebar/mainAppLocation";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { isElectron } from "../../env";
import { isSidebarToggleShortcut, shortcutLabelForCommand } from "../../keybindings";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { isMacPlatform } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { useZemFlag } from "../store";
import { StageSpaceRail } from "./StageSpaces";
import StageThreadList from "./StageThreadList";
import {
  openStageView,
  setStageList,
  toggleStageList,
  useShownStageView,
  useStageView,
  type StageView,
} from "./view";

const CHIEF = "Chief of Staff";

function RailButton({
  label,
  hint,
  icon: Icon,
  on,
  expanded,
  onClick,
}: {
  label: string;
  hint?: string | null;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  on: boolean;
  expanded?: boolean;
  onClick: () => void;
}) {
  return (
    <SharedTooltipTrigger
      side="right"
      label={hint ? `${label} (${hint})` : label}
      render={
        <button
          type="button"
          className="zs-rail-button"
          aria-label={label}
          data-on={on ? "" : undefined}
          aria-expanded={expanded}
          aria-current={on && expanded === undefined ? "page" : undefined}
          onClick={onClick}
        />
      }
    >
      <Icon className="size-[18px]" aria-hidden />
    </SharedTooltipTrigger>
  );
}

function useStagePlaces() {
  const router = useRouter();
  const view = useShownStageView();
  const list = useStageView((state) => state.list);
  const chatAllowed = useZemFlag("cosChat");
  const closeAppModal = useCloseAppModal();
  const go = (next: StageView) => {
    const path = router.state.location.pathname;
    if (!isAppModalPage(path)) return openStageView(next, path);
    // From Settings, close it first; the screen then belongs to the page it returns to.
    const stop = router.subscribe("onResolved", ({ toLocation }) => {
      if (isAppModalPage(toLocation.pathname)) return;
      stop();
      openStageView(next, toLocation.pathname);
    });
    void closeAppModal();
  };
  return {
    view,
    list,
    chatAllowed,
    home: () => go("home"),
    chief: () => go("chief"),
    settings: () => {
      setStageList(false);
      void router.navigate({ to: "/settings" });
    },
  };
}

export default function StageRail() {
  const { isMobile } = useSidebarMobile();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const places = useStagePlaces();
  const listHint = shortcutLabelForCommand(keybindings, "sidebar.toggle");
  const macDesktop = isElectron && isMacPlatform(navigator.platform);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- T3's sidebar shortcut opens the thread list instead of hiding the rail; registered before T3's own listener, which skips handled keys
  useEffect(() => {
    if (isMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        !isSidebarToggleShortcut(event, keybindings, {
          readContext: () => ({ terminalFocus: isTerminalFocused() }),
        })
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      toggleStageList();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isMobile, keybindings]);

  if (isMobile) return <StageThreadList />;

  return (
    <div className="zs-shell" data-zem="stage-rail" data-mac-desktop={macDesktop ? "" : undefined}>
      <nav className="zs-rail" aria-label="Places">
        <span className="zs-logo" aria-hidden>
          oz
        </span>
        <RailButton
          label="Home"
          icon={HouseIcon}
          on={places.view === "home"}
          onClick={places.home}
        />
        <RailButton
          label="Threads"
          hint={listHint}
          icon={ListIcon}
          on={places.list || places.view === null}
          expanded={places.list}
          onClick={toggleStageList}
        />
        {places.chatAllowed ? (
          <RailButton
            label={CHIEF}
            icon={MessageCircleIcon}
            on={places.view === "chief"}
            onClick={places.chief}
          />
        ) : null}
        <StageSpaceRail />
        <span className="zs-rail-gap" />
        <RailButton label="Settings" icon={SettingsIcon} on={false} onClick={places.settings} />
      </nav>
      {places.list ? (
        <div
          className="zs-list-panel"
          onKeyDown={(event) => {
            if (event.key === "Escape") setStageList(false);
          }}
        >
          <StageThreadList />
        </div>
      ) : null}
    </div>
  );
}

/** The phone's bottom bar: the same places as the rail. */
export function StageTabBar() {
  const { setOpenMobile } = useSidebarMobile();
  const places = useStagePlaces();
  const tab = (
    label: string,
    Icon: ComponentType<{ className?: string }>,
    on: boolean,
    onClick: () => void,
  ) => (
    <button
      type="button"
      className="zs-tab"
      data-on={on ? "" : undefined}
      aria-current={on ? "page" : undefined}
      onClick={onClick}
    >
      <Icon className="size-5" />
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="zs-tabbar" aria-label="Places">
      {tab("Home", HouseIcon, places.view === "home", places.home)}
      {tab("Threads", ListIcon, places.view === null, () => setOpenMobile(true))}
      {places.chatAllowed
        ? tab(CHIEF, MessageCircleIcon, places.view === "chief", places.chief)
        : null}
    </nav>
  );
}
