import appCss from "../index.css?inline";
import "./zem.css";

import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { useProject, useQuietThreadShells, useThreadShell } from "../state/entities";
import { makeThreadFixture } from "../test-fixtures";
import { useZemStore } from "./store";
import { ZEM_TABS_EMPTY, useZemTabs } from "./tabs";
import { ZemTitleTabs } from "./ZemTitleTabs";

vi.mock("../state/entities", { spy: true });
vi.mock("../hooks/useThreadActionMenu", () => ({
  useThreadActionMenu: () => ({ openMenu: () => {} }),
}));
vi.mock("../components/chat/guestShareAvailability", async () => {
  const { Atom } = await import("effect/reactivity");
  const never = Atom.make(false);
  return { canShareWithGuestAtom: () => never };
});

// Demo data only: neutral names, no real threads or projects.
const ENV = EnvironmentId.make("local");
const THREAD = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("acme-billing-1"),
  projectId: ProjectId.make("acme-billing"),
  title: "Data fetching for the invoices calendar",
});

it("shows the active tab's title in an empty title bar, with Spaces on", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  document.body.className = "bg-background text-foreground";
  vi.mocked(useProject).mockReturnValue(null);
  vi.mocked(useQuietThreadShells).mockReturnValue([THREAD]);
  vi.mocked(useThreadShell).mockReturnValue(THREAD);
  const state = useZemStore.getState();
  useZemStore.setState({ flags: { ...state.flags, threadTabs: true, spaces: true } });
  useZemTabs.setState({ ...ZEM_TABS_EMPTY, pinNext: null });

  await page.viewport(1440, 800);
  await using screen = await render(
    <header className="flex h-12 w-screen items-center px-5">
      <ZemTitleTabs
        currentRef={scopeThreadRef(ENV, THREAD.id)}
        projectCwd={null}
        rightPanelOpen={false}
        fallback={<span>breadcrumb</span>}
      />
    </header>,
  );

  const tab = screen.getByRole("tab", { selected: true });
  await expect.element(tab).toBeVisible();
  const title = tab.element().querySelector<HTMLElement>("span.truncate");
  expect(title?.textContent).toBe(THREAD.title);
  expect(title!.getBoundingClientRect().width).toBeGreaterThan(120);
  // Nothing is cut off while the bar has room.
  expect(title!.scrollWidth).toBeLessThanOrEqual(title!.clientWidth);
});
