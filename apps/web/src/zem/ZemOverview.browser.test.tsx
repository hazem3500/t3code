import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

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
    updatedAt: null,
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
    worktreePath: "~/demo/work/acme-billing/.worktrees/invoice-csv-export",
    changes: { files: 6, additions: 214, deletions: 37 },
    onOpenWorker: () => {},
    onOpenDiff: () => {},
    onOpenUrl: () => {},
    ...overrides,
  };
}

async function shoot(theme: "light" | "dark", width: number, name: string, model = demo()) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  const container = document.createElement("div");
  container.className = "bg-background text-foreground";
  container.style.width = `${width}px`;
  container.style.height = "720px";
  await using screen = await render(<ZemOverviewView {...model} />, { container });
  await expect.element(screen.getByText(/Show all 40/)).toBeVisible();
  await page.screenshot({
    path: `__screenshots__/overview-${name}-${theme}.png`,
    element: container,
  });
}

it("leads with one status and folds 40 PRs to three rows", async () => {
  const onOpenPullRequest = vi.fn();
  await using screen = await render(<ZemOverviewView {...demo({ onOpenPullRequest })} />);
  await expect.element(screen.getByText("Watching", { exact: true })).toBeVisible();
  await expect.element(screen.getByText(/Watching 3 open PRs/)).toBeVisible();
  await expect.element(screen.getByText("40 PRs · 4 open · 33 merged · 3 closed")).toBeVisible();
  expect(document.body.textContent).not.toContain("Nothing waiting on you");
  expect(document.body.textContent).not.toContain("No Board card");
  expect(
    document.querySelectorAll("[data-zem=overview] section:nth-of-type(2) button").length,
  ).toBe(4);
  await expect.element(screen.getByText("CI failing")).toBeVisible();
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
  await screen.getByText("Board card c-182").click();
  expect(onOpenUrl).toHaveBeenCalledWith("https://board.example.test/?card=c-182");
});

it("renders light and dark demo screenshots, desktop panel and phone", async () => {
  for (const theme of ["light", "dark"] as const) {
    await shoot(theme, 380, "panel");
    await shoot(theme, 390, "phone");
  }
  document.documentElement.classList.remove("dark");
});
