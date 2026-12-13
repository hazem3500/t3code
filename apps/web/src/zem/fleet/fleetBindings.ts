import { useAtomValue } from "@effect/atom-react";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";

import { environmentPresentations } from "../../state/presentation";
import { useProjects, useThreadShells } from "../../state/entities";
import { environmentServerConfigsAtom } from "../../state/server";
import { readGraph, type FleetGraph, type FleetHost, type FleetThreadInput } from "./graph";
import type { LimitConfig } from "./usage";

export function useFleetHosts(): FleetHost[] {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  return [...presentations].map(([id, p]) => ({
    id,
    name: p.entry.target.label,
    online: p.connection.phase === "connected",
  }));
}

export function useFleetLimitConfigs(): ReadonlyMap<string, LimitConfig> {
  return useAtomValue(environmentServerConfigsAtom) as unknown as ReadonlyMap<string, LimitConfig>;
}

export function useFleetGraph(hosts: readonly FleetHost[]): FleetGraph {
  const threads = useThreadShells();
  const projects = useProjects();
  return readGraph({
    machines: hosts.map((h) => ({
      environmentId: h.id,
      environmentLabel: h.name,
      connectionState: h.online ? "connected" : "offline",
      isEnabled: true,
    })),
    projects,
    threads: threads as unknown as FleetThreadInput[],
    status: (t) =>
      resolveThreadListStatus(t as unknown as Parameters<typeof resolveThreadListStatus>[0]),
  });
}
