// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { UsageDay } from "@t3tools/contracts/usage";

export interface UsagePeriod {
  sinceDay: UsageDay;
  untilDay: UsageDay;
  timeZone: string;
  resolution: "day";
}

export function period(days: number, now = new Date()): UsagePeriod {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const start = new Date(now);
  start.setDate(start.getDate() - days + 1);
  const day = (date: Date) =>
    UsageDay.make(
      [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-"),
    );
  return { sinceDay: day(start), untilDay: day(now), timeZone, resolution: "day" };
}

const PROVIDER_NAMES: Record<string, string> = {
  claude: "Claude",
  claudeAgent: "Claude",
  codex: "Codex",
  antigravity: "Antigravity",
  gemini: "Gemini",
};
export const providerName = (id: string) => PROVIDER_NAMES[id] || id;

export interface LimitWindow {
  readonly kind?: string | undefined;
  readonly label?: string | undefined;
  readonly usedPercent?: number | undefined;
  readonly windowDurationMins?: number | undefined;
  readonly resetsAt?: string | undefined;
}
export interface LimitConfig {
  readonly providers?:
    | readonly {
        readonly driver: string;
        readonly displayName?: string | undefined;
        readonly instanceId?: string | undefined;
        readonly enabled?: boolean | undefined;
        readonly installed?: boolean | undefined;
        readonly usageLimits?:
          | { readonly windows?: readonly LimitWindow[] | undefined }
          | null
          | undefined;
      }[]
    | undefined;
  readonly usageLimitSources?:
    | readonly {
        readonly label: string;
        readonly error?: unknown | undefined;
        readonly accounts?:
          | readonly {
              readonly driver: string;
              readonly plan?: string | undefined;
              readonly usageLimits?:
                | { readonly windows?: readonly LimitWindow[] | undefined }
                | null
                | undefined;
            }[]
          | undefined;
        readonly quotaAccounts?:
          | readonly {
              readonly label: string;
              readonly windows?: readonly LimitWindow[] | undefined;
            }[]
          | undefined;
      }[]
    | undefined;
}

export interface WeeklyRow {
  account: string;
  left: number;
  level: "low" | "warn" | "ok";
  resetLabel: string;
}
export interface WeeklySection {
  title: string;
  rows: WeeklyRow[];
}
export interface WeeklyReport {
  sections: WeeklySection[];
  missing: string[];
  unavailable: { name: string; accounts: string[] }[];
  offline: string[];
}

const WEEK = /\b(weekly|week|7[ -]?days?)\b/i;

export function weeklyReport(
  hosts: readonly { id: string; name: string; online: boolean }[],
  configFor: (id: string) => LimitConfig | undefined,
  now = Date.now(),
): WeeklyReport {
  const reported = new Set<string>();
  const groups = new Map<string, Omit<WeeklyRow, "level">[]>();
  const unavailable = new Map<string, Set<string>>();
  const offline: string[] = [];
  const add = (provider: string, account: string, windows: readonly LimitWindow[] | undefined) => {
    const weekly = (windows || []).filter(
      (w) =>
        Number.isFinite(w.usedPercent) &&
        (w.kind === "weekly" || w.windowDurationMins === 10080 || WEEK.test(w.label ?? "")),
    );
    if (!weekly.length) {
      if (!unavailable.has(provider)) unavailable.set(provider, new Set());
      unavailable.get(provider)!.add(account);
    }
    for (const w of weekly) {
      reported.add(provider);
      const pool = (w.label || "").replace(WEEK, "").replace(/^[\s·|–-]+|[\s·|–-]+$/g, "");
      const title = [provider, pool].filter(Boolean).join(" · ");
      if (!groups.has(title)) groups.set(title, []);
      const left = Math.max(0, Math.min(100, 100 - (w.usedPercent ?? 0)));
      const reset = Date.parse(w.resetsAt ?? "");
      const resetLabel = Number.isFinite(reset)
        ? reset <= now
          ? "Reset due"
          : "Resets " +
            new Date(reset).toLocaleString([], {
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
            })
        : "Reset unknown";
      groups.get(title)!.push({ account, left, resetLabel });
    }
  };
  for (const h of hosts) {
    if (!h.online) {
      offline.push(h.name);
      continue;
    }
    const cfg = configFor(h.id);
    for (const p of cfg?.providers || []) {
      if (p.enabled === false || (!p.usageLimits && !p.installed && !p.enabled)) continue;
      const name = providerName(p.driver) || p.displayName || p.instanceId || p.driver;
      const label = p.displayName || p.instanceId;
      add(
        name,
        [h.name, label?.toLowerCase() === name.toLowerCase() ? "" : label]
          .filter(Boolean)
          .join(" · "),
        p.usageLimits?.windows,
      );
    }
    for (const s of cfg?.usageLimitSources || []) {
      for (const [i, a] of (s.accounts || []).entries())
        add(
          providerName(a.driver),
          [h.name, s.label + " #" + (i + 1), a.plan].filter(Boolean).join(" · "),
          a.usageLimits?.windows,
        );
      for (const a of s.quotaAccounts || []) add(s.label, h.name + " · " + a.label, a.windows);
    }
  }
  const sections = [...groups].map(([title, rows]) => ({
    title,
    rows: rows
      .toSorted((a, b) => a.left - b.left)
      .map((r): WeeklyRow => ({
        ...r,
        level: r.left <= 10 ? "low" : r.left <= 25 ? "warn" : "ok",
      })),
  }));
  return {
    sections,
    missing: [...unavailable.keys()].filter((name) => !reported.has(name)),
    unavailable: [...unavailable].map(([name, accounts]) => ({ name, accounts: [...accounts] })),
    offline,
  };
}

export const formatLeft = (left: number) =>
  left > 0 && left < 1 ? "<1" : String(+left.toFixed(1));

export interface DailyBar {
  day: string;
  tokens: number;
  height: number;
}

export function dailyBars(
  daily: readonly { day: string; totalTokens: number }[] | undefined,
  sinceDay: string,
  days: number,
): DailyBar[] {
  if (days < 2 || !daily?.length) return [];
  const byDay = new Map(daily.map((d) => [d.day, d.totalTokens]));
  const peak = Math.max(1, ...daily.map((d) => d.totalTokens));
  const start = Date.parse(sinceDay);
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const tokens = byDay.get(day) || 0;
    return { day, tokens, height: (100 * tokens) / peak };
  });
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatTokens = (n: number) => compact.format(n);
export const formatPrice = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : usd.format(n));
