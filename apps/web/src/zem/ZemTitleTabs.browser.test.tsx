import appCss from "../index.css?inline";
import "./zem.css";

import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { useProject, useQuietThreadShells, useThreadShell } from "../state/entities";
import { makeThreadFixture } from "../test-fixtures";
import { zemDefaultSpace } from "./spaces";
import { useZemStore } from "./store";
import { ZEM_BUCKET_EMPTY, useZemTabs } from "./tabs";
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
const RESTING = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("acme-billing-2"),
  projectId: ProjectId.make("acme-billing"),
  title: "[from Phone] Fix flaky login test",
});

it("shows whole titles and one clear open tab, with Spaces on", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  document.body.className = "bg-background text-foreground";
  vi.mocked(useProject).mockReturnValue(null);
  vi.mocked(useQuietThreadShells).mockReturnValue([THREAD, RESTING]);
  vi.mocked(useThreadShell).mockImplementation((ref) =>
    ref?.threadId === RESTING.id ? RESTING : THREAD,
  );
  const state = useZemStore.getState();
  // Both demo threads have no matching project rule, so they belong to the default space.
  const home = zemDefaultSpace(state.spaces)!.id;
  useZemStore.setState({
    flags: { ...state.flags, threadTabs: true, spaces: true },
    activeSpace: home,
  });
  const restingKey = scopedThreadKey(scopeThreadRef(ENV, RESTING.id));
  useZemTabs.setState({
    buckets: { [home]: { ...ZEM_BUCKET_EMPTY, tabs: [restingKey], last: restingKey } },
    legacy: null,
    pinNext: null,
  });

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
  // Only the open tab is underlined.
  expect(getComputedStyle(tab.element(), "::after").height).toBe("2px");

  // A resting tab drops the "[from …]" marker and, in one project with nothing pending, any mark.
  const resting = screen.getByRole("tab", { selected: false });
  await expect.element(resting).toBeVisible();
  expect(resting.element().textContent).toBe("Fix flaky login test");
  expect(getComputedStyle(resting.element(), "::after").content).toBe("none");
  expect(resting.element().querySelector("[data-zem-dot], img, svg:not(.lucide-x)")).toBeNull();
});
