/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Design mode's canvas: the page captured at phone, tablet and desktop sizes side by side in a
 * world that pans and zooms. The page itself stays the one live frame; opening a frame sets the
 * preview to that size and goes back to it.
 */
import { MinusIcon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";

export interface CanvasSize {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export const CANVAS_SIZES: readonly CanvasSize[] = [
  { id: "phone", label: "Phone", width: 390, height: 844 },
  { id: "tablet", label: "Tablet", width: 820, height: 1180 },
  { id: "desktop", label: "Desktop", width: 1280, height: 800 },
];

export type CanvasShots = Readonly<Record<string, string | null | undefined>>;

const GAP = 96;
const LABEL = 36;
const MIN_SCALE = 0.05;
const MAX_SCALE = 2;

interface View {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** A row on wide screens; a column on the phone, where a row would shrink every frame. */
function layoutFrames(column: boolean) {
  let offset = 0;
  const frames = CANVAS_SIZES.map((size) => {
    const frame = column ? { size, x: 0, y: offset + LABEL } : { size, x: offset, y: LABEL };
    offset += (column ? size.height + LABEL : size.width) + GAP;
    return frame;
  });
  const width = Math.max(...frames.map((frame) => frame.x + frame.size.width));
  const height = Math.max(...frames.map((frame) => frame.y + frame.size.height));
  return { frames, width, height };
}

function fitView(width: number, height: number, phone: boolean): View {
  const world = layoutFrames(phone);
  const padX = phone ? 24 : 96;
  const padTop = phone ? 72 : 88;
  const padBottom = phone ? 96 : 112;
  const scale = clampScale(
    Math.min((width - padX * 2) / world.width, (height - padTop - padBottom) / world.height, 1),
  );
  return {
    scale,
    x: (width - world.width * scale) / 2,
    y: padTop + Math.max(0, (height - padTop - padBottom - world.height * scale) / 2),
  };
}

function zoomView(previous: View, factor: number, clientX: number, clientY: number): View {
  const scale = clampScale(previous.scale * factor);
  const ratio = scale / previous.scale;
  return {
    scale,
    x: clientX - (clientX - previous.x) * ratio,
    y: clientY - (clientY - previous.y) * ratio,
  };
}

export function ZemDesignCanvas(props: {
  shots: CanvasShots;
  capturing: boolean;
  phone: boolean;
  onOpen: (size: CanvasSize) => void;
  onCapture: () => void;
}) {
  const { phone } = props;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<View>(() =>
    fitView(window.innerWidth, window.innerHeight, phone),
  );

  const { frames } = layoutFrames(phone);
  const zoomAt = (factor: number, clientX: number, clientY: number) =>
    setView((previous) => zoomView(previous, factor, clientX, clientY));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- native wheel and pointer listeners, so wheel can be non-passive and pinch can track two pointers
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = false;
    let travel = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-event.deltaY * 0.01);
        setView((previous) => zoomView(previous, factor, event.clientX, event.clientY));
      } else {
        setView((previous) => ({
          ...previous,
          x: previous.x - event.deltaX,
          y: previous.y - event.deltaY,
        }));
      }
    };
    const onDown = (event: PointerEvent) => {
      if ((event.target as Element).closest("[data-zem-canvas-control]")) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        moved = false;
        travel = 0;
      }
    };
    const onMove = (event: PointerEvent) => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      const next = { x: event.clientX, y: event.clientY };
      if (pointers.size === 1) {
        travel += Math.hypot(next.x - last.x, next.y - last.y);
        if (travel > 6) moved = true;
        setView((previous) => ({
          ...previous,
          x: previous.x + next.x - last.x,
          y: previous.y + next.y - last.y,
        }));
      } else if (pointers.size === 2) {
        const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
        if (other) {
          const before = Math.hypot(last.x - other.x, last.y - other.y);
          const after = Math.hypot(next.x - other.x, next.y - other.y);
          const midX = (next.x + other.x) / 2;
          const midY = (next.y + other.y) / 2;
          if (before > 0) setView((previous) => zoomView(previous, after / before, midX, midY));
        }
        moved = true;
      }
      pointers.set(event.pointerId, next);
    };
    const onUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
    };
    // A pan that ends on a frame must not open it.
    const onClick = (event: MouseEvent) => {
      if (moved) {
        event.stopPropagation();
        event.preventDefault();
        moved = false;
      }
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    root.addEventListener("click", onClick, true);
    return () => {
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      root.removeEventListener("click", onClick, true);
    };
  }, []);

  const center = () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
  const control =
    "flex h-7 min-w-7 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium text-muted-foreground transition-colors duration-150 active:scale-[0.97] disabled:opacity-40";

  return (
    <div
      ref={rootRef}
      data-zem="design-canvas"
      className="pointer-events-auto absolute inset-0 touch-none overflow-hidden bg-background select-none"
    >
      <div
        className="absolute top-0 left-0 origin-top-left"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        {frames.map(({ size, x, y }) => {
          const shot = props.shots[size.id];
          return (
            <button
              key={size.id}
              type="button"
              aria-label={`Open the ${size.label.toLowerCase()} size`}
              onClick={() => props.onOpen(size)}
              className="group absolute text-start"
              style={{ left: x, top: y - LABEL, width: size.width, height: size.height + LABEL }}
            >
              <span
                className="absolute top-0 left-0 flex origin-bottom-left items-baseline gap-2 text-sm font-medium whitespace-nowrap text-foreground"
                style={{ transform: `scale(${1 / view.scale})`, top: LABEL - 28 }}
              >
                {size.label}
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {size.width}×{size.height}
                </span>
              </span>
              <span
                className="absolute left-0 block overflow-hidden rounded-lg border border-border bg-muted transition-colors duration-150 group-hover:border-primary"
                style={{ top: LABEL, width: size.width, height: size.height }}
              >
                {shot ? (
                  <img
                    src={shot}
                    alt={`${size.label} capture`}
                    draggable={false}
                    className="size-full object-cover object-top"
                  />
                ) : (
                  <span className="flex size-full items-center justify-center text-2xl text-muted-foreground">
                    {shot === null ? "Could not capture this size" : "Capturing"}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div
        data-zem-canvas-control=""
        className="absolute left-1/2 flex h-9 -translate-x-1/2 items-center gap-0.5 rounded-full border border-border/70 bg-popover/95 p-1 text-popover-foreground shadow-lg backdrop-blur-md"
        style={{ bottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        <button
          type="button"
          aria-label="Zoom out"
          className={control}
          onClick={() => zoomAt(1 / 1.25, center().x, center().y)}
        >
          <MinusIcon className="size-3.5" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Fit all sizes"
          className={cn(control, "w-12 font-mono tabular-nums")}
          onClick={() => setView(fitView(window.innerWidth, window.innerHeight, phone))}
        >
          {Math.round(view.scale * 100)}%
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          className={control}
          onClick={() => zoomAt(1.25, center().x, center().y)}
        >
          <PlusIcon className="size-3.5" aria-hidden />
        </button>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        <button
          type="button"
          className={control}
          disabled={props.capturing}
          onClick={props.onCapture}
        >
          <RefreshCwIcon className="size-3.5" aria-hidden />
          <span className={cn(phone && "sr-only")}>
            {props.capturing ? "Capturing" : "Capture again"}
          </span>
        </button>
      </div>
    </div>
  );
}
