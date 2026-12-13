/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/ui/button";
import { Toggle } from "../../components/ui/toggle";
import { ToggleGroup } from "../../components/ui/toggle-group";
import { cn } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { serverEnvironment } from "../../state/server";
import { terminalEnvironment } from "../../state/terminal";
import { attachedTerminalSessionAtom } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { useUsage } from "../../state/usage";
import type { FleetHost } from "./graph";
import { useNow } from "./open";
import {
  GPU_COMMANDS,
  gib,
  loadLevel,
  parseGPU,
  percent,
  readSince,
  snapshot,
  type HostResourcesResult,
} from "./resources";
import {
  dailyBars,
  formatLeft,
  formatPrice,
  formatTokens,
  period,
  providerName,
  weeklyReport,
  type LimitConfig,
  type LimitWindow,
} from "./usage";

const GPU_FIRST_SAMPLE_MS = 1200;
const GPU_INTERVAL_MS = 15000;
const GPU_DEADLINE_MS = 12000;
const GPU_THREAD = "fleet-gpu-probe";

type GpuProbe =
  | { state: "idle" }
  | { state: "starting" }
  | { state: "running"; value: number | null }
  | { state: "error"; message: string };

function useGpuProbe(
  environmentId: EnvironmentId | null,
  os: string | undefined,
  cwd: string | null,
) {
  const open = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const write = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const close = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const [probe, setProbe] = useState<GpuProbe>({ state: "idle" });
  const stopRef = useRef<(() => void) | null>(null);
  const command = os ? GPU_COMMANDS[os] : undefined;
  const supported = Boolean(environmentId && cwd && command);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setProbe({ state: "idle" });
  };

  const start = async () => {
    if (!environmentId || !cwd || !command || stopRef.current) return;
    const terminalId = `gpu-${Math.random().toString(36).slice(2, 8)}`;
    const target = { threadId: GPU_THREAD, terminalId };
    let stopped = false;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let release = () => {};
    stopRef.current = () => {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      release();
      void close({ environmentId, input: { ...target, deleteHistory: true } });
    };
    setProbe({ state: "starting" });
    const opened = await open({ environmentId, input: { ...target, cwd, cols: 200, rows: 24 } });
    if (stopped) return;
    if (opened._tag !== "Success") {
      stopRef.current = null;
      setProbe({ state: "error", message: "GPU monitor could not start" });
      return;
    }
    const sessionAtom = attachedTerminalSessionAtom(environmentId, target);
    release = appAtomRegistry.subscribe(sessionAtom, () => undefined, { immediate: true });
    const sample = async () => {
      if (stopped) return;
      const before = appAtomRegistry.get(sessionAtom).output.nextOffset;
      const wrote = await write({ environmentId, input: { ...target, data: command + "\r" } });
      if (stopped) return;
      if (wrote._tag !== "Success") {
        setProbe({ state: "error", message: "GPU monitor could not run" });
        return;
      }
      const deadline = Date.now() + GPU_DEADLINE_MS;
      const poll = () => {
        if (stopped) return;
        const output = appAtomRegistry.get(sessionAtom).output;
        const parsed = parseGPU(readSince(output.chunks, before));
        if (parsed !== undefined) {
          setProbe({ state: "running", value: parsed });
          timers.add(setTimeout(sample, GPU_INTERVAL_MS));
        } else if (Date.now() > deadline) {
          setProbe({ state: "error", message: "GPU monitor timed out" });
        } else {
          timers.add(setTimeout(poll, 400));
        }
      };
      timers.add(setTimeout(poll, GPU_FIRST_SAMPLE_MS));
    };
    void sample();
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the probe terminal when the panel unmounts
  useEffect(() => () => stopRef.current?.(), []);

  return { probe, supported, start, stop };
}

