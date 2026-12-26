import { useEffect, type RefObject } from "react";

/** How far the row has to travel, in px, before letting go counts. */
export const ROW_SWIPE_COMMIT_PX = 88;
const MAX_PX = 140;
const DECIDE_PX = 10;
const FLICK_PX_PER_MS = 0.6;

/** Past the commit point the row resists, so the finger feels the line it crossed. */
export function rowSwipeOffset(dx: number): number {
  if (dx >= 0) return 0;
  const travel = -dx;
  const shown =
    travel <= ROW_SWIPE_COMMIT_PX
      ? travel
      : Math.min(MAX_PX, ROW_SWIPE_COMMIT_PX + (travel - ROW_SWIPE_COMMIT_PX) * 0.35);
  return -shown;
}

/**
 * Swipe a row left with a finger: it follows 1:1, resists past the commit point, and lets go on a
 * long drag or a flick. A mouse or pen never swipes. While a swipe is under way the list's drag
 * sensor is not told about the finger, so it cannot start a drag as well.
 */
export function useRowSwipe(
  rowRef: RefObject<HTMLElement | null>,
  hintRef: RefObject<HTMLElement | null>,
  options: { enabled: boolean; onCommit: () => void },
) {
  const { enabled, onCommit } = options;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to touch pointer events on the row element
  useEffect(() => {
    const row = rowRef.current;
    if (!enabled || !row) return;
    let pointerId = -1;
    let startX = 0;
    let startY = 0;
    let axis: "x" | "y" | null = null;
    let offset = 0;
    let lastX = 0;
    let lastT = 0;
    let velocity = 0;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const paint = (px: number, animate: boolean) => {
      row.style.transition =
        animate && !calm ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
      row.style.transform = px === 0 ? "" : `translateX(${px}px)`;
      const hint = hintRef.current;
      if (hint) hint.style.opacity = String(Math.min(1, Math.abs(px) / 56));
    };
    const stopTracking = () => {
      window.removeEventListener("pointermove", onMoveCapture, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
    };
    const swallowClick = (event: Event) => {
      event.stopPropagation();
      event.preventDefault();
    };
    function onMoveCapture(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (axis === null && (Math.abs(dx) > DECIDE_PX || Math.abs(dy) > DECIDE_PX)) {
        axis = dx < 0 && Math.abs(dx) > Math.abs(dy) * 1.5 ? "x" : "y";
        if (axis === "y") stopTracking();
      }
      if (axis !== "x") return;
      // The drag sensor listens after this, so it never sees a swipe.
      event.stopImmediatePropagation();
      const now = event.timeStamp;
      if (now > lastT) velocity = (event.clientX - lastX) / (now - lastT);
      lastX = event.clientX;
      lastT = now;
      offset = rowSwipeOffset(dx);
      paint(offset, false);
    }
    function onEnd(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      stopTracking();
      if (axis !== "x") return;
      const commit =
        event.type === "pointerup" &&
        (-offset >= ROW_SWIPE_COMMIT_PX * 0.9 || (velocity < -FLICK_PX_PER_MS && -offset > 48));
      window.addEventListener("click", swallowClick, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallowClick, true), 400);
      paint(0, true);
      axis = null;
      offset = 0;
      if (commit) onCommit();
    }
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      pointerId = event.pointerId;
      startX = lastX = event.clientX;
      startY = event.clientY;
      lastT = event.timeStamp;
      velocity = 0;
      axis = null;
      offset = 0;
      window.addEventListener("pointermove", onMoveCapture, true);
      window.addEventListener("pointerup", onEnd, true);
      window.addEventListener("pointercancel", onEnd, true);
    };
    row.addEventListener("pointerdown", onDown);
    return () => {
      row.removeEventListener("pointerdown", onDown);
      stopTracking();
      row.style.transform = "";
      row.style.transition = "";
    };
  }, [enabled, hintRef, onCommit, rowRef]);
}
