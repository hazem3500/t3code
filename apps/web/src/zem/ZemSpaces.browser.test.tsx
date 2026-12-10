import "~/index.css";
import "./zem.css";

import { useEffect, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { ZEM_DEFAULT_SPACES } from "./spaceTypes";
import { ZemPinnedView, ZemSpaceBarView, type ZemPinRow } from "./ZemSpaces";

// Demo data only: neutral names, no real threads or projects.
const PINS: Record<string, ZemPinRow[]> = {
  work: [
    { key: "w1", title: "Invoices: CSV export", tone: "waiting", jumpLabel: "⌘1" },
    { key: "w2", title: "Billing retries on 5xx", tone: "running", jumpLabel: "⌘2" },
    { key: "w3", title: "Weekly release notes", tone: "idle", jumpLabel: "⌘3" },
  ],
  personal: [
    { key: "p1", title: "Garden planner: frost dates", tone: "running", jumpLabel: "⌘1" },
    { key: "p2", title: "Reading list sync", tone: "idle", jumpLabel: "⌘2" },
  ],
};

const THREADS: Record<string, Array<{ project: string; titles: string[] }>> = {
  work: [
    { project: "acme-billing", titles: ["Invoices: CSV export", "Billing retries on 5xx"] },
    { project: "acme-docs", titles: ["Weekly release notes", "Fix broken anchor links"] },
  ],
  personal: [
    { project: "garden-planner", titles: ["Garden planner: frost dates", "Seed tray layout"] },
    { project: "reading-list", titles: ["Reading list sync"] },
  ],
};

const WAITING = { work: 2, personal: 1 };

function DemoSidebar(props: { initial: string; onPick?: (id: string) => void }) {
  const [active, setActive] = useState(props.initial);
  const color = ZEM_DEFAULT_SPACES.find((space) => space.id === active)?.color ?? "purple";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the demo space colour onto <html>, like ZemSpaceEffects
  useEffect(() => {
    document.documentElement.dataset.zemSpaceColor = color;
  }, [color]);
  return (
    <div
      data-sidebar="sidebar"
      className="flex h-full flex-col bg-sidebar text-sidebar-foreground"
      style={{ width: 280 }}
    >
      <div className="px-3 pt-3 pb-2 text-xs font-medium text-muted-foreground">Threads</div>
      <ZemPinnedView
        spaceName={active}
        rows={PINS[active] ?? []}
        currentKey={PINS[active]?.[0]?.key ?? null}
        canPinCurrent={false}
        onOpen={() => {}}
        onUnpin={() => {}}
        onMove={() => {}}
        onPinCurrent={() => {}}
      />
      <div className="flex-1 overflow-hidden px-2">
        {(THREADS[active] ?? []).map((group) => (
          <div key={group.project} className="pb-2">
            <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
              {group.project}
            </div>
            {group.titles.map((title) => (
              <div key={title} className="truncate rounded-md px-2 py-1 text-sm">
                {title}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="border-t border-border pb-2">
        <ZemSpaceBarView
          spaces={ZEM_DEFAULT_SPACES}
          active={active}
          waiting={WAITING}
          onPick={(id) => {
            setActive(id);
            props.onPick?.(id);
          }}
        />
      </div>
    </div>
  );
}

it("switches spaces, shows that space's pins and badges the other space", async () => {
  const onPick = vi.fn();
  await using screen = await render(<DemoSidebar initial="work" onPick={onPick} />);
  await expect.element(screen.getByText("Weekly release notes").first()).toBeVisible();
  const personal = screen.getByRole("tab", { name: /Personal/ });
  await expect.element(personal).toHaveAccessibleName(/1 waiting on you/);
  await personal.click();
  expect(onPick).toHaveBeenCalledWith("personal");
  await expect
    .element(screen.getByRole("tab", { name: /Personal/ }))
    .toHaveAttribute("aria-selected", "true");
  await expect
    .element(screen.getByRole("tab", { name: /Work/ }))
    .toHaveAccessibleName(/2 waiting on you/);
  await expect.element(screen.getByText("Reading list sync").first()).toBeVisible();
  expect(document.documentElement.dataset.zemSpaceColor).toBe("teal");
});

it("hides the pinned section when a space has no pins and nothing to pin", async () => {
  await using screen = await render(
    <ZemPinnedView
      spaceName="Work"
      rows={[]}
      currentKey={null}
      canPinCurrent={false}
      onOpen={() => {}}
      onUnpin={() => {}}
      onMove={() => {}}
      onPinCurrent={() => {}}
    />,
  );
  expect(screen.container.textContent).toBe("");
});

async function shoot(space: string, theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  const container = document.createElement("div");
  container.className = "bg-background text-foreground";
  container.style.width = "280px";
  container.style.height = "520px";
  await using screen = await render(<DemoSidebar initial={space} />, { container });
  await expect.element(screen.getByRole("tab", { name: /Work/ })).toBeVisible();
  await page.screenshot({
    path: `__screenshots__/spaces-${space}-${theme}.png`,
    element: container,
  });
}

it("renders light and dark demo screenshots of both spaces", async () => {
  for (const theme of ["light", "dark"] as const) {
    await shoot("work", theme);
    await shoot("personal", theme);
  }
  document.documentElement.classList.remove("dark");
  delete document.documentElement.dataset.zemSpaceColor;
});
