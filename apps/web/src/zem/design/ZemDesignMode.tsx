/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab design mode: the preview fills the window, the page becomes something to point at, and
 * a small bar sends what was picked (element, source, styles and a cropped picture) to the agent.
 * Desktop pages get an inspector injected into the webview; streamed pages are marked by tap/box.
 */
import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  PreviewAnnotationElementTarget,
  PreviewAnnotationPayload,
  PreviewAnnotationRect,
  PreviewAnnotationRegionTarget,
} from "@t3tools/contracts/ipc";
import type { PreviewViewportSetting } from "@t3tools/contracts/preview";
import {
  ArrowUpIcon,
  LayoutGridIcon,
  MousePointer2Icon,
  SquareDashedIcon,
  SquareDashedMousePointerIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

import { browserSurfaceElementId } from "~/browser/browserSurfaceStore";
import { commitBrowserViewportChange } from "~/browser/browserViewportActions";
import { ComposerSpeechControls } from "~/components/chat/ComposerSpeechButton";
import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn, isMacPlatform, randomUUID } from "~/lib/utils";
import { useEnvironmentSpeechInput } from "~/speech/useEnvironmentSpeechInput";
import { useProject } from "~/state/entities";
import { environmentThreadShells } from "~/state/threads";

import {
  OZ_DESIGN_VERSION,
  ozDesignInstallScript,
  type OzDesignDescription,
  type OzDesignEditInfo,
  type OzDesignEvent,
  type OzDesignProperty,
  type OzDesignTokenGroup,
  type OzDesignTool,
} from "./inspector";
import { deliverDesignAnnotation, type SendAnnotation } from "./send";
import {
  CANVAS_SIZES,
  ZemDesignCanvas,
  type CanvasShots,
  type CanvasSize,
} from "./ZemDesignCanvas";
import { zemExitDesign, zemToggleDesign } from "./store";

const ACCENT = "#2f7cf6";
const STREAM_HINT =
  "(Marked on the attached picture of the preview tab. Find the element on that tab with your browser tools before you change it.)";

interface GuestImage {
  isEmpty(): boolean;
  toDataURL(): string;
  getSize(): { width: number; height: number };
}

interface GuestWebview extends HTMLElement {
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
  capturePage(rect?: PreviewAnnotationRect): Promise<GuestImage>;
}

interface Mark extends PreviewAnnotationRect {
  readonly id: string;
  readonly kind: "tap" | "box";
}

interface Selection {
  readonly count: number;
  readonly label: string | null;
  readonly single: boolean;
}

type EditTabId = "padding" | "gap" | "radius" | "size" | "color" | "fill" | "text";

interface EditTab {
  readonly id: EditTabId;
  readonly label: string;
  readonly prop: OzDesignProperty | null;
  readonly group: OzDesignTokenGroup | null;
}

const EDIT_TABS: readonly EditTab[] = [
  { id: "padding", label: "Spacing", prop: "padding", group: "spacing" },
  { id: "gap", label: "Gap", prop: "gap", group: "spacing" },
  { id: "radius", label: "Radius", prop: "border-radius", group: "radius" },
  { id: "size", label: "Size", prop: "font-size", group: "size" },
  { id: "color", label: "Color", prop: "color", group: "color" },
  { id: "fill", label: "Fill", prop: "background-color", group: "color" },
  { id: "text", label: "Text", prop: null, group: null },
];

/** Streamed pages cannot be edited in place, so a step becomes words for the agent. */
const STREAM_STEPS: Partial<Record<EditTabId, readonly string[]>> = {
  padding: ["less", "more"],
  gap: ["less", "more"],
  radius: ["less", "more"],
  size: ["smaller", "larger"],
  color: ["lighter", "darker"],
  fill: ["lighter", "darker"],
};

const NONE: Selection = { count: 0, label: null, single: false };

function tabAvailable(tab: EditTab, surface: Surface, info: OzDesignEditInfo | null) {
  if (surface === "stream") return tab.id in STREAM_STEPS;
  if (!info) return false;
  if (tab.id === "gap") return info.canGap;
  if (tab.id === "text") return info.canEditText;
  if (tab.id === "size" || tab.id === "color") return info.hasText;
  return true;
}

type Surface = "desktop" | "stream";
type View = "live" | "canvas";
type Mode = "starting" | "inspect" | "fallback";

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits (bounded) until the surface shows the new size, then lets it paint. */
async function settleAt(ready: () => boolean, paintMs: number) {
  const deadline = performance.now() + 4000;
  while (!ready() && performance.now() < deadline) await nextFrame();
  await pause(paintMs);
}

