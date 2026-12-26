/**
 * Oz Lab: Issues and Pull requests read a fork's parent repository as well as the fork. This names
 * the repositories that are not yours so the pages can hide them; the server is not asked anything.
 * Ownership is the repository's owner, never a remote's name, because checkouts name remotes freely.
 */
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";

import { parseZemPatterns } from "./spaceTypes";

type ProjectWithRepository = {
  readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
};

/** Lower case, so a repository matches whichever way a server spells it. */
export const upstreamKey = (host: string, repository: string) =>
  `${host.toLowerCase()} ${repository.toLowerCase()}`;

const ownerOf = (scope: string) => scope.split("/")[0]?.toLowerCase() ?? "";

function bindingsOf(projects: ReadonlyArray<ProjectWithRepository>) {
  return projects.flatMap(({ repositoryIdentity }) =>
    sourceControlClients.issueBindings(repositoryIdentity),
  );
}

/**
 * The owner that appears most among the projects' repositories (each repository once). The older
 * servers do not tell a client which GitHub account is signed in, so this stands in for it.
 */
export function mostCommonOwners(projects: ReadonlyArray<ProjectWithRepository>): string[] {
  const repositories = new Set(
    bindingsOf(projects).map(({ host, scope }) => upstreamKey(host, scope)),
  );
  const counts = new Map<string, number>();
  for (const key of repositories) {
    const owner = ownerOf(key.split(" ")[1] ?? "");
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  const top = Math.max(0, ...counts.values());
  return top === 0 ? [] : [...counts].filter(([, count]) => count === top).map(([owner]) => owner);
}

/**
 * Repositories whose owner is not yours: not one of `accounts` (else the most common owner), and
 * not matching a work pattern, which is how an org you work in stays visible.
 */
export function upstreamRepositoryKeys(
  projects: ReadonlyArray<ProjectWithRepository>,
  options: { readonly accounts: string; readonly workPatterns: string },
): ReadonlySet<string> {
  const listed = parseZemPatterns(options.accounts);
  const mine = new Set(listed.length > 0 ? listed : mostCommonOwners(projects));
  const patterns = parseZemPatterns(options.workPatterns).map((pattern) =>
    pattern.replace(/\/+$/, ""),
  );
  const hidden = new Set<string>();
  for (const { host, scope } of bindingsOf(projects)) {
    const owner = ownerOf(scope);
    if (mine.has(owner) || patterns.some((pattern) => pattern !== "" && owner.includes(pattern)))
      continue;
    hidden.add(upstreamKey(host, scope));
  }
  return hidden;
}
