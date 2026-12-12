import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { cdp, page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import type { RelatedPullRequest } from "./overview";
import { ZemOverviewView, type ZemOverviewModel } from "./ZemOverview";

// Demo data only: neutral names, no real threads, PRs or Board cards.
const repos = ["acme/web", "acme/api", "acme/docs"];
const many: RelatedPullRequest[] = Array.from({ length: 40 }, (_, index) => {
  const number = 400 + index;
  const repository = repos[index % 3] ?? "acme/web";
  return {
    id: `${repository}#${number}`,
    number,
    repository,
    title: `Invoices: step ${index + 1} of the CSV export, split so each piece reviews on its own`,
    state: index < 4 ? "open" : index < 37 ? "merged" : "closed",
    isDraft: index === 1,
    checks: index === 0 ? "failing" : "passing",
    review: index === 2 ? "review-required" : "approved",
    mergeability: "mergeable",
    updatedAt: `2026-01-${String(10 + (index % 18)).padStart(2, "0")}T00:00:00Z`,
    watched: index < 3,
  } as const;
});

function demo(overrides: Partial<ZemOverviewModel> = {}): ZemOverviewModel {
  return {
    title: "Invoices: CSV export",
    status: "waiting",
    since: null,
    goal: null,
    progress: null,
    error: null,
    latest: { role: "assistant", text: "Split the export into reviewable PRs." },
    decisions: [],
    cards: [],
    pullRequests: many,
    workers: [
      { id: "w1", title: "Write export tests", status: "running" },
      { id: "w2", title: "Review CSV escaping", status: "completed" },
    ],
    branch: "feat/invoice-csv-export",
    changes: { files: 6, additions: 214, deletions: 37 },
    onOpenWorker: () => {},
    onOpenDiff: () => {},
    onOpenUrl: () => {},
    ...overrides,
  };
}

const EPOCH = Date.parse("2026-12-12T04:00:00.000Z");
/** "for 12m" is measured from this pinned clock, never the runner's. */
const pinClock = (): Disposable => {
  // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- only Date is faked; renders still run on real timers
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(EPOCH);
  return { [Symbol.dispose]: () => vi.useRealTimers() };
};
const minutesAgo = (minutes: number) => new Date(EPOCH - minutes * 60_000).toISOString();

const demoWorking = () =>
  demo({
    status: "working",
    since: minutesAgo(12),
    goal: "Ship the invoice CSV export in reviewable pieces",
    progress: { done: 3, total: 5, current: "Escape commas and quotes in customer names" },
    cards: [{ url: "https://board.example.test/?card=c-182", card: "c-182", kind: "card" }],
    workers: [
      { id: "w1", title: "Write export tests", status: "running" },
      { id: "w2", title: "Review CSV escaping", status: "completed" },
      { id: "w3", title: "Check the docs page", status: "completed" },
      { id: "w4", title: "Retry the flaky upload test", status: "failed" },
    ],
  });

const singleRepo: RelatedPullRequest[] = [
  { review: "approved", watched: true, title: "Invoices: CSV export endpoint" },
  { review: "review-required", watched: true, title: "Invoices: escape commas in names" },
  { state: "merged", review: "approved", title: "Invoices: export button" },
  { state: "merged", review: "approved", title: "Invoices: column picker" },
].map((over, index): RelatedPullRequest => ({
  id: `acme/web#${500 + index}`,
  number: 500 + index,
  repository: "acme/web",
  title: over.title,
  state: over.state === "merged" ? "merged" : "open",
  isDraft: false,
  checks: "passing",
  review: over.review === "approved" ? "approved" : "review-required",
  mergeability: "mergeable",
  updatedAt: `2026-01-${String(20 - index).padStart(2, "0")}T00:00:00Z`,
  watched: over.watched === true,
}));

type Screen = Awaited<ReturnType<typeof render>>;

/** Shots run with touch emulated so the 44px finger rows show; height "auto" fits the content. */
async function shoot(
  theme: "light" | "dark",
  width: number,
  name: string,
  model = demo(),
  act: (screen: Screen) => Promise<void> = async (screen) => {
    await expect.element(screen.getByText(/Show all 40/)).toBeVisible();
  },
  height: number | "auto" = 720,
) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  await page.viewport(Math.max(width, 414), 900);
  const container = document.createElement("div");
  container.className = "bg-background text-foreground";
  container.style.width = `${width}px`;
  container.style.height = height === "auto" ? "auto" : `${height}px`;
  await using screen = await render(<ZemOverviewView {...model} />, { container });
  await act(screen);
  await page.screenshot({
    path: `__screenshots__/overview-${name}-${theme}.png`,
    element: container,
  });
}

