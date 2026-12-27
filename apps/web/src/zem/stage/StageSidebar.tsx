/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the sidebar. The team on top (Chief of Staff first, whose face opens the chat),
 * then Now, then every other thread folded under its project. One line per row, one word at its end.
 */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useRouter } from "@tanstack/react-router";
import { ChevronRightIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SidebarChromeFooter, SidebarChromeHeader } from "../../components/sidebar/SidebarChrome";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { isElectron } from "../../env";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useShownThreadRouteTarget } from "../../hooks/useShownThreadRouteTarget";
import { startNewThreadFromContext } from "../../lib/chatThreadActions";
import { readNewThreadProjectRef } from "../../lib/newThreadProject";
import { useProjects, useQuietThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import type { ZemFleetBot } from "../omb";
import { useZemFlag } from "../store";
import { BotFace, moodOf } from "./BotFace";
import { closeStageChief, openStageChief, useStageChief } from "./chief";
import { buildStageList, stageProjectKey, stageWord } from "./stageList";
import { useStageCrew } from "./useStageCrew";

const STATE_LINE: Record<ZemFleetBot["state"], string> = {
  working: "Working",
  waiting: "Waiting on you",
  stuck: "Stuck",
  done: "Done",
  idle: "Here",
};

export default function StageSidebar() {
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const excluded = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const shells = useQuietThreadShells();
  const projects = useProjects();
  const nowMinute = useNowMinute();
  const crew = useStageCrew();
  const chiefOpen = useStageChief((state) => state.open);
  const chatAllowed = useZemFlag("cosChat");
  const shown = useShownThreadRouteTarget().shownTarget;
  const activeKey =
    !chiefOpen && shown?.kind === "server" ? scopedThreadKey(shown.threadRef) : null;
  const newThread = useHandleNewThread();
  const [openProjects, setOpenProjects] = useState<ReadonlySet<string>>(new Set());

  const excludedIds = new Set(excluded);
  const threads = shells.filter((thread) => !excludedIds.has(thread.environmentId));
  const nowMs = Date.parse(nowMinute);
  const list = buildStageList(threads, nowMinute);
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );

  const leave = () => {
    if (isMobile) setOpenMobile(false);
  };
  const openThread = (thread: EnvironmentThreadShell) => {
    leave();
    closeStageChief();
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };
  const startThread = () => {
    leave();
    closeStageChief();
    void startNewThreadFromContext({
      activeDraftThread: newThread.activeDraftThread,
      activeThread: newThread.activeThread ?? undefined,
      defaultProjectRef: newThread.defaultProjectRef,
      handleNewThread: (ref) => newThread.handleNewThread(readNewThreadProjectRef(ref)),
    }).then((started) => {
      if (!started) openCommandPalette({ open: "new-thread-in" });
    });
  };
  const toggleProject = (key: string) =>
    setOpenProjects((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const row = (thread: EnvironmentThreadShell) => {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const project = projectByKey.get(stageProjectKey(thread));
    const word = stageWord(thread, nowMs);
    return (
      <li key={key}>
        <button
          type="button"
          className="zs-row"
          data-active={key === activeKey ? "" : undefined}
          aria-current={key === activeKey ? "page" : undefined}
          onClick={() => openThread(thread)}
        >
          <span className="zs-row-icon">
            {project ? <ProjectFavicon project={project} className="size-4" /> : null}
          </span>
          <span className="zs-row-title">{thread.title || "Untitled thread"}</span>
          {word.text ? (
            <span className="zs-row-word" data-tone={word.tone}>
              {word.text}
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  return (
    <div data-zem="stage-sidebar" className="zs-side">
      <SidebarChromeHeader isElectron={isElectron} />
      {crew.chief ? (
        <section className="zs-crew" aria-label="Team">
          <button
            type="button"
            className="zs-chief"
            disabled={!chatAllowed}
            data-active={chiefOpen ? "" : undefined}
            onClick={() => {
              leave();
              openStageChief();
            }}
          >
            <BotFace
              body={crew.chief.body}
              color={crew.chief.color}
              mood={moodOf(crew.chief.state)}
              size={32}
              label={crew.chief.name}
            />
            <span className="zs-chief-text">
              <span className="zs-chief-name">{crew.chief.name}</span>
              <span className="zs-chief-state">{STATE_LINE[crew.chief.state]}</span>
            </span>
          </button>
          {crew.others.length > 0 ? (
            <ul className="zs-crew-faces">
              {crew.others.map((bot) => (
                <li key={bot.id}>
                  <SharedTooltipTrigger
                    label={`${bot.name} · ${STATE_LINE[bot.state]}`}
                    render={<span className="zs-crew-face" />}
                  >
                    <BotFace
                      body={bot.body}
                      color={bot.color}
                      mood={moodOf(bot.state)}
                      size={28}
                      label={bot.name}
                    />
                  </SharedTooltipTrigger>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      <div className="zs-actions">
        <button type="button" className="zs-row" onClick={startThread}>
          <span className="zs-row-icon">
            <PlusIcon className="size-4" aria-hidden />
          </span>
          <span className="zs-row-title">New thread</span>
        </button>
        <button
          type="button"
          className="zs-row"
          onClick={() => {
            leave();
            openCommandPalette();
          }}
        >
          <span className="zs-row-icon">
            <SearchIcon className="size-4" aria-hidden />
          </span>
          <span className="zs-row-title">Search</span>
          <kbd className="zs-row-word">⌘K</kbd>
        </button>
      </div>
      <nav className="zs-scroll" aria-label="Threads">
        {list.now.length > 0 ? (
          <section>
            <h2 className="zs-head">Now</h2>
            <ul>{list.now.map(row)}</ul>
          </section>
        ) : null}
        {list.projects.length > 0 ? (
          <section>
            <h2 className="zs-head">Projects</h2>
            <ul>
              {list.projects.map((group) => {
                const project = projectByKey.get(group.projectKey);
                const open = openProjects.has(group.projectKey);
                return (
                  <li key={group.projectKey}>
                    <button
                      type="button"
                      className="zs-row"
                      aria-expanded={open}
                      onClick={() => toggleProject(group.projectKey)}
                    >
                      <span className="zs-row-icon">
                        {project ? <ProjectFavicon project={project} className="size-4" /> : null}
                      </span>
                      <span className="zs-row-title">{project?.title ?? "Project"}</span>
                      <span className="zs-row-word" data-tone="quiet">
                        {group.threads.length}
                      </span>
                      <ChevronRightIcon className="zs-fold size-3.5" aria-hidden />
                    </button>
                    {open ? <ul className="zs-nested">{group.threads.map(row)}</ul> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </nav>
      <SidebarChromeFooter isElectron={isElectron} />
    </div>
  );
}
