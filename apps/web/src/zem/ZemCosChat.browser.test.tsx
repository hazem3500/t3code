import appCss from "../index.css?inline";
import "./zem.css";

import * as router from "@tanstack/react-router";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import * as entities from "../state/entities";
import { makeThreadFixture } from "../test-fixtures";
import * as omb from "./omb";
import { useZemStore } from "./store";
import { ZemCosChat } from "./ZemCosChat";

vi.mock("@tanstack/react-router", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("./omb", { spy: true });

// Demo data only.
const ENV = EnvironmentId.make("local");
const THREAD = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("demo-1"),
  title: "Speed up the checkout page",
  branch: "checkout-speed",
});
const BASE = "http://demo.local";

const CONVERSATION: omb.ZemCosConversation = {
  bot: { id: "cos", name: "Chief of Staff", state: "idle" },
  threadId: "main",
  messages: [
    {
      id: "1",
      role: "bot",
      text: "Good morning. Two things need you today: the invoice review and the design sign-off.",
    },
    {
      id: "2",
      role: "user",
      text: "[Context from Oz Lab (T3 Code)]\nThread: Speed up the checkout page\n\n[Question]\nWhat is blocking the design sign-off?",
    },
    {
      id: "3",
      role: "bot",
      text: "Waiting on the final mobile mockups from Sam. I nudged them an hour ago.",
      attachments: [{ id: "a", kind: "file", name: "mockups-v3.pdf", image: null }],
    },
  ],
  working: false,
  waiting: false,
  openUrl: "http://demo.local/open",
};

async function settled() {
  await vi.waitFor(() => {
    const busy = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .filter((animation) => animation.playState === "running");
    expect(busy).toHaveLength(0);
  });
}

function setup(stack: DisposableStack) {
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  const state = useZemStore.getState();
  useZemStore.setState({ flags: { ...state.flags, cosChat: true }, ombBridgeUrl: "" });
  vi.mocked(router.useParams).mockReturnValue({ environmentId: ENV, threadId: THREAD.id } as never);
  vi.mocked(entities.useThreadShell).mockReturnValue(THREAD);
  vi.mocked(entities.useProjects).mockReturnValue([
    { id: THREAD.projectId, title: "Acme shop" },
  ] as never);
  vi.mocked(omb.zemOmbFind).mockResolvedValue({
    base: BASE,
    health: { service: "zem-omb", paired: true },
  });
  vi.spyOn(omb.zemOmb, "cos").mockResolvedValue(CONVERSATION);
}

it("opens the real conversation, sends with thread context and a picture, and closes", async () => {
  using stack = new DisposableStack();
  setup(stack);
  const send = vi
    .spyOn(omb.zemOmb, "cosSend")
    .mockResolvedValue({ threadId: "main", queued: false });
  const upload = vi.spyOn(omb.zemOmb, "upload").mockImplementation(async (_base, file, kind) => ({
    path: "/data/attachments/pic-1.png",
    kind,
    name: file.name,
    size: file.size,
  }));

  await page.viewport(1280, 800);
  const container = document.createElement("div");
  container.className = "h-dvh bg-background text-foreground";
  await using _screen = await render(<ZemCosChat />, { container });

  const trigger = container.ownerDocument.querySelector<HTMLButtonElement>(
    '[data-zem="cos-chat-trigger"]',
  )!;
  const panel = () => document.querySelector<HTMLElement>('[data-zem="cos-chat"]')!;
  expect(panel().dataset.open).toBe("false");
  expect(panel().hasAttribute("inert")).toBe(true);

  await userEvent.click(trigger);
  await vi.waitFor(() => expect(panel().textContent).toContain("Waiting on the final mobile"));
  expect(panel().dataset.open).toBe("true");
  // The context block Oz Lab added is hidden from the reader; the question stays.
  expect(panel().textContent).toContain("What is blocking the design sign-off?");
  expect(panel().textContent).not.toContain("[Context from Oz Lab");
  expect(panel().textContent).toContain("mockups-v3.pdf");
  expect(panel().textContent).toContain("Sharing");
  expect(panel().textContent).toContain("Speed up the checkout page");

  const input = panel().querySelector<HTMLInputElement>('input[type="file"]')!;
  const picture = new File([new Uint8Array([1, 2, 3])], "chart.png", { type: "image/png" });
  await userEvent.upload(input, picture);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  expect(upload.mock.calls[0]![0]).toBe(BASE);
  expect(upload.mock.calls[0]![1].name).toBe("chart.png");
  expect(upload.mock.calls[0]![2]).toBe("image");
  await userEvent.type(panel().querySelector("textarea")!, "Can you check this chart?{Enter}");
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const sent = send.mock.calls[0]![1];
  expect(sent.attachments).toEqual([{ path: "/data/attachments/pic-1.png" }]);
  expect(sent.text).toContain("Thread: Speed up the checkout page");
  expect(sent.text).toContain("Project: Acme shop");
  expect(sent.text).toContain("Branch: checkout-speed");
  expect(sent.text).toContain("[Question]\nCan you check this chart?");

  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(panel().dataset.open).toBe("false"));
});

