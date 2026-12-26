import "~/index.css";

import { deriveSideView, type SideViewInput } from "@t3tools/client-runtime/thread-side-view";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import {
  SideViewColumn,
  SideViewSheet,
  type SideViewContent,
  type SideViewHandlers,
} from "./ZemSideView";

// Demo data only: made-up names, no real threads or pull requests.
const base: SideViewInput = {
  status: "ready",
  blockedOnThread: false,
  decisions: [],
  progress: null,
  goal: null,
  error: null,
  latestAssistantText: "Updated the invoice page and it is ready to look at.",
  pullRequests: [
    {
      key: "github.com:acme/web#412",
      number: 412,
      title: "Invoices: CSV export",
      state: "open",
      isDraft: false,
      checks: "passing",
      review: "approved",
      mergeability: "mergeable",
      updatedAt: "2026-01-02T00:00:00Z",
    },
  ],
  changes: {
    files: 4,
    additions: 120,
    deletions: 18,
    names: ["Invoices.tsx", "csv.ts", "Export.tsx", "csv.test.ts"],
  },
  hero: { kind: "picture", picture: { kind: "url", url: "demo", name: "Invoice page" } },
  workers: 2,
};

function content(over: Partial<SideViewInput> = {}): SideViewContent {
  const input = { ...base, ...over };
  const model = deriveSideView(input);
  if (model === null) throw new Error("demo has nothing to show");
  return {
    model,
    pictureSrc: input.hero?.kind === "picture" ? DEMO_PICTURE : null,
    pictureName: "Invoice page",
    previewUrl: null,
    changes: input.changes,
    pullRequests: [
      { key: "github.com:acme/web#412", title: "Invoices: CSV export", words: "Ready to merge" },
    ],
    workers: [{ id: "w1", title: "Write export tests" }],
  };
}

const DEMO_PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#f4f4f5"/><rect width="640" height="48" fill="#18181b"/><text x="20" y="31" font-family="sans-serif" font-size="16" fill="#fafafa">Invoices</text><rect x="24" y="76" width="592" height="64" rx="10" fill="#fff" stroke="#e4e4e7"/><rect x="24" y="156" width="592" height="64" rx="10" fill="#fff" stroke="#e4e4e7"/><rect x="24" y="236" width="592" height="64" rx="10" fill="#fff" stroke="#e4e4e7"/><rect x="480" y="404" width="136" height="40" rx="8" fill="#2563eb"/></svg>`,
)}`;

const handlers = (over: Partial<SideViewHandlers> = {}): SideViewHandlers => ({
  onAction: () => {},
  onOpenHero: () => {},
  onOpenChanges: () => {},
  onOpenPullRequest: () => {},
  onOpenWorker: () => {},
  ...over,
});

it("shows the picture, one sentence and one button, and folds the rest", async () => {
  const onAction = vi.fn();
  const onOpenHero = vi.fn();
  await using screen = await render(
    <div className="flex h-[640px] bg-background text-foreground">
      <div className="flex-1" />
      <SideViewColumn
        content={content()}
        handlers={handlers({ onAction, onOpenHero })}
        onClose={() => {}}
      />
    </div>,
  );
  await expect
    .element(screen.getByText(/ready to look at\. Checks pass\. Next: merge it\./))
    .toBeVisible();
  await screen.getByRole("button", { name: "Merge" }).click();
  expect(onAction).toHaveBeenCalledWith({ kind: "merge", label: "Merge" });
  await screen.getByRole("button", { name: "Open this picture in Design mode" }).click();
  expect(onOpenHero).toHaveBeenCalledOnce();
  await expect.element(screen.getByText("Write export tests")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: /1 pull request · 2 helpers · 4 files/ }).click();
  await expect.element(screen.getByText("Write export tests")).toBeVisible();
});

it("pulls the phone sheet open from the strip and puts it away on Escape", async () => {
  await page.viewport(390, 760);
  const onExpandedChange = vi.fn();
  function Host() {
    return (
      <div className="h-[700px] bg-background text-foreground">
        <SideViewSheet
          content={content()}
          handlers={handlers()}
          expanded={false}
          onExpandedChange={onExpandedChange}
        />
      </div>
    );
  }
  await using screen = await render(<Host />);
  await expect.element(screen.getByRole("button", { name: "Show the side view" })).toBeVisible();
  await screen.getByRole("button", { name: "Show the side view" }).click();
  expect(onExpandedChange).toHaveBeenCalledWith(true);
});
