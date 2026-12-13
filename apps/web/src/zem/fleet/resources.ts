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
