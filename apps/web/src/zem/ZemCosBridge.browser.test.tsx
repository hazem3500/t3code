import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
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

  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      const container = document.createElement("div");
      container.className = "flex flex-col bg-background text-foreground";
      container.style.cssText = `width:${Math.min(width, 420)}px;height:320px`;
      await using _panel = await render(
        <ZemCosPanel threadRef={scopeThreadRef(ENV, THREAD.id)} visible pullRequest={null} />,
        { container },
      );
      await vi.waitFor(() => expect(container.textContent).toMatch(/reach/i));
      await frame();
      await page.screenshot({
        path: `__screenshots__/cos-missing-${size}-${theme}.png`,
        element: container,
      });
      const fix = [...container.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("Fix automatically"),
      );
      if (fix) {
        await userEvent.click(fix);
        await vi.waitFor(() => expect(container.textContent).toContain("Still no answer"));
        await frame();
        await page.screenshot({
          path: `__screenshots__/cos-missing-failed-${size}-${theme}.png`,
          element: container,
        });
      }
    }
  }
});
