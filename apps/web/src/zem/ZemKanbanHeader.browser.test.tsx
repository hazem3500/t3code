import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import {
  PanelLayoutControls,
  WorkspaceTitlebarControls,
} from "../components/chat/PanelLayoutControls";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { useThreadShells } from "./threadShells";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import { useZemStore } from "./store";
import { ZemKanban } from "./ZemKanban";

vi.mock("../state/assets", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("./threadShells", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../localApi", { spy: true });

// Demo data only: neutral names, no real threads or projects.
const ENV = EnvironmentId.make("local");
const PROJECT: Project = {
  id: ProjectId.make("acme-billing"),
  environmentId: ENV,
  title: "acme-billing",
  workspaceRoot: "/code/acme/billing",
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
};
const THREADS = [
  makeThreadFixture({
    environmentId: ENV,
    id: ThreadId.make("acme-billing-1"),
    projectId: PROJECT.id,
    title: "Invoices: CSV export",
  }),
];

const noop = () => {};

/** A thread as ChatView lays it out: the main inset, plus its fixed top-right panel toggles. */
function ThreadUnderKanban() {
  return (
    <>
      <main data-slot="sidebar-inset" className="relative h-screen w-screen bg-background" />
      <WorkspaceTitlebarControls
        showMaximizeControl
        rightPanelOpen={false}
        animationsActive={false}
        maximized={false}
        onToggleMaximized={noop}
        maximizeShortcutLabel={null}
      >
        <PanelLayoutControls
          terminalAvailable
          terminalOpen={false}
          terminalShortcutLabel={null}
          threadPanelOpen={false}
          threadPanelPresentation="inline"
          threadPanelShortcutLabel={null}
          rightPanelAvailable
          rightPanelOpen={false}
          rightPanelShortcutLabel={null}
          onToggleTerminal={noop}
          onToggleThreadPanel={noop}
          onToggleRightPanel={noop}
        />
      </WorkspaceTitlebarControls>
      <ZemKanban />
    </>
  );
}

function overlaps(a: DOMRect, b: DOMRect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

it("keeps the thread's panel toggles off the Kanban header", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  document.body.className = "bg-background text-foreground";
  vi.mocked(useProjects).mockReturnValue([PROJECT]);
  vi.mocked(useThreadShells).mockReturnValue(THREADS);
  vi.mocked(useQuietThreadShells).mockReturnValue(THREADS);
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, kanban: true, kanbanBacklog: false, spaces: false },
    activeSpace: "all",
    hiddenProjects: [],
    boardUrl: "https://board.example.com",
    kanbanOpen: false,
  });

  for (const width of [1366, 2000]) {
    await page.viewport(width, 800);
    await using screen = await render(<ThreadUnderKanban />);
    const toggles = () =>
      [...document.querySelectorAll<HTMLElement>("[data-panel-layout-controls] button")].filter(
        (button) => button.checkVisibility({ visibilityProperty: true }),
      );
    expect(toggles().length).toBeGreaterThan(0);

    // Opened after the inset exists, as in the app, so the Kanban covers it instead of the window.
    await act(() => useZemStore.setState({ kanbanOpen: true }));
    const board = screen.getByRole("button", { name: /Open the Board/ });
    const close = screen.getByRole("button", { name: "Close Kanban (Esc)" });
    await expect.element(board).toBeVisible();
    await expect.element(close).toBeVisible();
    await page.screenshot({ path: `__screenshots__/kanban-header-${width}.png` });

    for (const button of [board.element(), close.element()]) {
      const rect = button.getBoundingClientRect();
      for (const toggle of toggles()) {
        expect(
          overlaps(rect, toggle.getBoundingClientRect()),
          `${button.getAttribute("aria-label")} vs ${toggle.getAttribute("aria-label")}`,
        ).toBe(false);
      }
    }

    await act(() => useZemStore.setState({ kanbanOpen: false }));
    expect(toggles().length).toBeGreaterThan(0);
  }
});
