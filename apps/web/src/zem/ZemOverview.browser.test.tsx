import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { PullRequestRowView, ZemOverviewView, type ZemOverviewModel } from "./ZemOverview";

// Demo data only: neutral names, no real threads, PRs or Board cards.
function demo(overrides: Partial<ZemOverviewModel> = {}): ZemOverviewModel {
  return {
    status: "approval",
    updatedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
    goal: "Add CSV export to the invoices page",
    progress: { done: 3, total: 5, current: "Wire the export button to the API" },
    error: null,
    latest: { role: "assistant", text: "Tests pass locally. I need your OK to run the migration." },
    decisions: [
      { id: "r1", kind: "approval", text: "Run pnpm db:migrate on the staging database" },
      { id: "r2", kind: "question", text: "Should the export include archived invoices?" },
    ],
    cards: [
      { url: "https://board.example.test/?card=c-182", card: "c-182", kind: "card" },
      { url: "https://board.example.test/?card=c-140", card: "c-140", kind: "mention" },
    ],
    boardUrl: "https://board.example.test/",
    pullRequestCount: 2,
    pullRequests: [
      <PullRequestRowView
        key="1"
        number={412}
        title="Invoices: CSV export"
        state="open"
        isDraft={false}
        checks="passing"
        review="review-required"
        mergeability="mergeable"
        onOpen={() => {}}
      />,
      <PullRequestRowView
        key="2"
        number={409}
        title="Billing: shared date helpers"
        state="open"
        isDraft
        checks="failing"
        review={null}
        mergeability="conflicting"
        onOpen={() => {}}
      />,
    ],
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

async function shoot(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
  const container = document.createElement("div");
  container.className = "bg-background text-foreground";
  container.style.width = "380px";
  container.style.height = "720px";
  await using screen = await render(<ZemOverviewView {...demo()} />, { container });
  await expect.element(screen.getByRole("heading", { name: /Decisions needed/ })).toBeVisible();
  await page.screenshot({ path: `__screenshots__/overview-${theme}.png`, element: container });
}

it("shows every section for a thread with a decision, PRs and workers", async () => {
  const onOpenWorker = vi.fn();
  const onOpenUrl = vi.fn();
  await using screen = await render(<ZemOverviewView {...demo({ onOpenWorker, onOpenUrl })} />);
  for (const title of ["Status", "Decisions needed", "Pull requests", "Workers", "Changes"]) {
    await expect.element(screen.getByRole("heading", { name: new RegExp(title) })).toBeVisible();
  }
  await expect.element(screen.getByText("Waiting for your approval")).toBeVisible();
  await expect.element(screen.getByText("CI passing")).toBeVisible();
  await expect.element(screen.getByText("conflicts")).toBeVisible();
  await screen.getByText("Write export tests").click();
  expect(onOpenWorker).toHaveBeenCalledWith("w1");
  await screen.getByText("Board card c-182").click();
  expect(onOpenUrl).toHaveBeenCalledWith("https://board.example.test/?card=c-182");
});

it("hides Board rows when no Board URL is set", async () => {
  await using screen = await render(
    <ZemOverviewView {...demo({ boardUrl: "", cards: [], decisions: [] })} />,
  );
  await expect.element(screen.getByText("Nothing waiting on you.")).toBeVisible();
  expect(document.body.textContent).not.toContain("Board");
});

it("renders light and dark demo screenshots", async () => {
  await shoot("light");
  await shoot("dark");
  document.documentElement.classList.remove("dark");
});
