import { expect, it } from "vite-plus/test";

import { shortcutModifierStore } from "./shortcutModifierState";

it("tracks physical modifiers and clears a missed release on the next shortcut", () => {
  using _subscription = { [Symbol.dispose]: shortcutModifierStore.subscribe(() => {}) };
  const send = (type: "keydown" | "keyup", init: KeyboardEventInit) => {
    window.dispatchEvent(new KeyboardEvent(type, init));
    return shortcutModifierStore.getSnapshot();
  };
  const leftShift = { key: "Shift", code: "ShiftLeft" };
  const rightShift = { key: "Shift", code: "ShiftRight" };
  const meta = { key: "Meta", code: "MetaLeft" };

  send("keydown", leftShift);
  send("keydown", rightShift);
  expect(send("keyup", rightShift).shiftKey).toBe(true);

  // The window missed the left Shift release before Command was pressed.
  expect(send("keydown", meta)).toMatchObject({ metaKey: true, shiftKey: false });
  expect(send("keydown", { ...rightShift, metaKey: true })).toMatchObject({
    metaKey: true,
    shiftKey: true,
  });
  expect(send("keyup", { ...meta, metaKey: true, shiftKey: true })).toMatchObject({
    metaKey: false,
    shiftKey: true,
  });
  expect(send("keyup", { ...rightShift, shiftKey: true }).shiftKey).toBe(false);
});

it("lets go of Command when the pointer shows its release was never seen", () => {
  using _subscription = { [Symbol.dispose]: shortcutModifierStore.subscribe(() => {}) };
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta", code: "MetaLeft" }));
  expect(shortcutModifierStore.getSnapshot().metaKey).toBe(true);

  // The system swallowed the keyup (a screenshot shortcut); the next pointer move says no Command.
  window.dispatchEvent(new PointerEvent("pointermove", { metaKey: false }));
  expect(shortcutModifierStore.getSnapshot().metaKey).toBe(false);

  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Meta", code: "MetaLeft" }));
  window.dispatchEvent(new PointerEvent("pointermove", { metaKey: true }));
  expect(shortcutModifierStore.getSnapshot().metaKey).toBe(true);
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "Meta", code: "MetaLeft" }));
});
