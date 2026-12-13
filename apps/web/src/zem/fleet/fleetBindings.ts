/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Binds the Fleet port of Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B) to T3's typed state. See ./LICENSE.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useMemo } from "react";

import { useProjects, useThreadShells } from "../../state/entities";
import { environmentThreadDetails } from "../../state/threads";
import { environmentPresentations } from "../../state/presentation";
import { environmentServerConfigsAtom } from "../../state/server";
import { vcsEnvironment } from "../../state/vcs";
import { useEnvironmentQuery } from "../../state/query";
import {
  key,
  readGraph,
  type FleetGraph,
  type FleetHost,
  type FleetNode,
  type FleetProjection,
} from "./graph";
import type { LimitConfig } from "./usage";

export function useFleetHosts(): {
  hosts: FleetHost[];
  environmentIds: ReadonlyMap<string, EnvironmentId>;
} {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  return useMemo(() => {
    const environmentIds = new Map<string, EnvironmentId>();
    const hosts: FleetHost[] = [];
    for (const [id, p] of presentations) {
      environmentIds.set(id, id);
      hosts.push({ id, name: p.entry.target.label, online: p.connection.phase === "connected" });
    }
    return { hosts, environmentIds };
  }, [presentations]);
}

export function useFleetLimitConfig(): (environmentId: string) => LimitConfig | undefined {
  const configs = useAtomValue(environmentServerConfigsAtom);
  return (environmentId) => {
    for (const [id, config] of configs) if (id === environmentId) return config;
    return undefined;
  };
}

export function useFleetOs(): (environmentId: string) => string | undefined {
  const configs = useAtomValue(environmentServerConfigsAtom);
  return (environmentId) => {
    for (const [id, config] of configs)
      if (id === environmentId) return config.environment.platform.os;
    return undefined;
  };
}

const projectionsAtom = Atom.family((signature: string) => {
  const refs: { environmentId: EnvironmentId; threadId: string }[] = JSON.parse(signature);
  return Atom.make((get) => {
    const out = new Map<string, FleetProjection>();
    for (const ref of refs) {
      const detail = get(
        environmentThreadDetails.quietThreadAtom(scopeThreadRef(ref.environmentId, ref.threadId)),
      );
      if (detail) out.set(key(ref.environmentId, ref.threadId), detail.projection);
    }
    return out;
  });
});

export function useFleetProjections(
  refs: readonly { environmentId: EnvironmentId; threadId: string }[],
): ReadonlyMap<string, FleetProjection> {
  return useAtomValue(projectionsAtom(JSON.stringify(refs)));
}

export function useFleetGraph(
  hosts: readonly FleetHost[],
  projections: ReadonlyMap<string, FleetProjection>,
): FleetGraph {
  const threads = useThreadShells();
  const projects = useProjects();
  return useMemo(() => {
    const statuses = new Map(
      threads.map((t) => [key(t.environmentId, t.id), resolveThreadListStatus(t)]),
    );
    return readGraph(
      {
        machines: hosts.map((h) => ({
          environmentId: h.id,
          environmentLabel: h.name,
          connectionState: h.online ? "connected" : "offline",
          isEnabled: true,
        })),
        projects,
        threads,
        status: (t) => statuses.get(key(t.environmentId, t.id)),
      },
      projections,
    );
  }, [hosts, projects, threads, projections]);
}

export function useFleetGit(
  node: FleetNode | null,
  environmentIds: ReadonlyMap<string, EnvironmentId>,
) {
  const environmentId = node ? (environmentIds.get(node.env) ?? null) : null;
  const cwd = node?.cwd ?? null;
  return useEnvironmentQuery(
    environmentId && cwd ? vcsEnvironment.status({ environmentId, input: { cwd } }) : null,
  );
}