function Meter({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | null | undefined;
  detail?: string;
}) {
  return (
    <div className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(value != null ? { "aria-valuenow": value } : {})}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          data-level={loadLevel(value)}
          className={cn(
            "h-full rounded-full bg-success data-[level=busy]:bg-warning data-[level=high]:bg-destructive",
          )}
          style={{ width: `${value ?? 0}%` }}
        />
      </div>
      <span className="tabular-nums">
        {percent(value)}
        {detail ? <span className="text-muted-foreground"> · {detail}</span> : null}
      </span>
    </div>
  );
}

function MachineRow({
  host,
  environmentId,
  os,
  cwd,
}: {
  host: FleetHost;
  environmentId: EnvironmentId;
  os: string | undefined;
  cwd: string | null;
}) {
  const result = useAtomValue(serverEnvironment.liveHostResources({ environmentId, input: {} }));
  const s = host.online
    ? snapshot(result as HostResourcesResult)
    : { status: "Unavailable" as const };
  const gpu = useGpuProbe(environmentId, os, cwd);
  const gpuValue = s.gpu ?? (gpu.probe.state === "running" ? gpu.probe.value : null);
  const gpuLabel =
    gpu.probe.state === "idle"
      ? "Monitor GPU"
      : gpu.probe.state === "error"
        ? "Retry GPU"
        : "Stop GPU";
  return (
    <li className="grid gap-1.5 rounded-lg border bg-card p-3" data-fleet="host">
      <div className="flex items-center gap-1.5 text-sm font-medium">
        <span
          className={cn(
            "size-1.5 rounded-full",
            host.online ? "bg-success" : "bg-muted-foreground",
          )}
        />
        <span className="truncate">{host.name}</span>
        {os ? (
          <span className="ml-auto text-xs font-normal text-muted-foreground">{os}</span>
        ) : null}
      </div>
      {s.status ? (
        <p className="text-xs text-muted-foreground">{host.online ? s.status : "Offline"}</p>
      ) : (
        <>
          <Meter label="CPU" value={s.cpu} {...(s.cores ? { detail: `${s.cores} cores` } : {})} />
          <Meter
            label="RAM"
            value={s.ram}
            {...(s.free != null && s.total != null ? { detail: `${gib(s.free)} free` } : {})}
          />
          <Meter label="GPU" value={gpuValue} />
          {gpu.probe.state === "error" ? (
            <p role="status" className="text-xs text-destructive-foreground">
              {gpu.probe.message}
            </p>
          ) : null}
          {s.gpu == null && gpu.supported ? (
            <Button
              size="xs"
              variant="outline"
              className="justify-self-start"
              onClick={() =>
                gpu.probe.state === "idle" || gpu.probe.state === "error"
                  ? void gpu.start()
                  : gpu.stop()
              }
            >
              {gpuLabel}
            </Button>
          ) : null}
        </>
      )}
    </li>
  );
}

export function MachinesPanel({
  hosts,
  environmentIds,
  osFor,
  cwdFor,
}: {
  hosts: readonly FleetHost[];
  environmentIds: ReadonlyMap<string, EnvironmentId>;
  osFor: (environmentId: string) => string | undefined;
  cwdFor: (environmentId: string) => string | null;
}) {
  if (!hosts.length)
    return <p className="p-3 text-sm text-muted-foreground">No machines connected.</p>;
  return (
    <ul className="grid gap-2 p-3">
      {hosts.map((h) => {
        const environmentId = environmentIds.get(h.id);
        return environmentId ? (
          <MachineRow
            key={h.id}
            host={h}
            environmentId={environmentId}
            os={osFor(h.id)}
            cwd={cwdFor(h.id)}
          />
        ) : null;
      })}
    </ul>
  );
}

type UsageMode = "weekly" | "activity" | "limits";
const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
] as const;
const BREAKDOWN_COLORS = ["#91b9ff", "#76d4b0", "#c0a3f9", "#ff946b"];