function findWebview(runtimeTabId: string): GuestWebview | null {
  return (
    document
      .getElementById(browserSurfaceElementId(runtimeTabId))
      ?.querySelector<GuestWebview>("webview") ?? null
  );
}

/** The z-index to paint above, so a phone sheet hosting the preview stays underneath. */
function hostFor(anchor: Element | null): { container: Element; zIndex: number; nested: boolean } {
  const sheet = anchor?.closest('[data-slot="sheet-viewport"]');
  const sheetZ = sheet ? Number(getComputedStyle(sheet).zIndex) || 0 : 0;
  if (sheet?.parentElement) {
    return { container: sheet.parentElement, zIndex: Math.max(50, sheetZ + 2), nested: true };
  }
  return { container: document.body, zIndex: 50, nested: false };
}

/** The ancestor a `position: fixed` element is laid out in, when it is not the window. */
function fixedContainingBlock(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      style.transform !== "none" ||
      style.filter !== "none" ||
      style.perspective !== "none" ||
      style.containerType !== "normal" ||
      /paint|layout|strict|content/.test(style.contain) ||
      /transform|filter/.test(style.willChange)
    ) {
      return node;
    }
  }
  return null;
}

function unionRect(rects: readonly PreviewAnnotationRect[], pad: number, bounds: DOMRect) {
  const left = Math.max(0, Math.min(...rects.map((r) => r.x)) - pad);
  const top = Math.max(0, Math.min(...rects.map((r) => r.y)) - pad);
  const right = Math.min(bounds.width, Math.max(...rects.map((r) => r.x + r.width)) + pad);
  const bottom = Math.min(bounds.height, Math.max(...rects.map((r) => r.y + r.height)) + pad);
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

/** Crops the streamed frame around the marks and draws them in, so the picture says what was meant. */
function cropStream(canvas: HTMLCanvasElement, marks: readonly Mark[]) {
  const bounds = canvas.getBoundingClientRect();
  if (bounds.width === 0 || canvas.width === 0) return null;
  const crop =
    marks.length > 0
      ? unionRect(marks, 32, bounds)
      : { x: 0, y: 0, width: bounds.width, height: bounds.height };
  const sx = canvas.width / bounds.width;
  const sy = canvas.height / bounds.height;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(crop.width * sx));
  out.height = Math.max(1, Math.round(crop.height * sy));
  const context = out.getContext("2d");
  if (!context) return null;
  context.drawImage(
    canvas,
    crop.x * sx,
    crop.y * sy,
    crop.width * sx,
    crop.height * sy,
    0,
    0,
    out.width,
    out.height,
  );
  context.strokeStyle = ACCENT;
  context.fillStyle = ACCENT;
  context.lineWidth = 2 * sx;
  context.font = `600 ${11 * sx}px ui-sans-serif, system-ui, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  marks.forEach((mark, index) => {
    const x = (mark.x - crop.x) * sx;
    const y = (mark.y - crop.y) * sy;
    context.strokeRect(x, y, mark.width * sx, mark.height * sy);
    if (marks.length < 2) return;
    context.beginPath();
    context.arc(x, y, 9 * sx, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#fff";
    context.fillText(String(index + 1), x, y);
    context.fillStyle = ACCENT;
  });
  return {
    dataUrl: out.toDataURL("image/png"),
    width: out.width,
    height: out.height,
    cropRect: crop,
  };
}

export function ZemDesignMode(props: {
  threadRef: ScopedThreadRef;
  runtimeTabId: string;
  tabId: string | null;
  viewport: PreviewViewportSetting;
  surface: Surface;
  pageUrl: string;
  pageTitle: string | null;
  bodyRef: RefObject<HTMLDivElement | null>;
  getStreamCanvas: () => HTMLCanvasElement | null;
  onSendAnnotation?: SendAnnotation | undefined;
  onFallbackPick?: (() => void) | undefined;
}) {
  const { threadRef, runtimeTabId, surface, bodyRef } = props;
  const phone = useMediaQuery("max-sm");
  const [mode, setMode] = useState<Mode>(surface === "stream" ? "inspect" : "starting");
  const [tool, setTool] = useState<OzDesignTool>("select");
  const [selection, setSelection] = useState<Selection>(NONE);
  const [editInfo, setEditInfo] = useState<OzDesignEditInfo | null>(null);
  const [editTab, setEditTab] = useState<EditTabId | null>(null);
  const [changeCount, setChangeCount] = useState(0);
  const [view, setView] = useState<View>("live");
  const [shots, setShots] = useState<CanvasShots>({});
  const [capturing, setCapturing] = useState(false);
  const captureRun = useRef(0);
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  const [draftMark, setDraftMark] = useState<PreviewAnnotationRect | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [host, setHost] = useState<ReturnType<typeof hostFor> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const webviewRef = useRef<GuestWebview | null>(null);
  const fallbackStarted = useRef(false);

  const streamSelection: Selection = {
    count: marks.length,
    label: null,
    single: marks.length === 1,
  };
  const current = surface === "stream" ? streamSelection : selection;
  const hasTargets = current.count > 0;
  const canSend = hasTargets || changeCount > 0;

  const guest = (code: string) => webviewRef.current?.executeJavaScript(code);
  const guestCall = (method: string, ...args: unknown[]): Promise<unknown> =>
    guest(
      `window.__ozDesign && window.__ozDesign.${method}(${args.map((arg) => JSON.stringify(arg)).join(",")})`,
    )?.catch(() => null) ?? Promise.resolve(null);

  const refreshEditInfo = async () => {
    const info = (await guestCall("editInfo")) as OzDesignEditInfo | null;
    setEditInfo(info);
  };

  const clearSelection = () => {
    if (surface === "stream") setMarks([]);
    else void guestCall("clear");
    setSelection(NONE);
    setEditInfo(null);
  };

  const undoEdit = () => void guestCall("undo");

  const applyEdit = async (prop: OzDesignProperty, value: string) => {
    await guestCall("apply", prop, value);
    await refreshEditInfo();
  };

  const editText = () => {
    webviewRef.current?.focus();
    void guestCall("editText");
  };

  const addStreamStep = (tab: EditTab, step: string) => {
    const line = `${tab.label}: ${step}`;
    setText((previous) => (previous.trim() === "" ? line : `${previous.trimEnd()}\n${line}`));
    inputRef.current?.focus({ preventScroll: true });
  };

  const onEscape = () => {
    if (view === "canvas") setView("live");
    else if (hasTargets) clearSelection();
    else zemExitDesign();
  };

  const captureSurface = async (): Promise<string | null> => {
    if (surface === "stream") {
      const canvas = props.getStreamCanvas();
      return canvas && canvas.width > 0 ? canvas.toDataURL("image/jpeg", 0.86) : null;
    }
    const image = await webviewRef.current?.capturePage();
    return image && !image.isEmpty() ? image.toDataURL() : null;
  };

  const showsSize = (size: CanvasSize) => {
    if (surface === "stream") {
      const canvas = props.getStreamCanvas();
      if (!canvas || canvas.height === 0) return false;
      return Math.abs(canvas.width / canvas.height - size.width / size.height) < 0.02;
    }
    return (
      webviewRef.current?.getAttribute("data-preview-css-width") === String(size.width) &&
      webviewRef.current?.getAttribute("data-preview-css-height") === String(size.height)
    );
  };

  /** Shows each size once on the real tab, captures it, then puts the tab back as it was. */
  const captureSizes = async () => {
    if (!props.tabId || capturing) return;
    const run = ++captureRun.current;
    const target = { threadRef, tabId: props.tabId, runtimeTabId };
    const original = props.viewport;
    setCapturing(true);
    setShots({});
    try {
      for (const size of CANVAS_SIZES) {
        if (run !== captureRun.current) return;
        let shot: string | null = null;
        try {
          await commitBrowserViewportChange(target, {
            _tag: "freeform",
            width: size.width,
            height: size.height,
          });
          await settleAt(() => showsSize(size), surface === "stream" ? 300 : 450);
          shot = await captureSurface();
        } catch {}
        if (run !== captureRun.current) return;
        setShots((previous) => ({ ...previous, [size.id]: shot }));
      }
    } finally {
      await commitBrowserViewportChange(target, original).catch(() => undefined);
      if (run === captureRun.current) setCapturing(false);
    }
  };

  const openCanvas = () => {
    clearSelection();
    setView("canvas");
    if (Object.keys(shots).length === 0) void captureSizes();
  };

  const openSize = (size: CanvasSize) => {
    captureRun.current++;
    setCapturing(false);
    setView("live");
    if (!props.tabId) return;
    void commitBrowserViewportChange(
      { threadRef, tabId: props.tabId, runtimeTabId },
      { _tag: "freeform", width: size.width, height: size.height },
    ).catch(() => undefined);
  };

  const chooseTool = (next: OzDesignTool) => {
    setView("live");
    setTool(next);
    if (surface === "desktop") {
      void guest(`window.__ozDesign && window.__ozDesign.setTool(${JSON.stringify(next)})`)?.catch(
        () => undefined,
      );
    }
  };

  const onGuestEvent = useEffectEvent((event: OzDesignEvent) => {
    if (event.type === "selection") {
      setSelection({ count: event.count, label: event.label, single: event.single });
      if (event.single) void refreshEditInfo();
      else setEditInfo(null);
      if (event.count > 0) inputRef.current?.focus({ preventScroll: true });
    } else if (event.type === "changes") {
      setChangeCount(event.count);
    } else if (event.type === "scroll") {
      setChromeHidden(event.direction === "down");
    } else if (event.key === "escape") {
      onEscape();
    } else if (event.key === "toggle") {
      zemExitDesign();
    } else if (event.key === "canvas") {
      if (view === "canvas") setView("live");
      else openCanvas();
    } else {
      setTool(event.key);
    }
  });

  const startFallback = useEffectEvent(() => {
    setMode("fallback");
    if (fallbackStarted.current) return;
    fallbackStarted.current = true;
    props.onFallbackPick?.();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- injects the inspector into the desktop webview and long-polls its events
  useEffect(() => {
    if (surface !== "desktop") return;
    const webview = findWebview(runtimeTabId);
    webviewRef.current = webview;
    let disposed = false;
    if (!webview) {
      // The surface may still be attaching; the built-in picker is the fallback either way.
      void Promise.resolve().then(() => {
        if (!disposed) startFallback();
      });
      return () => {
        disposed = true;
      };
    }
    let generation = 0;
    let installed = false;
    let retries = 0;
    const run = async () => {
      const mine = ++generation;
      try {
        await webview.executeJavaScript(
          ozDesignInstallScript({ version: OZ_DESIGN_VERSION, tool: "select", accent: ACCENT }),
        );
      } catch {
        // Only the first install decides support; later failures are a page still loading.
        if (!installed && !disposed) startFallback();
        return;
      }
      if (disposed || mine !== generation) return;
      installed = true;
      setMode("inspect");
      setTool("select");
      setSelection(NONE);
      setEditInfo(null);
      setChangeCount(0);
      while (!disposed && mine === generation) {
        let events: OzDesignEvent[] | null;
        try {
          events = (await webview.executeJavaScript(
            "window.__ozDesign ? window.__ozDesign.next() : null",
          )) as OzDesignEvent[] | null;
        } catch {
          events = null;
        }
        if (disposed || mine !== generation) return;
        if (events === null) {
          if (retries++ < 3) void run();
          return;
        }
        retries = 0;
        for (const event of events) onGuestEvent(event);
      }
    };
    const onDomReady = () => {
      retries = 0;
      void run();
    };
    webview.addEventListener("dom-ready", onDomReady);
    void run();
    return () => {
      disposed = true;
      webview.removeEventListener("dom-ready", onDomReady);
      void webview
        .executeJavaScript("window.__ozDesign && window.__ozDesign.stop()")
        .catch(() => undefined);
    };
  }, [runtimeTabId, surface]);

  const readCanvas = useEffectEvent(() => props.getStreamCanvas());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stretches the preview body over the window even inside a transformed sheet
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    setHost(hostFor(body));
    const fit = () => {
      for (const prop of ["left", "top", "width", "height"]) body.style.removeProperty(prop);
      const block = fixedContainingBlock(body);
      if (!block) return;
      const rect = block.getBoundingClientRect();
      body.style.left = `${-rect.left}px`;
      body.style.top = `${-rect.top}px`;
      body.style.width = `${window.innerWidth}px`;
      body.style.height = `${window.innerHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("resize", fit);
      for (const prop of ["left", "top", "width", "height"]) body.style.removeProperty(prop);
    };
  }, [bodyRef]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- captures pointer input over the streamed page before the stream turns it into clicks
  useEffect(() => {
    const body = bodyRef.current;
    if (surface !== "stream" || !body) return;
    let gesture: {
      id: number;
      x: number;
      y: number;
      lastY: number;
      passThrough: boolean;
      moved: boolean;
      additive: boolean;
    } | null = null;
    const local = (clientX: number, clientY: number) => {
      const bounds = readCanvas()?.getBoundingClientRect() ?? body.getBoundingClientRect();
      return { x: clientX - bounds.left, y: clientY - bounds.top };
    };
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const toggleTap = (point: { x: number; y: number }, additive: boolean) => {
      setMarks((previous) => {
        const hit = previous.find(
          (mark) =>
            point.x >= mark.x &&
            point.x <= mark.x + mark.width &&
            point.y >= mark.y &&
            point.y <= mark.y + mark.height,
        );
        if (hit) return previous.filter((mark) => mark !== hit);
        const mark: Mark = {
          id: randomUUID(),
          kind: "tap",
          x: point.x - 28,
          y: point.y - 28,
          width: 56,
          height: 56,
        };
        return additive ? [...previous, mark] : [mark];
      });
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest("[data-zem-design-chrome]")) {
        return;
      }
      const touch = event.pointerType === "touch";
      const passThrough = touch && tool === "select";
      if (!passThrough) stop(event);
      gesture = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        lastY: event.clientY,
        passThrough,
        moved: false,
        additive: touch || event.shiftKey,
      };
    };
    const onMove = (event: PointerEvent) => {
      if (!gesture || gesture.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 8)
        gesture.moved = true;
      if (gesture.passThrough) {
        const delta = event.clientY - gesture.lastY;
        gesture.lastY = event.clientY;
        if (gesture.moved && delta !== 0) {
          setChromeHidden(delta < 0);
          setMarks((previous) =>
            previous.length === 0
              ? previous
              : previous.map((mark) => ({ ...mark, y: mark.y + delta })),
          );
        }
        return;
      }
      stop(event);
      if (!gesture.moved) return;
      const start = local(gesture.x, gesture.y);
      const end = local(event.clientX, event.clientY);
      setDraftMark({
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
      });
    };
    const onUp = (event: PointerEvent) => {
      const done = gesture;
      if (!done || done.id !== event.pointerId) return;
      gesture = null;
      if (done.passThrough) {
        // A pan scrolls the page; a tap marks instead of clicking it.
        if (!done.moved && event.type === "pointerup") {
          stop(event);
          toggleTap(local(event.clientX, event.clientY), true);
        }
        return;
      }
      stop(event);
      setDraftMark(null);
      if (event.type !== "pointerup") return;
      if (done.moved) {
        const start = local(done.x, done.y);
        const end = local(event.clientX, event.clientY);
        const mark: Mark = {
          id: randomUUID(),
          kind: "box",
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
        };
        if (mark.width > 4 && mark.height > 4) {
          setMarks((previous) => (done.additive ? [...previous, mark] : [mark]));
        }
      } else if (tool === "select") {
        toggleTap(local(event.clientX, event.clientY), done.additive);
      }
    };
    const onClick = (event: MouseEvent) => {
      if (!(event.target as Element).closest("[data-zem-design-chrome]")) stop(event);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      setChromeHidden(event.deltaY > 0);
      const delta = -event.deltaY;
      setMarks((previous) =>
        previous.length === 0 ? previous : previous.map((mark) => ({ ...mark, y: mark.y + delta })),
      );
    };
    body.addEventListener("pointerdown", onDown, true);
    body.addEventListener("pointermove", onMove, true);
    body.addEventListener("pointerup", onUp, true);
    body.addEventListener("pointercancel", onUp, true);
    body.addEventListener("click", onClick, true);
    body.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => {
      body.removeEventListener("pointerdown", onDown, true);
      body.removeEventListener("pointermove", onMove, true);
      body.removeEventListener("pointerup", onUp, true);
      body.removeEventListener("pointercancel", onUp, true);
      body.removeEventListener("click", onClick, true);
      body.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [bodyRef, surface, tool]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keys for the tools and Esc while focus is in the app, not the page
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("[role=dialog],[role=menu]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onEscape();
        return;
      }
      const typing =
        target?.isContentEditable || target?.tagName === "TEXTAREA" || target?.tagName === "INPUT";
      if (typing) return;
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === "z" &&
        changeCount > 0
      ) {
        event.preventDefault();
        undoEdit();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "v" || key === "b") {
        event.preventDefault();
        chooseTool(key === "v" ? "select" : "area");
      } else if (key === "c" && props.tabId) {
        event.preventDefault();
        if (view === "canvas") setView("live");
        else openCanvas();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const describeDesktop = async () => {
    const webview = webviewRef.current;
    if (!webview) return null;
    const description = (await webview.executeJavaScript(
      "window.__ozDesign.describe()",
    )) as OzDesignDescription;
    const scale = webview.clientWidth / Math.max(1, description.viewport.width);
    let screenshot: PreviewAnnotationPayload["screenshot"] = null;
    try {
      const image = await webview.capturePage({
        x: Math.round(description.crop.x * scale),
        y: Math.round(description.crop.y * scale),
        width: Math.max(1, Math.round(description.crop.width * scale)),
        height: Math.max(1, Math.round(description.crop.height * scale)),
      });
      if (!image.isEmpty()) {
        const size = image.getSize();
        screenshot = {
          dataUrl: image.toDataURL(),
          width: size.width,
          height: size.height,
          cropRect: description.crop,
        };
      }
    } catch {}
    void webview
      .executeJavaScript("window.__ozDesign && window.__ozDesign.doneDescribing()")
      .catch(() => undefined);
    const elements: PreviewAnnotationElementTarget[] = [];
    const regions: PreviewAnnotationRegionTarget[] = [];
    for (const target of description.targets) {
      if (target.element)
        elements.push({ id: target.id, element: target.element, rect: target.rect });
      else regions.push({ id: target.id, rect: target.rect });
    }
    return {
      pageUrl: description.pageUrl,
      pageTitle: description.pageTitle,
      elements,
      regions,
      styleChanges: description.changes,
      screenshot,
      hint: null,
    };
  };

  const describeStream = () => {
    const canvas = props.getStreamCanvas();
    return {
      pageUrl: props.pageUrl,
      pageTitle: props.pageTitle,
      elements: [],
      regions: marks.map((mark) => ({
        id: mark.id,
        rect: { x: mark.x, y: mark.y, width: mark.width, height: mark.height },
      })),
      styleChanges: [],
      screenshot: canvas ? cropStream(canvas, marks) : null,
      hint: STREAM_HINT,
    };
  };

  const send = async () => {
    if (sending || mode !== "inspect" || (!canSend && text.trim() === "")) return;
    setSending(true);
    try {
      const described = surface === "desktop" ? await describeDesktop() : describeStream();
      if (!described) return;
      const words =
        text.trim() ||
        (described.styleChanges.length > 0 ? "Make these style changes in the source." : "");
      const comment = [words, described.hint].filter(Boolean).join("\n\n");
      const annotation: PreviewAnnotationPayload = {
        id: randomUUID(),
        pageUrl: described.pageUrl,
        pageTitle: described.pageTitle,
        comment,
        elements: described.elements,
        regions: described.regions,
        strokes: [],
        styleChanges: described.styleChanges,
        screenshot: described.screenshot,
        createdAt: new Date().toISOString(),
      };
      const result = await deliverDesignAnnotation(threadRef, annotation, props.onSendAnnotation);
      if (surface === "desktop") void guestCall("commit");
      setText("");
      clearSelection();
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: result === "sent" ? "Sent to the agent" : "Added to your message",
        }),
      );
    } catch {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: "Could not send what you picked",
          description: "Try picking it again.",
        }),
      );
    } finally {
      setSending(false);
    }
  };

  const workspace = useAtomValue(environmentThreadShells.threadWorkspaceAtom(threadRef));
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(threadRef));
  const projectId = workspace?.projectId ?? draftThread?.projectId ?? null;
  const project = useProject(
    projectId ? scopeProjectRef(threadRef.environmentId, projectId) : null,
  );
  const speech = useEnvironmentSpeechInput({
    environmentId: threadRef.environmentId,
    projectId,
    projectName: project?.title,
    ownerKey: JSON.stringify(["zem-design", threadRef, runtimeTabId]),
    offerSetup: false,
    readsLevel: false,
    readDraft: () => {
      const input = inputRef.current;
      const value = input?.value ?? "";
      return {
        text: value,
        selection: {
          start: input?.selectionStart ?? value.length,
          end: input?.selectionEnd ?? value.length,
        },
      };
    },
    commitDraft: (next) => setText(next),
  });

  const showDone = !(phone && chromeHidden);
  const placeholder =
    mode === "fallback"
      ? "Pick an element in the page"
      : hasTargets
        ? "What should change?"
        : phone
          ? "Tap something, then say what to change"
          : "Point at something, then say what to change";
  const targetLabel =
    current.count === 0
      ? changeCount > 0
        ? `${changeCount} ${changeCount === 1 ? "edit" : "edits"}`
        : null
      : current.count === 1
        ? (current.label ?? "1 mark")
        : `${current.count} picked`;
  const tabs = current.single
    ? EDIT_TABS.filter((tab) => tabAvailable(tab, surface, editInfo))
    : [];
  const openTab = tabs.find((tab) => tab.id === editTab) ?? null;

  const chrome = (
    <div
      data-zem-design-chrome=""
      data-zem="design-mode"
      {...(host?.nested ? { "data-base-ui-portal": "" } : {})}
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: host?.zIndex }}
    >
      <button
        type="button"
        data-zem="design-done"
        onClick={() => zemExitDesign()}
        aria-hidden={!showDone}
        tabIndex={showDone ? 0 : -1}
        className={cn(
          "pointer-events-auto absolute z-10 flex h-9 items-center gap-2 rounded-full border border-border/70 bg-popover/95 ps-3.5 pe-3 text-sm font-medium text-popover-foreground shadow-lg backdrop-blur-md transition-[opacity,transform] duration-200 ease-out active:scale-[0.97]",
          !showDone && "pointer-events-none -translate-y-1 opacity-0",
        )}
        style={{
          top: "max(12px, env(safe-area-inset-top))",
          left: "max(12px, env(safe-area-inset-left))",
        }}
      >
        Done
        <kbd className="hidden font-sans text-xs text-muted-foreground sm:inline">Esc</kbd>
      </button>

      {mode === "fallback" ? null : (
        <div
          role="toolbar"
          aria-label="Design tools"
          className="pointer-events-auto absolute left-1/2 z-10 flex h-9 -translate-x-1/2 items-center gap-0.5 rounded-full border border-border/70 bg-popover/95 p-1 shadow-lg backdrop-blur-md"
          style={{ top: "max(12px, env(safe-area-inset-top))" }}
        >
          {(
            [
              { id: "select", label: "Select", key: "V", Icon: MousePointer2Icon },
              { id: "area", label: "Area", key: "B", Icon: SquareDashedIcon },
              ...(props.tabId
                ? ([{ id: "canvas", label: "Canvas", key: "C", Icon: LayoutGridIcon }] as const)
                : []),
            ] as const
          ).map(({ id, label, key, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === "canvas" ? view === "canvas" : view === "live" && tool === id}
              onClick={() => (id === "canvas" ? openCanvas() : chooseTool(id))}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors duration-150 active:scale-[0.97]",
                (id === "canvas" ? view === "canvas" : view === "live" && tool === id) &&
                  "bg-accent text-accent-foreground",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              <span className={cn(phone && "sr-only")}>{label}</span>
              <kbd className="hidden font-sans text-3xs text-muted-foreground/70 sm:inline">
                {key}
              </kbd>
            </button>
          ))}
        </div>
      )}

      {view === "canvas" ? (
        <ZemDesignCanvas
          shots={shots}
          capturing={capturing}
          phone={phone}
          onOpen={openSize}
          onCapture={() => void captureSizes()}
        />
      ) : null}

      {surface === "stream" && view === "live" ? (
        <div className="absolute inset-0">
          {[
            ...marks,
            ...(draftMark ? [{ id: "draft", kind: "box" as const, ...draftMark }] : []),
          ].map((mark, index) => {
            const bounds = props.getStreamCanvas()?.getBoundingClientRect();
            return (
              <div
                key={mark.id}
                className={cn(
                  "absolute rounded-sm border-2 border-info ring-2 ring-white/85",
                  mark.kind === "box" ? "border-dashed bg-info/10" : "rounded-full bg-info/15",
                )}
                style={{
                  left: (bounds?.left ?? 0) + mark.x,
                  top: (bounds?.top ?? 0) + mark.y,
                  width: mark.width,
                  height: mark.height,
                }}
              >
                {marks.length > 1 && mark.id !== "draft" ? (
                  <span className="absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full bg-info text-2xs font-semibold text-info-foreground">
                    {index + 1}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      <form
        data-zem="design-bar"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className={cn(
          "pointer-events-auto absolute inset-x-3 mx-auto flex max-w-xl flex-col rounded-3xl border border-border/70 bg-popover/95 p-1.5 text-popover-foreground shadow-xl backdrop-blur-md",
          view === "canvas" && "hidden",
        )}
        style={{ bottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        {tabs.length > 0 || changeCount > 0 ? (
          <EditRow
            tabs={tabs}
            openTab={openTab}
            onTab={(id) => setEditTab((previous) => (previous === id ? null : id))}
            surface={surface}
            info={editInfo}
            changeCount={changeCount}
            onApply={(prop, value) => void applyEdit(prop, value)}
            onStreamStep={addStreamStep}
            onEditText={editText}
            onUndo={undoEdit}
          />
        ) : null}
        <div className="flex items-end gap-1.5">
          {targetLabel ? (
            <span className="mb-0.5 flex h-8 max-w-40 shrink-0 items-center gap-1 rounded-full bg-primary/12 ps-2.5 pe-1 text-xs font-medium text-primary">
              <span className="truncate">{targetLabel}</span>
              <button
                type="button"
                aria-label="Clear what you picked"
                onClick={clearSelection}
                className="flex size-6 items-center justify-center rounded-full active:scale-[0.97]"
              >
                <XIcon className="size-3.5" aria-hidden />
              </button>
            </span>
          ) : null}
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            disabled={mode === "fallback" || speech.freezesEditor}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder={placeholder}
            aria-label="What should change"
            className="field-sizing-content max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          />
          {speech.available ? (
            <ComposerSpeechControls
              state={speech.state}
              size="compact"
              disabled={mode === "fallback"}
              onStart={() => void speech.start()}
              onStop={() => void speech.stop()}
              onCancel={() => speech.cancel()}
              onSkipPostProcessing={() => speech.skipPostProcessing()}
              onPrewarm={speech.prewarm}
            />
          ) : null}
          <button
            type="submit"
            aria-label="Send"
            disabled={
              sending ||
              mode !== "inspect" ||
              speech.blocksSubmission ||
              (!canSend && text.trim() === "")
            }
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-opacity duration-150 active:scale-[0.97] disabled:opacity-40"
          >
            <ArrowUpIcon className="size-4" aria-hidden />
          </button>
        </div>
      </form>
    </div>
  );

  return host ? createPortal(chrome, host.container) : null;
}

/** The property row above the input: one property open at a time, the page's own tokens first. */
function EditRow(props: {
  tabs: readonly EditTab[];
  openTab: EditTab | null;
  onTab: (id: EditTabId) => void;
  surface: Surface;
  info: OzDesignEditInfo | null;
  changeCount: number;
  onApply: (prop: OzDesignProperty, value: string) => void;
  onStreamStep: (tab: EditTab, step: string) => void;
  onEditText: () => void;
  onUndo: () => void;
}) {
  const { openTab, info } = props;
  const chip =
    "flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors duration-150 active:scale-[0.97]";
  const prop = openTab?.prop ?? null;
  const tokens = openTab?.group && info ? info.tokens[openTab.group] : [];
  const currentValue = prop && info ? info.current[prop] : null;
  return (
    <div data-zem="design-edit" className="flex flex-col gap-1 px-1 pt-0.5 pb-1.5">
      <div className="flex items-center gap-1">
        <div
          role="tablist"
          aria-label="Edit"
          className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto"
        >
          {props.tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={openTab?.id === tab.id}
              onClick={() => (tab.id === "text" ? props.onEditText() : props.onTab(tab.id))}
              className={cn(
                chip,
                "border border-border/70 text-foreground/80",
                openTab?.id === tab.id && "border-transparent bg-accent text-accent-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {props.changeCount > 0 ? (
          <button
            type="button"
            onClick={props.onUndo}
            aria-label="Undo the last edit"
            className={cn(chip, "text-muted-foreground")}
          >
            <Undo2Icon className="size-3.5" aria-hidden />
            Undo
          </button>
        ) : null}
      </div>
      {openTab && props.surface === "stream" ? (
        <div className="flex gap-1">
          {(STREAM_STEPS[openTab.id] ?? []).map((step) => (
            <button
              key={step}
              type="button"
              onClick={() => props.onStreamStep(openTab, step)}
              className={cn(chip, "border border-border/70 capitalize")}
            >
              {step}
            </button>
          ))}
        </div>
      ) : prop ? (
        tokens.length === 0 ? (
          <p className="px-2.5 py-1 text-xs text-muted-foreground">No color tokens on this page</p>
        ) : (
          <div className="flex gap-1 overflow-x-auto pb-0.5">
            {tokens.map((token) => {
              const active = token.computed === currentValue;
              return (
                <button
                  key={token.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => props.onApply(prop, token.value)}
                  className={cn(
                    chip,
                    "border border-border/70 font-mono tabular-nums",
                    active && "border-primary bg-primary/12 text-primary",
                  )}
                >
                  {openTab?.group === "color" ? (
                    <span
                      aria-hidden
                      className="size-3 rounded-full border border-border"
                      style={{ background: token.computed }}
                    />
                  ) : null}
                  {token.label}
                </button>
              );
            })}
          </div>
        )
      ) : null}
    </div>
  );
}

/** Mod+Shift+D toggles design mode for the visible preview tab. */
export function useZemDesignShortcut(tabId: string | null) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the design mode shortcut
  useEffect(() => {
    if (!tabId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.shiftKey && !event.altKey && event.code === "KeyD") {
        event.preventDefault();
        zemToggleDesign(tabId);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [tabId]);
}

export function ZemDesignButton({ tabId, active }: { tabId: string; active: boolean }) {
  const shortcut = isMacPlatform(navigator.platform) ? "⌘⇧D" : "Ctrl+Shift+D";
  return (
    <SharedTooltipTrigger
      render={
        <Button
          variant={active ? "secondary" : "ghost"}
          size="icon-xs"
          type="button"
          data-zem="design-button"
          aria-label="Design mode"
          aria-pressed={active ? "true" : "false"}
          onClick={() => zemToggleDesign(tabId)}
        />
      }
      label={`Design mode (${shortcut})`}
    >
      <SquareDashedMousePointerIcon />
    </SharedTooltipTrigger>
  );
}
