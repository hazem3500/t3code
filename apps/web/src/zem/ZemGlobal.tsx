import { useEffect } from "react";

import { useProjects, useQuietThreadShells } from "../state/entities";
import { ZemCosChat } from "./ZemCosChat";
import { ZemSpaceEffects, useZemSpaceOf } from "./ZemSpaces";
import { useZemDesignDoor } from "./design/store";
import { ZEM_ALL_SPACE, zemProjectSpace, zemResolveSpace } from "./spaces";
import { useZemFlag, useZemStore, zemProjectKey } from "./store";

import "./zem.css";
import "./stage/stage.css";

/** Global Oz Lab pieces. Mounted once beside the sidebar layout. */
export function ZemGlobal() {
  useZemDesignDoor();
  const stage = useZemFlag("stage");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the Stage look lives on <html>, outside React
  useEffect(() => {
    const root = document.documentElement;
    if (stage) root.dataset.zemStage = "";
    else delete root.dataset.zemStage;
    return () => {
      delete root.dataset.zemStage;
    };
  }, [stage]);
  // In Stage the Chief of Staff lives in the sidebar, not in a floating button.
  return (
    <>
      <ZemSpaceEffects />
      {stage ? null : <ZemCosChat />}
    </>
  );
}

interface ZemFilterThread {
  readonly environmentId: string;
  readonly projectId: string;
  readonly id: string;
}

/**
 * Which threads the sidebar lists: the active space, minus hidden projects. Null when nothing
 * filters.
 */
export function useZemThreadFilter(): ((thread: ZemFilterThread) => boolean) | null {
  const projectFilter = useZemProjectFilter();
  const spaceFilter = useZemSpaceThreadFilter();
  if (projectFilter === null && spaceFilter === null) return null;
  return (thread) =>
    (spaceFilter === null || spaceFilter(thread)) &&
    (projectFilter === null || projectFilter(thread.environmentId, thread.projectId));
}

function useZemSpaceThreadFilter(): ((thread: ZemFilterThread) => boolean) | null {
  const spacesOn = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const spaceOf = useZemSpaceOf();
  if (!spacesOn) return null;
  const space = zemResolveSpace(spaces, activeSpace);
  if (space === ZEM_ALL_SPACE) return null;
  return (thread) => spaceOf(thread) === space;
}

/**
 * Project predicate for the sidebar's projects and threads: hidden projects always; with Spaces
 * on, projects that belong to the active space or hold a thread moved into it.
 */
export function useZemProjectFilter():
  | ((environmentId: string, projectId: string) => boolean)
  | null {
  const spacesOn = useZemFlag("spaces");
  const projects = useProjects();
  const shells = useQuietThreadShells();
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const threadSpaces = useZemStore((state) => state.threadSpaces);
  if (spacesOn) {
    const space = zemResolveSpace(spaces, activeSpace);
    if (space === ZEM_ALL_SPACE && hiddenProjects.length === 0) return null;
    const inSpace = new Set<string>();
    if (space !== ZEM_ALL_SPACE) {
      for (const project of projects) {
        if (zemProjectSpace(project, spaces, { projectSpaces }) === space) {
          inSpace.add(zemProjectKey(project));
        }
      }
      for (const shell of shells) {
        if (threadSpaces[`${shell.environmentId}:${shell.id}`] === space) {
          inSpace.add(`${shell.environmentId}:${shell.projectId}`);
        }
      }
    }
    const known = new Set(projects.map((project) => zemProjectKey(project)));
    return (environmentId, projectId) => {
      const key = `${environmentId}:${projectId}`;
      if (hiddenProjects.includes(key)) return false;
      // Threads of a project this client does not know yet are judged by the thread filter.
      return space === ZEM_ALL_SPACE || inSpace.has(key) || !known.has(key);
    };
  }
  return hiddenProjects.length === 0
    ? null
    : (environmentId, projectId) => !hiddenProjects.includes(`${environmentId}:${projectId}`);
}
