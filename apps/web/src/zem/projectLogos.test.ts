import { describe, expect, it } from "vite-plus/test";

import { zemLogoSlug, zemLogoSlugFor, zemProjectLogoUrl } from "./projectLogos";

const p = (title: string, workspaceRoot: string) => ({ title, workspaceRoot });

describe("zemLogoSlug", () => {
  it("matches Hazem's projects by title, Board name, folder and Toggl repo", () => {
    const cases: Array<[string, string, string | null]> = [
      ["oz-site", "/personal/oz-site", "oz-site"],
      ["hifz", "/home/hazem/work/personal/hifz", "hifz"],
      ["Board", "/home/hazem/work/hazem3500/oz-board", "oz-board"],
      ["Infra", "/home/hazem/work/personal/oz-home", "oz-home"],
      ["Oz Cal", "/elsewhere/cal", "oz-cal"],
      ["marble", "/home/hazem/work/personal/marble", "marble-run"],
      ["skills", "/home/hazem/work/skills-pr-diagrams", "skills"],
      ["Toggl", "/home/hazem/work/toggl", "toggl"],
      ["toki", "/home/hazem/work/toggl/toki", "toggl-toki"],
      ["focus", "/home/hazem/work/toggl/toggl_focus_fe", "toggl-focus-fe"],
      ["Toggl Doop design systems", "/home/hazem/work/toggl/doop-ds-20261125", "toggl"],
      ["komo", "/home/hazem/work/personal/komo", null],
      ["oz-playground", "/home/hazem/work/personal/oz-playground", null],
      ["OZ-BOX Home", "/home/hazem", null],
    ];
    for (const [title, root, slug] of cases) {
      expect(zemLogoSlug(p(title, root)), title).toBe(slug);
    }
  });

  it("only takes a longer slug for a bare name when exactly one starts with it", () => {
    const slugs = new Set(["oz-cal", "oz-home", "marble-run"]);
    expect(zemLogoSlugFor("oz", slugs)).toBeNull();
    expect(zemLogoSlugFor("marble", slugs)).toBe("marble-run");
    expect(zemLogoSlugFor("", slugs)).toBeNull();
  });

  it("serves a bundled PNG for a matched project", () => {
    expect(zemProjectLogoUrl(p("hifz", "/x/hifz"))).toMatch(/hifz.*\.png/);
    expect(zemProjectLogoUrl(p("komo", "/x/komo"))).toBeNull();
  });
});
