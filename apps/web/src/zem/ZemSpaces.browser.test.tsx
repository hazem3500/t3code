import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import Sidebar from "../components/Sidebar";
import { Sidebar as SidebarShell, SidebarProvider } from "../components/ui/sidebar";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useNowMinute } from "../hooks/useNowMinute";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import type { ZemSpace } from "./spaceTypes";
import { useZemStore } from "./store";
import { ZemSpaceBar, zemSwitchSpace } from "./ZemSpaces";
import { ZemSpacesSettings } from "./ZemSpacesSettings";

vi.mock("../state/assets", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useNowMinute", { spy: true });
vi.mock("../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("../commandPaletteBus", () => ({
  openCommandPalette: vi.fn(),
  isCommandPaletteOpen: () => false,
}));
// The real switcher in the footer; the rest of the chrome needs a live server.
vi.mock("../components/sidebar/SidebarChrome", async () => {
  const { ZemSpaceBar } = await import("./ZemSpaces");
  return { SidebarChromeHeader: () => null, SidebarChromeFooter: () => <ZemSpaceBar /> };
});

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
  project("acme-docs", "/code/acme/docs"),
  project("garden-planner", "/code/home/garden"),
  project("reading-list", "/code/home/reading"),
  project("synth-browser", "/code/lab/synth"),
  project("pixel-font", "/code/lab/pixel-font"),
  project("dotfiles", "/code/home/dotfiles"),
];
const TITLES: Record<string, string[]> = {
  "acme-billing": ["Invoices: CSV export", "Billing retries on 5xx", "Flaky export test"],
  "acme-docs": ["Weekly release notes", "Fix broken anchor links", "Onboarding copy pass"],
  "garden-planner": ["Frost dates per region", "Seed tray layout"],
  "reading-list": ["Reading list sync"],
  "synth-browser": ["Synth patch browser"],
  "pixel-font": ["Pixel font kerning"],
  dotfiles: [],
};
const PINNED = new Set(["Invoices: CSV export", "Weekly release notes", "Frost dates per region"]);
const THREADS = PROJECTS.flatMap((item) =>
  (TITLES[item.id] ?? []).map((title, index) => {
    const thread = makeThreadFixture({
      environmentId: ENV,
      id: ThreadId.make(`${item.id}-${index}`),
      projectId: item.id as ProjectId,
      title,
    });
    return PINNED.has(title) ? { ...thread, pinnedAt: thread.createdAt } : thread;
  }),
);

const SPACES: ZemSpace[] = [
  { id: "work", name: "Work", icon: "briefcase", color: "blue", match: "acme", guard: true },
  { id: "personal", name: "Personal", icon: "leaf", color: "green", match: "" },
  { id: "lab", name: "Lab", icon: "flask", color: "amber", match: "lab" },
];

function seed() {
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, spaces: true, threadPulse: false },
    spaces: SPACES,
    activeSpace: "work",
    projectSpaces: { "local:dotfiles": "lab" },
    threadSpaces: {},
    hiddenProjects: ["local:reading-list"],
    pinsMigrated: true,
    spacesIntroduced: true,
  });
  vi.mocked(useNowMinute).mockReturnValue("2026-01-01T00:00");
  vi.mocked(useProjects).mockReturnValue(PROJECTS);
  vi.mocked(useQuietThreadShells).mockReturnValue(THREADS);
  const threadRef = scopeThreadRef(ENV, THREADS[0]!.id);
  vi.mocked(useThreadRouteTarget).mockReturnValue({ kind: "server", threadRef });
  vi.mocked(useHandleNewThread).mockReturnValue({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: null,
    defaultProjectFallbackReady: true,
    handleNewThread: vi.fn(),
    routeDraftId: null,
    routeThreadRef: threadRef,
  });
}

/** What ZemSpaceEffects does in the app: the active space's colour on <html>. */
function mirrorSpaceColor() {
  const paint = () => {
    const { activeSpace, spaces } = useZemStore.getState();
    document.documentElement.dataset.zemSpaceColor =
      spaces.find((space) => space.id === activeSpace)?.color ?? "slate";
  };
  paint();
  const stop = useZemStore.subscribe(paint);
  return () => {
    stop();
    delete document.documentElement.dataset.zemSpaceColor;
  };
}

/** Until the switch glow has faded and every popup has finished fading in. */
async function settled() {
  await vi.waitFor(() => {
    for (const glow of document.querySelectorAll('[data-zem="space-landed"]')) {
      expect(glow.getAnimations().filter((a) => a.playState === "running")).toHaveLength(0);
    }
    for (const form of document.querySelectorAll('[data-zem="space-editor"]')) {
      for (let node: Element | null = form; node; node = node.parentElement) {
        expect(getComputedStyle(node).opacity).toBe("1");
      }
    }
  });
}

