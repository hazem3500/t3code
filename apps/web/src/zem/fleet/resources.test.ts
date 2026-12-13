/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { describe, expect, it } from "vitest";
import { loadLevel, snapshot } from "./resources";

const now = 1_800_000_000_000;
const result = {
  _tag: "Success",
  timestamp: now,
  value: {
    sampledAt: 1,
    cpuUtilization: 0.377,
    cpuCount: 8,
    availableMemoryBytes: 6 * 2 ** 30,
    totalMemoryBytes: 16 * 2 ** 30,
  },
};

describe("fleet resources", () => {
  it("uses local receipt timestamps, cpu fractions, real zero and missing counters", () => {
    const s = snapshot(result, now);
    expect(s.cpu).toBe(38);
    expect(s.ram).toBe(63);
    expect(s.gpu).toBeNull();
    expect(snapshot({ ...result, value: { cpuUtilization: 0 } }, now).cpu).toBe(0);
    expect(snapshot({ ...result, value: { cpuUtilization: null } }, now).cpu).toBeNull();
    expect(snapshot({ ...result, value: { totalMemoryBytes: 0, availableMemoryBytes: 0 } }, now).ram).toBeNull();
    expect(snapshot(result, now + 36000).status).toBe("Stale");
    expect(snapshot({ _tag: "Failure" }).status).toBe("Unavailable");
    expect(snapshot(undefined).status).toBe("Sampling…");
  });

  it("grades load levels", () => {
    expect([null, 10, 80, 95].map(loadLevel)).toEqual(["missing", "normal", "busy", "high"]);
  });
});
