import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { useThreadShells } from "./threadShells";
import * as entities from "../state/entities";
import * as environments from "../state/environments";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import { zemOmb } from "./omb";
import * as omb from "./omb";
import { useZemStore } from "./store";
import { ZemCosPanel, ZemFleetStrip } from "./ZemCos";
import { ZemKanban } from "./ZemKanban";
import { ZemLabSettings } from "./ZemLabSettings";
import { ZemJumpPalette } from "./ZemPalette";

vi.mock("../state/assets", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("./threadShells", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("./omb", { spy: true });

// Demo data only: neutral names, no real threads or projects.
const ENV = EnvironmentId.make("local");
function project(id: string, root: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: ENV,
    title: id,
    workspaceRoot: root,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}
const PROJECTS = [
  project("acme-billing", "/code/acme/billing"),
  project("garden-planner", "/code/home/garden"),
];

// A fixed "now"; only Date is faked so the Kanban's relative times stay put.
const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
function pr(number: number, state: string, extra: Record<string, unknown> = {}) {
  return {
    host: "github.com",
    repository: "example/acme",
    number,
    url: `https://github.com/example/acme/pull/${number}`,
    source: "created",
    linkedAt: hoursAgo(5),
    snapshot: {
      state,
      title: "Change",
      headBranch: "change",
      baseBranch: "main",
      isDraft: false,
      updatedAt: null,
      syncedAt: hoursAgo(1),
      ...extra,
    },
    stack: null,
  };
}
function thread(projectId: string, n: number, title: string, patch: Record<string, unknown> = {}) {
  const base = makeThreadFixture({
    environmentId: ENV,
    id: ThreadId.make(`${projectId}-${n}`),
    projectId: projectId as ProjectId,
    title,
  });
  return { ...base, updatedAt: hoursAgo(n), ...patch } as typeof base;
}
const running = { status: "running", activeRunId: "r1", updatedAt: hoursAgo(0) };
const THREADS = [
  thread("acme-billing", 1, "Invoices: CSV export", { runtime: running }),
  thread("acme-billing", 2, "Billing retries on 5xx", { hasPendingApprovals: true }),
  thread("acme-billing", 3, "Flaky export test", {
    pullRequests: [pr(41, "open", { checksState: "failing" })],
  }),
  thread("garden-planner", 4, "Frost dates per region"),
  thread("garden-planner", 5, "Seed tray layout", {
    pullRequests: [pr(42, "open", { checksState: "passing" })],
  }),
  thread("garden-planner", 7, "Compost timer", { runtime: running, blockedOnThreadWait: true }),
  thread("garden-planner", 6, "Reading list sync", {
    settledOverride: "settled",
    settledAt: hoursAgo(20),
  }),
];

const SIZES = { phone: [390, 844], desktop: [1280, 800] } as const;
const THEMES = ["light", "dark"] as const;

function seed() {
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, kanban: true, jumpPalette: true, spaces: true, chiefOfStaff: true },
    spaces: [
      { id: "work", name: "Work", icon: "briefcase", color: "blue", match: "acme" },
      { id: "personal", name: "Personal", icon: "leaf", color: "green", match: "" },
      { id: "lab", name: "Lab", icon: "flask", color: "amber", match: "lab-only" },
    ],
    activeSpace: "all",
    hiddenProjects: [],
    pinsMigrated: true,
    spacesIntroduced: true,
  });
  vi.mocked(useProjects).mockReturnValue(PROJECTS);
  vi.mocked(useThreadShells).mockReturnValue(THREADS);
  vi.mocked(useQuietThreadShells).mockReturnValue(THREADS);
}

/** Until every finite animation (popups fading in, the switch flash) has finished. */
async function frame() {
  await vi.waitFor(() => {
    const busy = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .filter((animation) => animation.playState === "running");
    expect(busy).toHaveLength(0);
  });
}