/** The whole page, so the sidebar's footer switcher is in it; cropped to the sidebar afterwards. */
async function shootSidebar(path: string) {
  await settled();
  await page.screenshot({ path });
}

function setTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

it("shoots the real sidebar, All view, editor popover and Spaces settings", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  await page.viewport(1280, 800);
  seed();
  stack.defer(mirrorSpaceColor());

  for (const theme of ["light", "dark"] as const) {
    setTheme(theme);
    zemSwitchSpace("work");
    {
      const container = document.createElement("div");
      container.style.cssText = "width:300px;height:640px;display:flex";
      await using screen = await render(
        <SidebarProvider>
          <SidebarShell side="left" collapsible="offcanvas" role="navigation" aria-label="Threads">
            <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
          </SidebarShell>
        </SidebarProvider>,
        { container },
      );
      await expect.element(screen.getByText("Invoices: CSV export").first()).toBeVisible();
      await expect.element(screen.getByText("Frost dates per region")).not.toBeInTheDocument();
      // Pinned rows get a hairline divider under them while Spaces is on.
      await vi.waitFor(() => {
        const divider = document.querySelector('[data-testid="sidebar-pinned-divider"]');
        expect(divider?.getBoundingClientRect().height).toBe(13);
        expect(getComputedStyle(divider!, "::after").height).toBe("1px");
      });
      await shootSidebar(`__screenshots__/real-sidebar-${theme}.png`);

      await userEvent.click(screen.getByRole("tab", { name: /^All/ }));
      await expect.element(screen.getByText("Frost dates per region").first()).toBeVisible();
      // The list measures rows after a switch; shoot once they sit a full row apart.
      await vi.waitFor(() => {
        const top = (title: string) =>
          screen.getByText(title).first().element().getBoundingClientRect().top;
        expect(top("Billing retries on 5xx") - top("Frost dates per region")).toBeGreaterThan(34);
      });
      await shootSidebar(`__screenshots__/real-all-${theme}.png`);

      await userEvent.click(screen.getByRole("button", { name: "New space" }));
      const editor = page.getByRole("form", { name: "New space" });
      await expect.element(editor).toBeVisible();
      await userEvent.keyboard("Reading");
      await expect.element(editor.getByText("Reading", { exact: true })).toBeVisible();
      await settled();
      await page.screenshot({ path: `__screenshots__/real-create-${theme}.png` });
      await userEvent.keyboard("{Escape}");
    }
    // The same popover on a phone: the switcher pinned to the bottom, as in the sidebar sheet.
    {
      await page.viewport(390, 844);
      const container = document.createElement("div");
      container.className = "bg-background text-foreground";
      container.style.cssText = "width:390px;height:100vh;position:relative";
      await using screen = await render(
        <SidebarProvider>
          <div className="absolute inset-x-0 bottom-0 p-2">
            <ZemSpaceBar />
          </div>
        </SidebarProvider>,
        { container },
      );
      await userEvent.click(screen.getByRole("button", { name: "New space" }));
      const editor = page.getByRole("form", { name: "New space" });
      await expect.element(editor).toBeVisible();
      await settled();
      await page.screenshot({ path: `__screenshots__/phone-create-empty-${theme}.png` });
      await userEvent.keyboard("Reading");
      await expect.element(editor.getByText("Reading", { exact: true })).toBeVisible();
      await settled();
      await page.screenshot({ path: `__screenshots__/phone-create-${theme}.png` });
      // The keyboard up: the app asks for resizes-content, so the viewport shrinks by its height.
      await page.viewport(390, 508);
      await vi.waitFor(() => {
        const form = document.querySelector('[data-zem="space-editor"]');
        expect(form?.getBoundingClientRect().bottom ?? 999).toBeLessThan(508);
        expect(document.getAnimations().filter((a) => a.playState === "running")).toHaveLength(0);
      });
      await page.screenshot({ path: `__screenshots__/phone-create-keyboard-${theme}.png` });
      await userEvent.keyboard("{Escape}");
      await expect.element(editor).not.toBeInTheDocument();
      await page.viewport(1280, 800);
    }
    {
      const container = document.createElement("div");
      container.className = "bg-background text-foreground p-6";
      container.style.cssText = "width:760px";
      await using screen = await render(<ZemSpacesSettings />, { container });
      await expect.element(screen.getByText("Day-off guard").first()).toBeVisible();
      await userEvent.click(screen.getByRole("button", { name: /follow the rules/ }));
      await expect.element(screen.getByText("garden-planner")).toBeVisible();
      await page.screenshot({
        path: `__screenshots__/real-settings-${theme}.png`,
        element: container,
      });
    }
  }
});
