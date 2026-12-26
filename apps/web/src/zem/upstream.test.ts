import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import { describe, expect, it } from "vite-plus/test";

import { mostCommonOwners, upstreamKey, upstreamRepositoryKeys } from "./upstream";

const github = SourceControlProviderKind.make("github");
const NONE = { accounts: "", workPatterns: "" };

/** A checkout whose only configured remote is `remoteName`, so the repository is that remote's. */
const repo = (key: string, remoteName = "origin") => ({
  repositoryIdentity: {
    canonicalKey: key,
    locator: {
      source: "git-remote" as const,
      remoteName,
      remoteUrl: `https://${key}.git`,
    },
    provider: github,
    displayName: key.split("/").slice(1).join("/"),
  },
});

const mine = [repo("github.com/me/site"), repo("github.com/me/blog"), repo("github.com/me/docs")];

describe("upstreamRepositoryKeys", () => {
  it("hides a repo someone else owns when origin is that repo and the fork is a remote named fork", () => {
    const t3code = repo("github.com/pingdotgg/t3code", "origin");
    expect([...upstreamRepositoryKeys([...mine, t3code], NONE)]).toEqual([
      upstreamKey("github.com", "pingdotgg/t3code"),
    ]);
  });

  it("hides the parent of a fork whose origin is the fork", () => {
    const fork = {
      repositoryIdentity: {
        ...repo("github.com/acme/web", "upstream").repositoryIdentity,
        origin: { canonicalKey: "github.com/me/web", remoteUrl: "https://github.com/me/web.git" },
      },
    };
    expect([...upstreamRepositoryKeys([...mine, fork], NONE)]).toEqual([
      upstreamKey("github.com", "acme/web"),
    ]);
  });

  it("lets the accounts setting override the most common owner", () => {
    const projects = [...mine, repo("github.com/pingdotgg/t3code")];
    expect([...upstreamRepositoryKeys(projects, { ...NONE, accounts: "PingDotGG" })]).toEqual([
      upstreamKey("github.com", "me/site"),
      upstreamKey("github.com", "me/blog"),
      upstreamKey("github.com", "me/docs"),
    ]);
  });

  it("keeps an org that matches a work pattern", () => {
    const projects = [...mine, repo("github.com/toggl/track")];
    expect(upstreamRepositoryKeys(projects, { accounts: "", workPatterns: "toggl" }).size).toBe(0);
    expect(upstreamRepositoryKeys(projects, NONE).size).toBe(1);
  });

  it("has nothing to hide without projects", () => {
    expect(upstreamRepositoryKeys([{}], NONE).size).toBe(0);
    expect(mostCommonOwners([])).toEqual([]);
  });
});
