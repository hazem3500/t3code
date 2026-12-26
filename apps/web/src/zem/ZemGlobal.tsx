import { useState } from "react";

import { useProjects, useQuietThreadShells } from "../state/entities";
import { ZemSpaceEffects, useZemSpaceOf } from "./ZemSpaces";
import { ZEM_ALL_SPACE, zemProjectSpace, zemResolveSpace } from "./spaces";
import { openUrl } from "./ZemThreadChrome";
import { useZemFlag, useZemStore, zemIsImageUrl, zemProjectKey } from "./store";

import "./zem.css";

/** Global Oz Lab pieces. Mounted once beside the sidebar layout. */
export function ZemGlobal() {
  return <ZemSpaceEffects />;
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

// ── Image thumbnails in messages ──────────────────────────────────────────────

export function ZemImageThumb({ href }: { href: string | undefined }) {
  const enabled = useZemFlag("imagePreviews");
  const [failed, setFailed] = useState(false);
  if (!enabled || failed || !zemIsImageUrl(href)) return null;
  return (
    <span data-zem="image-thumb" className="mt-1.5 mb-1 block">
      <img
        src={href}
        alt=""
        className="block max-h-56 max-w-full sm:max-w-sm cursor-zoom-in rounded-lg border border-border object-cover"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onClick={(event) => {
          event.preventDefault();
          openUrl(href);
        }}
      />
    </span>
  );
}
