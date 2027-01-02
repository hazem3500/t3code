/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the thread list beside the rail. New thread and search first, then Now, then every
 * other thread folded under its project. One line per row, one word at its end.
 */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useRouter } from "@tanstack/react-router";
import { ChevronRightIcon, HouseIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { useSidebarMobile } from "../../components/ui/sidebar";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useShownThreadRouteTarget } from "../../hooks/useShownThreadRouteTarget";
import { startNewThreadFromContext } from "../../lib/chatThreadActions";
import { readNewThreadProjectRef } from "../../lib/newThreadProject";
import { useProjects } from "../../state/entities";
import { useZemListedShells } from "../listedShells";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { closeStageView, openStageView, setStageList, useShownStageView } from "./view";
import { buildStageList, stageProjectKey, stageWord } from "./stageList";
import { useStageSpace } from "./StageSpaces";

/** The thread list that opens beside the rail (and is the whole sheet on a phone). */
export default function StageThreadList() {
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const excluded = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const shells = useZemListedShells();
  const projects = useProjects();
  const nowMinute = useNowMinute();
  const covered = useShownStageView() !== null;
  const shown = useShownThreadRouteTarget().shownTarget;
  const activeKey = !covered && shown?.kind === "server" ? scopedThreadKey(shown.threadRef) : null;
  const newThread = useHandleNewThread();
  const [openProjects, setOpenProjects] = useState<ReadonlySet<string>>(new Set());

  const { inSpace } = useStageSpace();
  const excludedIds = new Set(excluded);
  const threads = shells.filter(
    (thread) => !excludedIds.has(thread.environmentId) && inSpace(thread),
  );
  const nowMs = Date.parse(nowMinute);
  const list = buildStageList(threads, nowMinute);
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );

  const leave = () => {
    if (isMobile) setOpenMobile(false);
    else setStageList(false);
  };
  const openThread = (thread: EnvironmentThreadShell) => {
    leave();
    closeStageView();
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };
  const startThread = () => {
    leave();
    closeStageView();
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
    <div data-zem="stage-list" className="zs-side">
      <div className="zs-actions">
        {isMobile ? (
          <button
            type="button"
            className="zs-row"
            onClick={() => {
              leave();
              openStageView("home", router.state.location.pathname);
            }}
          >
            <span className="zs-row-icon">
              <HouseIcon className="size-4" aria-hidden />
            </span>
            <span className="zs-row-title">Home</span>
          </button>
        ) : null}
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
    </div>
  );
}