async function touch(enabled: boolean): Promise<void> {
  await cdp().send("Emulation.setTouchEmulationEnabled", { enabled, maxTouchPoints: 1 });
}

it("names the PR that needs him and keeps every count from one source", async () => {
  const onOpenPullRequest = vi.fn();
  await using screen = await render(<ZemOverviewView {...demo({ onOpenPullRequest })} />);
  await expect.element(screen.getByText("Needs you", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("CI failing on web #400")).toBeVisible();
  await expect.element(screen.getByText("40 PRs · 4 open · 33 merged · 3 closed")).toBeVisible();
  expect(document.body.textContent).not.toContain("Watching 3");
  expect(document.body.textContent).not.toContain("Nothing waiting on you");
  expect(document.body.textContent).not.toContain("No Board card");
  expect(
    document.querySelectorAll("[data-zem=overview] section:nth-of-type(2) button").length,
  ).toBe(4);
  // One status line per PR, no pills.
  await expect.element(screen.getByText("Approved · checks failing")).toBeVisible();
  await expect.element(screen.getByText("Ready to merge")).toBeVisible();
  await expect.element(screen.getByText("Needs review · checks passing")).toBeVisible();
  // Sentence-case headings, and the branch without any worktree path.
  await expect.element(screen.getByText("Pull requests", { exact: true })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Copy branch feat/invoice-csv-export" }))
    .toBeVisible();
  // The shared "Invoices:" lead is stripped so the unique part shows.
  await expect.element(screen.getByText(/Step 1 of the CSV export/)).toBeVisible();
  expect(document.body.textContent).not.toContain("Invoices: step");
  expect(document.body.textContent).not.toContain("mergeable");
  await screen.getByText(/Show all 40/).click();
  await expect.element(screen.getByText("Merged 33")).toBeVisible();
  await screen.getByText("Merged 33").click();
  await screen
    .getByText(/web #403/)
    .first()
    .click();
  expect(onOpenPullRequest).toHaveBeenCalled();
});

it("says how many of the open PRs it watches when nothing needs him", async () => {
  await using screen = await render(<ZemOverviewView {...demo({ pullRequests: singleRepo })} />);
  await expect.element(screen.getByText("Watching", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(/Watching 2 open PRs/)).toBeVisible();
  await expect.element(screen.getByText("Ready to merge")).toBeVisible();
  // One repo: rows carry only the number.
  await expect.element(screen.getByText(/^#500/)).toBeVisible();
});

it("puts a decision in the header and shows Board cards only when the thread has one", async () => {
  const onOpenUrl = vi.fn();
  await using screen = await render(
    <ZemOverviewView
      {...demo({
        status: "approval",
        onOpenUrl,
        decisions: [{ id: "r1", kind: "approval", text: "Run pnpm db:migrate on staging" }],
        cards: [{ url: "https://board.example.test/?card=c-182", card: "c-182", kind: "card" }],
      })}
    />,
  );
  await expect.element(screen.getByText("Needs you")).toBeVisible();
  await expect.element(screen.getByText(/Approve in chat: Run pnpm db:migrate/)).toBeVisible();
  await screen.getByRole("button", { name: /Board card c-182/ }).click();
  expect(onOpenUrl).toHaveBeenCalledWith("https://board.example.test/?card=c-182");
});

it("says what a working thread is doing and for how long, and hides empty sections", async () => {
  using _clock = pinClock();
  await using screen = await render(<ZemOverviewView {...demoWorking()} pullRequests={[]} />);
  await expect.element(screen.getByText("Working", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("for 12m")).toBeVisible();
  await expect
    .element(screen.getByText("Escape commas and quotes in customer names"))
    .toBeVisible();
  await expect.element(screen.getByText("3 of 5 steps")).toBeVisible();
  await expect.element(screen.getByText("Show all 4")).toBeVisible();
  expect(document.body.textContent).not.toContain("Pull requests");
  expect(document.body.textContent).not.toMatch(/[A-Z]{4,} /);
});

it("gives every row a 44px target on touch", async () => {
  await touch(true);
  await using _touch = { [Symbol.asyncDispose]: () => touch(false) };
  expect(window.matchMedia("(pointer: coarse)").matches).toBe(true);
  await using screen = await render(<ZemOverviewView {...demo()} />);
  await expect.element(screen.getByText(/Show all 40/)).toBeVisible();
  const heights = [
    screen.getByRole("button", { name: /web #400/ }),
    screen.getByRole("button", { name: /Show all 40/ }),
    screen.getByRole("button", { name: /Write export tests/ }),
    screen.getByRole("button", { name: /Copy branch/ }),
  ].map((locator) => locator.element().getBoundingClientRect().height);
  for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
});

it("renders light and dark demo screenshots, desktop panel and phone states", async () => {
  using _clock = pinClock();
  await touch(true);
  await using _touch = { [Symbol.asyncDispose]: () => touch(false) };
  const decision = demo({
    status: "approval",
    decisions: [
      { id: "r1", kind: "approval", text: "Run pnpm db:migrate on staging" },
      { id: "r2", kind: "question", text: "Should archived invoices export too?" },
    ],
  });
  const board = demo({
    cards: [
      { url: "https://board.example.test/?card=c-182", card: "c-182", kind: "card" },
      { url: "https://board.example.test/?card=c-190", card: "c-190", kind: "mention" },
      { url: "https://board.example.test/?card=c-204", card: "c-204", kind: "mention" },
    ],
  });
  const idle = demo({
    status: "ready",
    pullRequests: [],
    workers: [],
    branch: null,
    changes: { files: 0, additions: 0, deletions: 0 },
    latest: { role: "assistant", text: "Done. The export handles quotes and commas now." },
  });
  const single = demo({ pullRequests: singleRepo });
  const working = demoWorking();
  for (const theme of ["light", "dark"] as const) {
    await shoot(theme, 380, "panel");
    await shoot(theme, 390, "phone");
    await shoot(
      theme,
      390,
      "show-all",
      demo(),
      async (screen) => {
        await screen.getByText(/Show all 40/).click();
        await screen.getByText("Closed 3").click();
        await expect.element(screen.getByText("Show less")).toBeVisible();
      },
      "auto",
    );
    await shoot(theme, 1024, "desktop", working, async (screen) => {
      await expect.element(screen.getByText(/for 12m/)).toBeVisible();
    });
    await shoot(theme, 390, "working", working, async (screen) => {
      await expect.element(screen.getByText(/for 12m/)).toBeVisible();
    });
    await shoot(theme, 390, "decision", decision, async (screen) => {
      await expect.element(screen.getByText(/Approve in chat/)).toBeVisible();
    });
    await shoot(theme, 390, "board", board, async (screen) => {
      await expect.element(screen.getByRole("button", { name: /Board card c-182/ })).toBeVisible();
    });
    await shoot(
      theme,
      390,
      "idle",
      idle,
      async (screen) => {
        await expect.element(screen.getByText("Idle")).toBeVisible();
      },
      "auto",
    );
    await shoot(
      theme,
      390,
      "single-repo",
      single,
      async (screen) => {
        await expect.element(screen.getByText(/^#500/)).toBeVisible();
      },
      "auto",
    );
  }
  document.documentElement.classList.remove("dark");
});
