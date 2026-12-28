/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: Home's side panels, from data T3 already tracks. Limits come from the providers'
 * own usage reports, machines from each connected environment's live load. A panel with nothing
 * behind it renders nothing.
 */
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useSyncExternalStore } from "react";

import { providerClients } from "../../components/settings/providerDriverMeta";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";

const resetWord = (at: number, now: number) => {
  const hours = (at - now) / 3_600_000;
  if (hours < 1) return "resets soon";
  if (hours < 24) return `resets in ${Math.round(hours)}h`;
  if (hours < 24 * 6)
    return `resets ${new Date(at).toLocaleDateString(undefined, { weekday: "short" })}`;
  return `resets in ${Math.round(hours / 24)}d`;
};

function Ring({ used }: { readonly used: number }) {
  const r = 22;
  const length = 2 * Math.PI * r;
  return (
    <svg className="zs-ring" viewBox="0 0 52 52" aria-hidden>
      <circle cx="26" cy="26" r={r} className="zs-ring-track" />
      <circle
        cx="26"
        cy="26"
        r={r}
        className="zs-ring-fill"
        data-tone={used >= 85 ? "bad" : used >= 65 ? "warn" : undefined}
        strokeDasharray={`${(length * used) / 100} ${length}`}
      />
      <text x="26" y="30" textAnchor="middle">
        {used}%
      </text>
    </svg>
  );
}

export function StageLimits({ now }: { readonly now: number }) {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const rings = collectLimitPools(collectLimitAccounts(presentations), now)
    .flatMap((pool) => {
      const window = displayLimitWindows(pool)[0];
      if (!window) return [];
      const reset = window.resets.map((entry) => entry.at).toSorted((a, b) => a - b)[0];
      return [
        {
          key: `${pool.driver}:${window.id}`,
          name: providerClients.get(pool.driver)?.label ?? String(pool.driver),
          window: window.label,
          used: Math.round(window.usedPercent),
          reset: reset === undefined ? null : resetWord(reset, now),
        },
      ];
    })
    .slice(0, 3);
  if (rings.length === 0) return null;
  return (
    <section aria-label="Limits">
      <h2 className="zs-home-head">Limits</h2>
      <ul className="zs-limits">
        {rings.map((ring) => (
          <li key={ring.key}>
            <Ring used={ring.used} />
            <span className="zs-limit-name">{ring.name}</span>
            <span className="zs-home-time">{ring.reset ?? ring.window}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const IDLE = Atom.make(AsyncResult.initial<HostResourcesSnapshot, never>()).pipe(
  Atom.withLabel("zem-stage:machine:idle"),
);
const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
};
const readVisible = () => document.visibilityState !== "hidden";

function Machine({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}) {
  const visible = useSyncExternalStore(subscribeVisibility, readVisible, () => true);
  const result = useAtomValue(
    visible ? serverEnvironment.liveHostResources({ environmentId, input: {} }) : IDLE,
  );
  if (result._tag !== "Success") return null;
  const sample = result.value;
  const memory = Math.round(
    ((sample.totalMemoryBytes - sample.availableMemoryBytes) / sample.totalMemoryBytes) * 100,
  );
  const cpu = sample.cpuUtilization === null ? null : Math.round(sample.cpuUtilization * 100);
  const load = Math.max(memory, cpu ?? 0);
  return (
    <li>
      <span className="zs-machine-row">
        <span className="zs-limit-name">{label}</span>
        <span className="zs-home-time">
          {cpu === null ? "" : `CPU ${cpu}% · `}memory {memory}%
        </span>
      </span>
      <span className="zs-bar" data-tone={load >= 85 ? "bad" : load >= 65 ? "warn" : undefined}>
        <i style={{ width: `${load}%` }} />
      </span>
    </li>
  );
}

export function StageMachines() {
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const machines = [...presentations]
    .filter(([, presentation]) => presentation.connection.phase === "connected")
    .map(([environmentId, presentation]) => ({
      environmentId,
      label: presentation.entry.target.label,
    }));
  if (machines.length === 0) return null;
  return (
    <section aria-label="Machines">
      <h2 className="zs-home-head">Machines</h2>
      <ul className="zs-machines">
        {machines.map((machine) => (
          <Machine key={machine.environmentId} {...machine} />
        ))}
      </ul>
    </section>
  );
}