it("shoots Kanban, Lab settings, palette and Chief of Staff at phone and desktop sizes", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- only Date is faked, so the relative times in the shots stay put; renders still run on real timers
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  stack.defer(() => vi.useRealTimers());
  seed();

  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of THEMES) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.body.className = "bg-background text-foreground";

      // Kanban with cards, then scoped to a space with nothing in it.
      useZemStore.setState({ activeSpace: "all", kanbanOpen: true });
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Invoices: CSV export")).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/polish-kanban-${size}-${theme}.png` });
      }
      // Personal: its only Working thread waits on another thread, so nothing spins.
      useZemStore.setState({ activeSpace: "personal", kanbanOpen: true });
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Compost timer")).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/polish-kanban-idle-${size}-${theme}.png` });
      }
      useZemStore.setState({ activeSpace: "lab", kanbanOpen: true });
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByRole("region", { name: "Kanban" })).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/polish-kanban-empty-${size}-${theme}.png` });
      }
      useZemStore.setState({ activeSpace: "all", kanbanOpen: false });

      // Lab settings, as it sits in Settings; a tall viewport so the whole list fits.
      await page.viewport(width, 2600);
      {
        const container = document.createElement("div");
        container.className = "bg-background p-4 text-foreground";
        container.style.cssText = `width:${Math.min(width, 760)}px`;
        await using screen = await render(
          <div className="flex flex-col gap-6">
            <ZemLabSettings />
          </div>,
          { container },
        );
        await expect.element(screen.getByText(/Oz Lab/).first()).toBeVisible();
        // Grow the page to the whole list, so nothing below the fold is cut from the shot.
        await page.viewport(width, Math.ceil(container.getBoundingClientRect().height) + 40);
        await frame();
        await page.screenshot({
          path: `__screenshots__/polish-settings-${size}-${theme}.png`,
          element: container,
        });
      }

      await page.viewport(width, height);

      // The jump palette.
      {
        await using screen = await render(<ZemJumpPalette />);
        await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
        await expect.element(screen.getByText("Invoices: CSV export")).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/polish-palette-${size}-${theme}.png` });
      }

      // Ask Chief of Staff: the panel with a demo chat and a busy fleet.
      {
        vi.mocked(environments.useEnvironmentHttpBaseUrl).mockReturnValue("http://demo.local");
        vi.mocked(entities.useThreadShell).mockReturnValue(THREADS[0] ?? null);
        vi.mocked(entities.useThreadProjection).mockReturnValue(null);
        vi.mocked(omb.zemOmbFind).mockResolvedValue({
          base: "http://demo.local/zem/omb",
          health: { service: "zem-omb", paired: true },
        });
        vi.spyOn(zemOmb, "chat").mockResolvedValue({
          bot: { id: "cos", name: "Chief of Staff" },
          threadId: "demo",
          messages: [
            { id: "1", role: "user", text: "Is the CSV export ready to ship?" },
            {
              id: "2",
              role: "bot",
              text: "Almost: one flaky test left. I asked the builder to fix it.",
            },
          ],
          working: false,
          waiting: false,
          openUrl: "http://demo.local/chat",
        });
        vi.spyOn(zemOmb, "fleet").mockResolvedValue({
          bots: [
            { id: "a", name: "Builder", state: "working" },
            { id: "b", name: "Reviewer", state: "waiting" },
            { id: "c", name: "Deployer", state: "stuck" },
          ],
        });
        const container = document.createElement("div");
        container.className = "flex flex-col bg-background text-foreground";
        container.style.cssText = `width:${Math.min(width, 420)}px;height:640px`;
        await using screen = await render(
          <ZemCosPanel
            threadRef={scopeThreadRef(ENV, THREADS[0]!.id)}
            visible
            pullRequest={null}
          />,
          { container },
        );
        await vi
          .waitFor(() => expect(container.textContent).toContain("flaky test"), {
            timeout: 4000,
          })
          .catch(() => undefined);
        void screen;
        await frame();
        await page.screenshot({
          path: `__screenshots__/polish-cos-${size}-${theme}.png`,
          element: container,
        });
      }

      // The fleet strip alone.
      {
        const container = document.createElement("div");
        container.className = "bg-background p-3 text-foreground";
        container.style.cssText = "width:360px";
        await using _strip = await render(
          <ZemFleetStrip
            bots={[
              { id: "a", name: "Builder", state: "working" },
              { id: "b", name: "Reviewer", state: "waiting" },
              { id: "c", name: "Deployer", state: "stuck" },
            ]}
          />,
          { container },
        );
        await page.screenshot({
          path: `__screenshots__/polish-fleet-${size}-${theme}.png`,
          element: container,
        });
      }
    }
  }
});
