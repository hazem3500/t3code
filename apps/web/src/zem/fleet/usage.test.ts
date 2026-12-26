// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { describe, expect, it } from "vite-plus/test";
import { dailyBars, period, weeklyReport } from "./usage";

describe("fleet usage", () => {
  it("includes today in calendar periods and works across a year boundary", () => {
    const input = period(7, new Date(2026, 0, 2, 0, 1));
    expect(input.sinceDay).toBe("2025-12-27");
    expect(input.untilDay).toBe("2026-01-02");
  });

  it("weeklies keep provider pools, quota accounts, remaining direction and missing data", () => {
    const hosts = [
      { id: "m", name: "Laptop", online: true },
      { id: "x", name: "Other", online: false },
    ];
    const report = weeklyReport(hosts, () => ({
      providers: [
        {
          driver: "claudeAgent",
          displayName: "Claude",
          usageLimits: {
            windows: [
              { kind: "weekly", label: "Weekly", usedPercent: 33 },
              { kind: "weekly", label: "Weekly · Fable", usedPercent: 100 },
              { kind: "session", label: "Five hour", usedPercent: 2 },
            ],
          },
        },
        { driver: "codex", enabled: true },
      ],
      usageLimitSources: [
        {
          label: "Proxy",
          accounts: [
            {
              driver: "antigravity",
              usageLimits: { windows: [{ label: "Gemini Models · Weekly", usedPercent: 85 }] },
            },
          ],
          quotaAccounts: [{ label: "<Team>", windows: [{ label: "7-day", usedPercent: 7 }] }],
        },
      ],
    }));
    const left = new Map(
      report.sections.flatMap((s) =>
        s.rows.map((r) => [s.title + "|" + r.account, r.left] as const),
      ),
    );
    expect([...left.values()].sort((a, b) => a - b)).toEqual([0, 15, 67, 93]);
    expect(report.sections.map((s) => s.title).sort()).toEqual(
      [
        "Claude",
        "Claude · Fable",
        "Gemini Models".length ? "Antigravity · Gemini Models" : "",
        "Proxy",
      ].sort(),
    );
    expect(report.sections.some((s) => s.rows.some((r) => r.account.includes("<Team>")))).toBe(
      true,
    );
    expect(report.missing).toEqual(["Codex"]);
    expect(report.offline).toEqual(["Other"]);
    expect(JSON.stringify(report)).not.toMatch(/Five hour|undefined/);
  });

  it("spreads daily tokens over the whole period", () => {
    const bars = dailyBars([{ day: "2026-01-02", totalTokens: 10 }], "2026-01-01", 3);
    expect(bars.map((b) => b.height)).toEqual([0, 100, 0]);
    expect(dailyBars([], "2026-01-01", 3)).toEqual([]);
  });
});
