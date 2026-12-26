import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { describe, expect, it } from "vite-plus/test";

import { upstreamKey, upstreamRepositoryKeys } from "./upstream";

const github = SourceControlProviderKind.make("github");

const fork = {
  repositoryIdentity: {
    canonicalKey: "github.com/acme/web",
    locator: {
      source: "git-remote" as const,
      remoteName: "upstream",
      remoteUrl: "https://github.com/acme/web.git",
    },
    provider: github,
    displayName: "acme/web",
    origin: { canonicalKey: "github.com/me/web", remoteUrl: "https://github.com/me/web.git" },
  },
};

const own = (key: string, name: string) => ({
  repositoryIdentity: {
    canonicalKey: key,
    locator: {
      source: "git-remote" as const,
      remoteName: "origin",
      remoteUrl: `https://${key}.git`,
    },
    provider: github,
    displayName: name,
  },
});

describe("upstreamRepositoryKeys", () => {
  it("names the parent of a fork and keeps the fork's own repository", () => {
    expect([...upstreamRepositoryKeys([fork, own("github.com/me/site", "me/site")])]).toEqual([
      upstreamKey("github.com", "acme/web"),
    ]);
  });

  it("never hides a repository another project owns", () => {
    expect(upstreamRepositoryKeys([fork, own("github.com/acme/web", "acme/web")]).size).toBe(0);
  });

  it("has nothing to hide without a fork", () => {
    expect(upstreamRepositoryKeys([own("github.com/me/site", "me/site"), {}]).size).toBe(0);
  });
});
