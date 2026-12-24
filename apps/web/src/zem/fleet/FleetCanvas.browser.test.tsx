import appCss from "../../index.css?inline";
import "../zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { SidebarMenu, SidebarProvider } from "../../components/ui/sidebar";
import { useProjects } from "../../state/entities";
import { useThreadShells } from "../threadShells";
import { makeThreadFixture } from "../../test-fixtures";
import { useZemStore } from "../store";
import { FleetCanvas } from "./FleetCanvas";
import { FleetEntry } from "./FleetEntry";
import { setFleetCanvasOpen } from "./open";

vi.mock("../../state/entities", { spy: true });
vi.mock("../threadShells", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../localApi", { spy: true });
vi.mock("../ZemThreadChrome", () => ({ useOpenThread: () => vi.fn() }));

const ENV = EnvironmentId.make("local");
const THREAD = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("billing-1"),
  projectId: ProjectId.make("acme-billing"),
  title: "Invoices: CSV export",
});

it.each([
  ["desktop", 1280, 800],
  ["390px phone", 390, 800],
] as const)("opens and closes the Fleet canvas on %s", async (_name, width, height) => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => setFleetCanvasOpen(false));
  localStorage.clear();
  stack.defer(() => localStorage.clear());
  document.body.className = "bg-background text-foreground";
  await page.viewport(width, height);
  vi.mocked(useProjects).mockReturnValue([]);
  vi.mocked(useThreadShells).mockReturnValue([THREAD]);

  const flags = useZemStore.getState().flags;
  stack.defer(() => useZemStore.setState({ flags }));
  useZemStore.setState({ flags: { ...flags, fleetCanvas: false } });

  await using screen = await render(
    <SidebarProvider>
      <SidebarMenu>
        <FleetEntry />
      </SidebarMenu>
      <FleetCanvas />
    </SidebarProvider>,
  );
  await expect
    .element(screen.getByRole("button", { name: "Fleet canvas" }))
    .not.toBeInTheDocument();
  useZemStore.setState({ flags: { ...flags, fleetCanvas: true } });
  expect(document.querySelector('[data-fleet="canvas"]')).toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Fleet canvas" }));
  await expect.element(screen.getByRole("dialog", { name: "Fleet canvas" })).toBeVisible();
  expect(document.documentElement.hasAttribute("data-zem-fleet-open")).toBe(true);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  expect(document.querySelector('[data-fleet="canvas"]')?.contains(document.activeElement)).toBe(
    true,
  );

  await expect
    .element(screen.getByRole("button", { name: "Group by project" }))
    .toHaveAttribute("aria-pressed", "false");
  await userEvent.click(screen.getByRole("button", { name: "Group by project" }));
  await expect
    .element(screen.getByRole("button", { name: "Group by project" }))
    .toHaveAttribute("aria-pressed", "true");

  await userEvent.click(screen.getByRole("button", { name: "Close Fleet canvas" }));
  expect(document.querySelector('[data-fleet="canvas"]')).toBeNull();
  expect(document.documentElement.hasAttribute("data-zem-fleet-open")).toBe(false);
});