function Windows({ windows }: { windows: readonly LimitWindow[] | undefined }) {
  const now = useNow(60_000);
  return (
    <>
      {(windows ?? [])
        .filter((w) => Number.isFinite(w.usedPercent))
        .map((w) => {
          const pct = Math.min(100, Math.max(0, w.usedPercent ?? 0));
          const reset = Date.parse(w.resetsAt ?? "");
          return (
            <div
              key={`${w.kind}:${w.label}:${w.windowDurationMins}:${w.resetsAt}`}
              className="grid gap-0.5 text-xs"
            >
              <div className="flex justify-between gap-2">
                <span className="truncate">{w.label || w.kind}</span>
                <b className="tabular-nums">{Math.round(pct)}% used</b>
              </div>
              <div
                role="meter"
                aria-label={w.label || w.kind || "Limit"}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div className="h-full rounded-full bg-info" style={{ width: `${pct}%` }} />
              </div>
              {reset ? (
                <small className="text-muted-foreground">
                  {reset > now ? "Resets " : "Last reset "}
                  {new Date(reset).toLocaleString([], {
                    weekday: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </small>
              ) : null}
            </div>
          );
        })}
    </>
  );
}

function AllLimits({
  hosts,
  configFor,
}: {
  hosts: readonly FleetHost[];
  configFor: (id: string) => LimitConfig | undefined;
}) {
  return (
    <div className="grid gap-3">
      {hosts.map((h) => {
        const config = h.online ? configFor(h.id) : undefined;
        const groups: {
          id: string;
          name: string;
          windows: readonly LimitWindow[] | undefined;
        }[] = [];
        for (const p of config?.providers ?? [])
          groups.push({
            id: `p:${p.instanceId ?? p.driver}`,
            name: p.displayName || p.instanceId || p.driver,
            windows: p.usageLimits?.windows,
          });
        for (const s of config?.usageLimitSources ?? []) {
          for (const [i, a] of (s.accounts ?? []).entries())
            groups.push({
              id: `a:${s.label}:${a.driver}:${i}`,
              name: [s.label, a.driver + " " + (i + 1), a.plan].filter(Boolean).join(" · "),
              windows: a.usageLimits?.windows,
            });
          for (const a of s.quotaAccounts ?? [])
            groups.push({
              id: `q:${s.label}:${a.label}`,
              name: s.label + " · " + a.label,
              windows: a.windows,
            });
        }
        return (
          <section key={h.id} className="grid gap-1.5">
            <b className="text-sm">{h.name}</b>
            {!h.online ? <small className="text-muted-foreground">Offline</small> : null}
            {h.online && config?.usageLimitSources?.some((s) => s.error) ? (
              <small className="text-muted-foreground">Some limits unavailable</small>
            ) : null}
            {groups.map((g) => (
              <div key={g.id} className="grid gap-1">
                <h4 className="text-xs font-medium text-muted-foreground">{g.name}</h4>
                <Windows windows={g.windows} />
              </div>
            ))}
            {h.online && !groups.length ? (
              <small className="text-muted-foreground">No provider limits reported</small>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function Weekly({
  hosts,
  configFor,
  now,
}: {
  hosts: readonly FleetHost[];
  configFor: (id: string) => LimitConfig | undefined;
  now: number;
}) {
  const report = weeklyReport(hosts, configFor, now);
  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between">
        <b className="text-sm">Weekly limits</b>
        <small className="text-muted-foreground">Remaining by account</small>
      </div>
      {report.missing.length ? (
        <small className="text-muted-foreground">
          {report.missing.join(", ")} · No weekly quota reported
        </small>
      ) : null}
      {report.sections.length ? (
        report.sections.map((s) => (
          <section key={s.title} className="grid gap-1.5">
            <b className="text-xs">{s.title}</b>
            {s.rows.map((r) => (
              <div key={r.account} className="grid gap-0.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="truncate">{r.account}</span>
                  <strong
                    className={cn(
                      "tabular-nums",
                      r.level === "low" && "text-destructive-foreground",
                      r.level === "warn" && "text-warning-foreground",
                    )}
                  >
                    {formatLeft(r.left)}%{" "}
                    <small className="font-normal text-muted-foreground">left</small>
                  </strong>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      r.level === "low"
                        ? "bg-destructive"
                        : r.level === "warn"
                          ? "bg-warning"
                          : "bg-success",
                    )}
                    style={{ width: `${r.left}%` }}
                  />
                </div>
                <small className="text-muted-foreground">{r.resetLabel}</small>
              </div>
            ))}
          </section>
        ))
      ) : (
        <p className="text-sm text-muted-foreground">No weekly limits reported.</p>
      )}
      {report.unavailable.length ? (
        <section className="grid gap-1">
          <h3 className="text-xs font-medium">Weekly limit unavailable</h3>
          {report.unavailable.map((u) => (
            <div key={u.name} className="text-xs">
              {u.name}
              <small className="block text-muted-foreground">{u.accounts.join(", ")}</small>
            </div>
          ))}
        </section>
      ) : null}
      {report.offline.length ? (
        <p className="text-xs text-muted-foreground">Offline · {report.offline.join(", ")}</p>
      ) : null}
    </div>
  );
}

function Activity({ hosts }: { hosts: readonly FleetHost[] }) {
  const [days, setDays] = useState<number>(7);
  const input = period(days);
  const usage = useUsage(input);
  const t = usage.merged;
  const answered = usage.selectedEnvironments.filter((e) => e.summary);
  const bars = dailyBars(t.daily, input.sinceDay, days);
  const parts = [
    ["Input", t.uncachedInputTokens],
    ["Cache reads", t.cachedInputTokens],
    ["Cache writes", t.cacheCreationTokens],
    ["Output", t.outputTokens],
  ] as const;
  const unpriced = t.costQuality.unpricedShare;
  return (
    <div className="grid gap-3">
      <ToggleGroup
        aria-label="Usage period"
        value={[String(days)]}
        onValueChange={(v) => v[0] && setDays(Number(v[0]))}
      >
        {RANGES.map((r) => (
          <Toggle key={r.days} value={String(r.days)}>
            {r.label}
          </Toggle>
        ))}
      </ToggleGroup>
      <small className="text-muted-foreground">
        {input.sinceDay === input.untilDay
          ? input.untilDay
          : `${input.sinceDay} – ${input.untilDay}`}{" "}
        · {answered.length} of {hosts.length} machines reporting
      </small>
      {t.records ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid">
              <small className="text-muted-foreground">Recorded tokens</small>
              <strong aria-label={`${t.totalTokens.toLocaleString()} tokens`}>
                {formatTokens(t.totalTokens)}
              </strong>
            </div>
            <div className="grid">
              <small className="text-muted-foreground">
                Est. API value{unpriced ? " · partial" : ""}
              </small>
              <strong>{unpriced === 1 ? "n/a" : formatPrice(t.costUsd)}</strong>
            </div>
          </div>
          {bars.length ? (
            <div aria-label="Daily processed tokens" className="flex h-12 items-end gap-px">
              {bars.map((b) => (
                <div
                  key={b.day}
                  aria-label={`${b.day} · ${b.tokens.toLocaleString()} tokens`}
                  className="flex h-full flex-1 items-end"
                >
                  <span
                    className="w-full rounded-t-sm bg-info/70"
                    style={{ height: `${b.height}%`, minHeight: b.tokens ? 2 : 0 }}
                  />
                </div>
              ))}
            </div>
          ) : null}
          <div className="flex h-2 overflow-hidden rounded-full bg-muted">
            {parts.map(([name, value], i) => (
              <i
                key={name}
                style={{ background: BREAKDOWN_COLORS[i], flex: value }}
              />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            {parts.map(([name, value], i) => (
              <div key={name} className="flex items-center gap-1.5">
                <i className="size-2 rounded-full" style={{ background: BREAKDOWN_COLORS[i] }} />
                <span className="flex-1">{name}</span>
                <span>{formatTokens(value)}</span>
              </div>
            ))}
          </div>
          <small className="text-muted-foreground">
            {t.sessions.toLocaleString()} sessions
            {t.reasoningTokens
              ? ` · Output includes ${formatTokens(t.reasoningTokens)} reasoning tokens`
              : ""}
          </small>
          {unpriced ? (
            <p className="text-xs text-muted-foreground">
              Some records have no price. Cost covers priced activity only.
            </p>
          ) : null}
          {t.duplicateSources.length ? (
            <p className="text-xs text-muted-foreground">Shared sources count once in the total.</p>
          ) : null}
          <h3 className="text-xs font-medium">Providers &amp; models</h3>
          <div className="grid gap-0.5 text-xs">
            {t.providers.map((p) => (
              <div key={p.provider} className="grid gap-0.5">
                <div className="grid grid-cols-[1fr_auto_auto] gap-2 font-medium">
                  <b>{providerName(p.provider)}</b>
                  <span>{formatTokens(p.totalTokens)}</span>
                  <span className="min-w-12 text-right">
                    {t.models.some(
                      (m) => m.provider === p.provider && m.unpricedRecords < m.records,
                    )
                      ? formatPrice(p.costUsd)
                      : "n/a"}
                  </span>
                </div>
                {t.models
                  .filter((m) => m.provider === p.provider)
                  .map((m) => (
                    <div
                      key={m.model}
                      className="grid grid-cols-[1fr_auto_auto] gap-2 text-muted-foreground"
                    >
                      <span className="truncate pl-2">{m.model}</span>
                      <span>{formatTokens(m.totalTokens)}</span>
                      <span className="min-w-12 text-right">
                        {m.unpricedRecords === m.records ? "n/a" : formatPrice(m.costUsd)}
                      </span>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {usage.isPending
            ? "Loading usage…"
            : answered.length
              ? "No activity recorded for this period."
              : "No reports available yet."}
        </p>
      )}
      <h3 className="text-xs font-medium">Machines</h3>
      <div className="grid gap-1 text-xs">
        {usage.environments.map((e) => {
          const own = e.summary;
          const status = !e.isConnected
            ? "Offline"
            : e.error
              ? "Report unavailable"
              : e.isPending
                ? "Loading…"
                : e.accessRequests.length
                  ? "Access needed in T3 Usage"
                  : !own
                    ? "No usage sources"
                    : own.sources.some((s) => s.status !== "ok")
                      ? own.sources
                          .filter((s) => s.status !== "ok")
                          .map((s) => `${s.fingerprint.provider} · ${s.status}`)
                          .join(" · ")
                      : "";
          return (
            <div key={e.environmentId} className="grid gap-0.5">
              <div className="flex justify-between gap-2">
                <span className="truncate">{e.label}</span>
                <span className="text-muted-foreground">{own ? "Reporting" : ""}</span>
              </div>
              {status ? <small className="text-muted-foreground">{status}</small> : null}
            </div>
          );
        })}
      </div>
      <small className="text-muted-foreground">
        Estimated API value uses reported or model pricing. Subscription charges can differ.
      </small>
    </div>
  );
}

export function UsagePanel({
  hosts,
  configFor,
  now,
}: {
  hosts: readonly FleetHost[];
  configFor: (id: string) => LimitConfig | undefined;
  now: number;
}) {
  const [mode, setMode] = useState<UsageMode>("weekly");
  return (
    <div className="grid gap-3 p-3">
      <ToggleGroup
        aria-label="Usage view"
        value={[mode]}
        onValueChange={(v) => v[0] && setMode(v[0] as UsageMode)}
      >
        <Toggle value="weekly">Weekly</Toggle>
        <Toggle value="activity">Activity</Toggle>
        <Toggle value="limits">All limits</Toggle>
      </ToggleGroup>
      {mode === "weekly" ? <Weekly hosts={hosts} configFor={configFor} now={now} /> : null}
      {mode === "activity" ? <Activity hosts={hosts} /> : null}
      {mode === "limits" ? <AllLimits hosts={hosts} configFor={configFor} /> : null}
    </div>
  );
}
