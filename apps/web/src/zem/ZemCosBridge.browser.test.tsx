import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import * as entities from "../state/entities";
import * as environments from "../state/environments";
import { makeThreadFixture } from "../test-fixtures";
import * as omb from "./omb";
import { useZemStore } from "./store";
import { ZemCosPanel } from "./ZemCos";

vi.mock("../state/entities", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("./omb", { spy: true });

// Demo data only.
const ENV = EnvironmentId.make("local");
const THREAD = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("demo-1"),
  title: "Demo",
});
const SIZES = { phone: [390, 844], desktop: [1280, 800] } as const;

async function frame() {
  await vi.waitFor(() => {
    const busy = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .filter((animation) => animation.playState === "running");
    expect(busy).toHaveLength(0);
  });
}

it("shoots the Chief of Staff panel when the bridge doesn't answer", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  const state = useZemStore.getState();
  useZemStore.setState({ flags: { ...state.flags, chiefOfStaff: true }, ombBridgeUrl: "" });
  vi.mocked(environments.useEnvironmentHttpBaseUrl).mockReturnValue("http://demo.local");
  vi.mocked(entities.useThreadShell).mockReturnValue(THREAD);
  vi.mocked(entities.useThreadProjection).mockReturnValue(null);
  vi.mocked(omb.zemOmbFind).mockResolvedValue(null);

  const panel = async (width: number) => {
    const container = document.createElement("div");
    container.className = "flex flex-col bg-background text-foreground";
    container.style.cssText = `width:${Math.min(width, 420)}px;height:420px`;
    const screen = await render(
      <ZemCosPanel threadRef={scopeThreadRef(ENV, THREAD.id)} visible pullRequest={null} />,
      { container },
    );
    return { container, screen };
  };
  const shoot = async (name: string, element: HTMLElement) => {
    await frame();
    await page.screenshot({ path: `__screenshots__/${name}.png`, element });
  };
  const button = (container: HTMLElement, text: string) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent?.includes(text));

  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      vi.mocked(omb.zemOmbFind).mockResolvedValue(null);
      const { container, screen } = await panel(width);
      await using _panel = screen;
      await vi.waitFor(() => expect(container.textContent).toMatch(/reach/i));
      await shoot(`cos-missing-${size}-${theme}`, container);
      // Fixing: the probe is still out.
      let answer: (value: null) => void = () => {};
      vi.mocked(omb.zemOmbFind).mockReturnValueOnce(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await userEvent.click(button(container, "Fix automatically")!);
      await vi.waitFor(() => expect(container.textContent).toContain("Fixing…"));
      await shoot(`cos-fixing-${size}-${theme}`, container);
      answer(null);
      await vi.waitFor(() => expect(container.textContent).toContain("Still no answer"));
      await shoot(`cos-missing-failed-${size}-${theme}`, container);
    }
  }

  // Fixed: the probe finds the bridge and the chat comes back.
  vi.mocked(omb.zemOmbFind).mockResolvedValue({
    base: "http://demo.local/zem/omb",
    health: { service: "zem-omb", paired: true },
  });
  vi.spyOn(omb.zemOmb, "chat").mockResolvedValue({
    bot: { id: "cos", name: "Chief of Staff" },
    threadId: "demo",
    messages: [{ id: "1", role: "bot", text: "Back online. What do you need?" }],
    working: false,
    waiting: false,
    openUrl: "http://demo.local/chat",
  });
  vi.spyOn(omb.zemOmb, "fleet").mockResolvedValue({ bots: [] });
  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      // A fresh saved address per shot, so the earlier find isn't reused; Fix clears it.
      useZemStore.setState({ ombBridgeUrl: `http://saved-${size}-${theme}.local` });
      vi.mocked(omb.zemOmbFind).mockResolvedValueOnce(null);
      const { container, screen } = await panel(width);
      await using _panel = screen;
      await vi.waitFor(() => expect(button(container, "Fix automatically")).toBeTruthy());
      await userEvent.click(button(container, "Fix automatically")!);
      await vi.waitFor(() => expect(container.textContent).toContain("Back online"));
      await shoot(`cos-fixed-${size}-${theme}`, container);
    }
  }
});
