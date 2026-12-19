// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.

const FRESH_FOR_MS = 35000;

export interface HostResourcesResult {
  readonly _tag?: string;
  readonly timestamp?: number;
  readonly value?: {
    readonly sampledAt?: number;
    readonly cpuUtilization?: number | null;
    readonly cpuCount?: number;
    readonly availableMemoryBytes?: number;
    readonly totalMemoryBytes?: number;
    readonly gpuUtilization?: number | null;
  } | null;
}

export interface ResourceSnapshot {
  status?: "Unavailable" | "Sampling…" | "Stale" | undefined;
  cpu?: number | null | undefined;
  cores?: number | undefined;
  ram?: number | null | undefined;
  free?: number | null | undefined;
  total?: number | null | undefined;
  gpu?: number | null | undefined;
  time?: number | undefined;
}

const ratio = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 100) : null;

export function snapshot(
  result: HostResourcesResult | undefined,
  now = Date.now(),
): ResourceSnapshot {
  if (result?._tag !== "Success")
    return { status: result?._tag === "Failure" ? "Unavailable" : "Sampling…" };
  const r = result.value;
  const time = result.timestamp ?? r?.sampledAt;
  if (
    !r ||
    typeof time !== "number" ||
    !Number.isFinite(time) ||
    now - time > FRESH_FOR_MS ||
    time > now + 5000
  )
    return { status: "Stale" };
  const free = r.availableMemoryBytes;
  const total = r.totalMemoryBytes;
  const valid =
    typeof free === "number" &&
    typeof total === "number" &&
    Number.isFinite(free) &&
    Number.isFinite(total) &&
    total > 0 &&
    free >= 0 &&
    free <= total;
  return {
    cpu: ratio(r.cpuUtilization),
    cores: r.cpuCount,
    ram: valid ? ratio(1 - free / total) : null,
    free: valid ? free : null,
    total: valid ? total : null,
    gpu: ratio(r.gpuUtilization),
    time,
  };
}

export const gib = (bytes: number) =>
  (bytes / 1073741824).toLocaleString("en", { maximumFractionDigits: 1 }) + " GiB";
export const percent = (n: number | null | undefined) => (n == null ? "-" : n + "%");
export const loadLevel = (n: number | null | undefined) =>
  n == null ? "missing" : n >= 95 ? "high" : n >= 80 ? "busy" : "normal";

export const GPU_COMMANDS: Record<string, string> = {
  darwin: `/usr/sbin/ioreg -r -d 1 -c IOAccelerator | /usr/bin/awk -F '"Device Utilization %"=' 'NF>1 {print "FLEET_GPU=" int($2)} END {print "FLEET_END"}'`,
  linux: `/bin/sh -c 'if command -v nvidia-smi >/dev/null; then nvidia-smi --query-gpu=utilization.gpu --format=csv,noheader,nounits; else for f in /sys/class/drm/card*/device/gpu_busy_percent; do if [ -r "$f" ]; then cat "$f"; fi; done; fi' | /usr/bin/awk '/^[0-9]+$/ {print "FLEET_GPU=" $1} END {print "FLEET_END"}'`,
  windows: `powershell.exe -NoProfile -NonInteractive -Command "Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Select-Object Name,UtilizationPercentage | ConvertTo-Csv -NoTypeInformation; Write-Output FLEET_END"`,
};

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const ENGINE_ROW = /^"pid_\d+_(luid_[^"]+_phys_\d+_eng_\d+)_engtype_[^"]+","(\d+)"$/i;

export function parseGPU(data: string): number | null | undefined {
  const values: number[] = [];
  const engines = new Map<string, number>();
  for (const raw of data.replace(ANSI, "").split(/[\r\n]+/)) {
    const line = raw.trim();
    const sample = line.match(/^FLEET_GPU=(\d{1,3})$/);
    if (sample && Number(sample[1]) <= 100) values.push(Number(sample[1]));
    const row = line.match(ENGINE_ROW);
    if (row) engines.set(row[1]!, (engines.get(row[1]!) ?? 0) + Number(row[2]));
    if (line === "FLEET_END")
      return values.length || engines.size
        ? Math.min(100, Math.max(...values, ...engines.values()))
        : null;
  }
  return undefined;
}

export interface TerminalChunk {
  readonly startOffset: number;
  readonly data: string;
}
export function readSince(chunks: readonly TerminalChunk[], start: number): string {
  return chunks
    .filter((chunk) => chunk.startOffset + chunk.data.length > start)
    .map((chunk) => chunk.data.slice(Math.max(0, start - chunk.startOffset)))
    .join("");
}
