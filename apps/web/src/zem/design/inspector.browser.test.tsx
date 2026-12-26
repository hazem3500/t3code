import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import {
  OZ_DESIGN_VERSION,
  ozDesignInstallScript,
  type OzDesignDescription,
  type OzDesignEvent,
} from "./inspector";

interface Inspector {
  next(): Promise<OzDesignEvent[]>;
  describe(): Promise<OzDesignDescription>;
  stop(): void;
}

const onTitleClick = vi.fn();

function PricingCard() {
  return (
    <section style={{ padding: 24, margin: 16 }}>
      <h2 onClick={onTitleClick}>Simple pricing</h2>
      <p>Made-up plan copy for the test.</p>
    </section>
  );
}

it("picks elements without clicking the page and describes them with their source", async () => {
  await using _screen = await render(<PricingCard />, { router: false });
  // The webview runs the serialized script, so the test does too.
  const script = document.createElement("script");
  script.textContent = ozDesignInstallScript({
    version: OZ_DESIGN_VERSION,
    tool: "select",
    accent: "#2f7cf6",
  });
  document.head.append(script);
  script.remove();
  const inspector = (window as unknown as { __ozDesign: Inspector }).__ozDesign;

  await userEvent.click(page.getByText("Simple pricing"));
  expect(onTitleClick).not.toHaveBeenCalled();
  await expect(inspector.next()).resolves.toEqual([
    { type: "selection", count: 1, label: "PricingCard" },
  ]);

  await userEvent.click(page.getByText("Made-up plan copy for the test."), {
    modifiers: ["Shift"],
  });
  expect((await inspector.next()).at(-1)).toMatchObject({ type: "selection", count: 2 });

  const description = await inspector.describe();
  expect(description.targets.map((target) => target.element?.tagName)).toEqual(["h2", "p"]);
  const title = description.targets[0]!.element!;
  expect(title.componentName).toBe("PricingCard");
  expect(title.selector).toContain("h2");
  expect(title.styles).toContain("font-size:");
  expect(title.source?.fileName).toMatch(/inspector\.browser\.test\.tsx$/);
  expect(title.source?.lineNumber).toBe(23);
  expect(description.crop.width).toBeGreaterThan(0);

  inspector.stop();
  await userEvent.click(page.getByText("Simple pricing"));
  expect(onTitleClick).toHaveBeenCalledOnce();
});