it("shoots the chat on a phone and a desktop with demo data", async () => {
  using stack = new DisposableStack();
  setup(stack);
  vi.spyOn(omb.zemOmb, "cosSend").mockResolvedValue({ threadId: "main", queued: false });

  for (const [name, width, height] of [
    ["phone", 390, 844],
    ["desktop", 1280, 800],
  ] as const) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      const container = document.createElement("div");
      container.className = "h-dvh bg-background p-6 text-foreground";
      container.innerHTML =
        '<h1 class="text-lg font-semibold">Speed up the checkout page</h1><p class="mt-2 max-w-md text-sm text-muted-foreground">Demo thread behind the chat.</p>';
      await using _screen = await render(<ZemCosChat />, { container });
      const trigger = document.querySelector<HTMLButtonElement>('[data-zem="cos-chat-trigger"]')!;
      await settled();
      await page.screenshot({ path: `__screenshots__/cos-chat-${name}-${theme}-closed.png` });
      await userEvent.click(trigger);
      await vi.waitFor(() =>
        expect(document.querySelector('[data-zem="cos-chat"]')!.textContent).toContain(
          "Waiting on",
        ),
      );
      await settled();
      await page.screenshot({ path: `__screenshots__/cos-chat-${name}-${theme}-open.png` });
    }
  }
});

it("asks the desktop app for the one-time code, then pairs with it", async () => {
  using stack = new DisposableStack();
  setup(stack);
  // The bridge lookup is cached per saved address, so this test uses its own.
  useZemStore.setState({ ombBridgeUrl: "http://pair.local" });
  vi.mocked(omb.zemOmbFind).mockResolvedValue({
    base: BASE,
    health: { service: "zem-omb", paired: false, signedIn: false },
  });
  const pair = vi.spyOn(omb.zemOmb, "devicePair").mockResolvedValue(undefined);

  await page.viewport(1280, 800);
  const container = document.createElement("div");
  container.className = "h-dvh bg-background text-foreground";
  await using _screen = await render(<ZemCosChat />, { container });

  await userEvent.click(
    container.ownerDocument.querySelector<HTMLButtonElement>('[data-zem="cos-chat-trigger"]')!,
  );
  const panel = () => document.querySelector<HTMLElement>('[data-zem="cos-chat"]')!;
  await vi.waitFor(() =>
    expect(panel().textContent).toContain("Enter the code from your Chief of Staff chat"),
  );
  await userEvent.type(panel().querySelector("input")!, "abcd-2345{Enter}");
  await vi.waitFor(() => expect(pair).toHaveBeenCalledWith(BASE, "ABCD-2345"));
});
