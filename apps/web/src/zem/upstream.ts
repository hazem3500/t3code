/**
 * Oz Lab: Issues and Pull requests read a fork's upstream repository as well as the fork. This
 * names the upstream repositories so the pages can hide them; the server is not asked anything.
 */
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";

/** Lower case, so a repository matches whichever way a server spells it. */
export const upstreamKey = (host: string, repository: string) =>
  `${host.toLowerCase()} ${repository.toLowerCase()}`;

/**
 * The repositories that are only some project's upstream. With a fork the bindings run
 * `[primary, origin]`; the primary is the `upstream` remote when there is one, and the origin is
 * the project's own repository. A repository another project owns is never hidden.
 */
export function upstreamRepositoryKeys(
  projects: ReadonlyArray<{ readonly repositoryIdentity?: RepositoryIdentity | null | undefined }>,
): ReadonlySet<string> {
  const own = new Set<string>();
  const upstream = new Set<string>();
  for (const { repositoryIdentity } of projects) {
    const bindings = sourceControlClients.issueBindings(repositoryIdentity);
    bindings.forEach(({ host, scope }, index) => {
      (index === bindings.length - 1 ? own : upstream).add(upstreamKey(host, scope));
    });
  }
  for (const key of own) upstream.delete(key);
  return upstream;
}
