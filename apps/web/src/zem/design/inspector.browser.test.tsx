import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import {
  OZ_DESIGN_VERSION,
  ozDesignInstallScript,
  type OzDesignDescription,
  type OzDesignEditInfo,
  type OzDesignEvent,
  type OzDesignProperty,
} from "./inspector";

interface Inspector {
  next(): Promise<OzDesignEvent[]>;
  describe(): Promise<OzDesignDescription>;
  clear(): void;
  editInfo(): OzDesignEditInfo | null;
  apply(prop: OzDesignProperty, value: string): boolean;
  undo(): boolean;
  stop(): void;
}

function install(): Inspector {
  // The webview runs the serialized script, so the test does too.
  const script = document.createElement("script");
  script.textContent = ozDesignInstallScript({
    version: OZ_DESIGN_VERSION,
    tool: "select",
    accent: "#2f7cf6",
  });
  document.head.append(script);
  script.remove();
  return (window as unknown as { __ozDesign: Inspector }).__ozDesign;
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
  const inspector = install();

  await userEvent.click(page.getByText("Simple pricing"));
  expect(onTitleClick).not.toHaveBeenCalled();
  await expect(inspector.next()).resolves.toEqual([
    { type: "selection", count: 1, label: "PricingCard", single: true },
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
  expect(title.source?.lineNumber).toBe(42);
  expect(description.crop.width).toBeGreaterThan(0);

  inspector.stop();
  await userEvent.click(page.getByText("Simple pricing"));
  expect(onTitleClick).toHaveBeenCalledOnce();
});

it("edits a picked element with the page's own tokens and undoes it", async () => {
  const tokens = document.createElement("style");
  tokens.textContent = ":root { --space-4: 16px; --radius-card: 12px; --brand: #0a7; }";
  document.head.append(tokens);
  await using _screen = await render(<PricingCard />, { router: false });
  const inspector = install();
  const title = page.getByText("Simple pricing").element() as HTMLElement;

  await userEvent.click(title);
  await inspector.next();
  const info = inspector.editInfo()!;
  expect(info.tokens.spacing.map((token) => token.name)).toContain("--space-4");
  expect(info.tokens.radius.map((token) => token.label)).toContain("card");
  expect(info.tokens.color.map((token) => token.name)).toContain("--brand");
  expect(info.canEditText).toBe(true);

  inspector.apply("padding", "var(--space-4)");
  inspector.apply("color", "var(--brand)");
  expect(getComputedStyle(title).paddingTop).toBe("16px");
  inspector.clear();
  const description = await inspector.describe();
  expect(description.targets.map((target) => target.element?.tagName)).toEqual(["h2"]);
  expect(description.changes).toEqual([
    expect.objectContaining({
      targetId: description.targets[0]!.id,
      property: "padding",
      previousValue: "0px",
      value: "var(--space-4)",
    }),
    expect.objectContaining({ property: "color", value: "var(--brand)" }),
  ]);

  inspector.undo();
  expect(title.style.color).toBe("");
  inspector.stop();
  expect(getComputedStyle(title).paddingTop).toBe("0px");
  tokens.remove();
});
