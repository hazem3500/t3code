import type { PickedElementPayload, PickedElementStackFrame } from "@t3tools/contracts/ipc";

export interface OzDesignRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type OzDesignTool = "select" | "area";

export type OzDesignEvent =
  | { type: "selection"; count: number; label: string | null; single: boolean }
  | { type: "changes"; count: number }
  | { type: "key"; key: "escape" | "toggle" | "canvas" | OzDesignTool }
  | { type: "scroll"; direction: "up" | "down" };

export type OzDesignTokenGroup = "spacing" | "radius" | "size" | "color";

export interface OzDesignToken {
  name: string;
  label: string;
  /** What gets written into the page, e.g. `var(--space-4)`. */
  value: string;
  /** The browser's computed form, comparable with an element's computed value. */
  computed: string;
}

export type OzDesignProperty =
  | "padding"
  | "gap"
  | "border-radius"
  | "font-size"
  | "color"
  | "background-color";

export interface OzDesignEditInfo {
  tokens: Record<OzDesignTokenGroup, OzDesignToken[]>;
  current: Record<OzDesignProperty, string>;
  canGap: boolean;
  hasText: boolean;
  canEditText: boolean;
}

export interface OzDesignChange {
  targetId: string;
  selector: string;
  property: string;
  previousValue: string;
  value: string;
}

export interface OzDesignTarget {
  id: string;
  kind: "element" | "region";
  rect: OzDesignRect;
  element: PickedElementPayload | null;
}

export interface OzDesignDescription {
  pageUrl: string;
  pageTitle: string | null;
  viewport: { width: number; height: number };
  targets: OzDesignTarget[];
  changes: OzDesignChange[];
  crop: OzDesignRect;
}

export interface OzDesignOptions {
  version: number;
  tool: OzDesignTool;
  accent: string;
}

export const OZ_DESIGN_VERSION = 3;

/**
 * Runs inside the previewed page. It is serialized with `toString()`, so it must not reach
 * anything outside its own body (no imports, no module constants).
 */
export function installOzDesign(options: OzDesignOptions): boolean {
  type Selected =
    | { kind: "element"; el: Element }
    | { kind: "region"; x: number; y: number; width: number; height: number };
  type Fiber = {
    type: unknown;
    return: Fiber | null;
    _debugSource?: { fileName?: string; lineNumber?: number; columnNumber?: number };
    _debugStack?: { stack?: string } | null;
    _debugOwner?: Fiber | null;
  };
  type SourceMap = { mappings: string; sources?: string[]; sourceRoot?: string };
  const w = window as unknown as Window & { __ozDesign?: Record<string, unknown> };
  const previous = w.__ozDesign as
    | { version: number; start: (o: OzDesignOptions) => void; stop: () => void }
    | undefined;
  if (previous && previous.version === options.version) {
    previous.start(options);
    return true;
  }
  previous?.stop();

  const MARGIN = "rgba(245, 158, 11, 0.24)";
  const PADDING = "rgba(34, 197, 94, 0.22)";
  let accent = options.accent;
  let tool: OzDesignTool = options.tool;
  let running = false;
  let host: HTMLElement | null = null;
  let layer: HTMLElement | null = null;
  let hoverEl: Element | null = null;
  let hoverHidden = false;
  let frame = 0;
  let drag: { x: number; y: number; moved: boolean; additive: boolean } | null = null;
  let dragRect: OzDesignRect | null = null;
  let lastScrollY = window.scrollY;
  let lastDirection: "up" | "down" | null = null;
  const selected: Selected[] = [];
  type Edit = {
    el: Element;
    prop: string;
    inline: string;
    priority: string;
    before: string;
    value: string;
  };
  const edits: Edit[] = [];
  let editing: { el: HTMLElement; node: Text; before: string; attr: string | null } | null = null;
  const ids = new WeakMap<Element, string>();
  let nextId = 0;
  const idOf = (el: Element) => {
    let id = ids.get(el);
    if (!id) ids.set(el, (id = `e${++nextId}`));
    return id;
  };
  let tokenCache: Record<OzDesignTokenGroup, OzDesignToken[]> | null = null;
  const queue: OzDesignEvent[] = [];
  let waiter: ((events: OzDesignEvent[]) => void) | null = null;

  const emit = (event: OzDesignEvent) => {
    queue.push(event);
    const resolve = waiter;
    if (resolve) {
      waiter = null;
      resolve(queue.splice(0));
    }
  };

  const next = () =>
    queue.length > 0
      ? Promise.resolve(queue.splice(0))
      : new Promise<OzDesignEvent[]>((resolve) => {
          waiter?.([]);
          waiter = resolve;
          setTimeout(() => {
            if (waiter !== resolve) return;
            waiter = null;
            resolve([]);
          }, 20_000);
        });

  const fiberOf = (el: Element): Fiber | null => {
    for (const key of Object.keys(el)) {
      if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) {
        return (el as unknown as Record<string, Fiber>)[key] ?? null;
      }
    }
    return null;
  };

  const nameOf = (type: unknown): string | null => {
    if (typeof type === "function") {
      const fn = type as { displayName?: string; name?: string };
      return fn.displayName || fn.name || null;
    }
    if (type && typeof type === "object") {
      const wrapped = type as { displayName?: string; render?: unknown; type?: unknown };
      return wrapped.displayName || nameOf(wrapped.render) || nameOf(wrapped.type);
    }
    return null;
  };

  const componentFibers = (el: Element, limit: number): Array<{ name: string; fiber: Fiber }> => {
    const out: Array<{ name: string; fiber: Fiber }> = [];
    let fiber = fiberOf(el)?.return ?? null;
    while (fiber && out.length < limit) {
      if (typeof fiber.type !== "string") {
        const name = nameOf(fiber.type);
        if (name && !/^(Fragment|Suspense|StrictMode|Profiler)$/.test(name)) {
          out.push({ name, fiber });
        }
      }
      fiber = fiber.return;
    }
    return out;
  };

  const componentNameOf = (el: Element): string | null => {
    let cursor: Element | null = el;
    while (cursor) {
      const found = componentFibers(cursor, 1)[0];
      if (found) return found.name;
      if (fiberOf(cursor)) return null;
      cursor = cursor.parentElement;
    }
    return null;
  };

  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const decodeVlq = (segment: string): number[] => {
    const out: number[] = [];
    let value = 0;
    let shift = 0;
    for (const ch of segment) {
      let digit = B64.indexOf(ch);
      if (digit < 0) return out;
      const more = digit & 32;
      digit &= 31;
      value += digit << shift;
      if (more) shift += 5;
      else {
        out.push(value & 1 ? -(value >>> 1) : value >>> 1);
        value = 0;
        shift = 0;
      }
    }
    return out;
  };

  const maps = new Map<string, Promise<SourceMap | null>>();
  const loadMap = (url: string) => {
    let pending = maps.get(url);
    if (pending) return pending;
    pending = (async () => {
      try {
        if (new URL(url, location.href).origin !== location.origin) return null;
        const text = await (await fetch(url)).text();
        const ref = /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(text)?.[1];
        if (!ref) return null;
        if (ref.startsWith("data:")) {
          const bytes = Uint8Array.from(atob(ref.slice(ref.indexOf(",") + 1)), (c) =>
            c.charCodeAt(0),
          );
          return JSON.parse(new TextDecoder().decode(bytes)) as SourceMap;
        }
        return (await (await fetch(new URL(ref, url))).json()) as SourceMap;
      } catch {
        return null;
      }
    })();
    maps.set(url, pending);
    return pending;
  };

  const cleanFile = (file: string, base: string) => {
    const stripped = file.replace(/^webpack:\/\/[^/]*\//, "").replace(/\?.*$/, "");
    if (stripped.startsWith("/")) return stripped;
    try {
      return new URL(stripped, base).pathname;
    } catch {
      return stripped;
    }
  };

  const mapFrame = async (
    url: string,
    line: number,
    column: number,
  ): Promise<{ fileName: string; lineNumber: number; columnNumber: number } | null> => {
    const map = await loadMap(url);
    if (!map) return null;
    const lines = map.mappings.split(";");
    let source = 0;
    let origLine = 0;
    let origColumn = 0;
    let best: { source: number; line: number; column: number } | null = null;
    for (let index = 0; index < lines.length && index < line; index++) {
      let genColumn = 0;
      for (const segment of lines[index]!.split(",")) {
        if (!segment) continue;
        const values = decodeVlq(segment);
        genColumn += values[0] ?? 0;
        if (values.length < 4) continue;
        source += values[1]!;
        origLine += values[2]!;
        origColumn += values[3]!;
        if (index === line - 1 && (best === null || genColumn <= column - 1)) {
          best = { source, line: origLine + 1, column: origColumn + 1 };
        }
      }
    }
    const file = best ? map.sources?.[best.source] : undefined;
    if (!best || !file) return null;
    const root = map.sourceRoot ? `${map.sourceRoot.replace(/\/$/, "")}/` : "";
    return {
      fileName: cleanFile(root + file, url),
      lineNumber: best.line,
      columnNumber: best.column,
    };
  };

  const userFrame = (stack: string | undefined) => {
    for (const raw of (stack ?? "").split("\n").slice(1)) {
      const match = /at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(raw.trim());
      if (!match) continue;
      const url = match[2]!;
      if (
        /node_modules|\/@vite\/|\/\.vite\/|\/@react-refresh|react-dom|react_jsx|jsx-dev-runtime/.test(
          url,
        )
      ) {
        continue;
      }
      return {
        functionName: match[1] ?? null,
        url,
        line: Number(match[3]),
        column: Number(match[4]),
      };
    }
    return null;
  };

  const frameFromAttributes = (el: Element): PickedElementStackFrame | null => {
    const marked = el.closest("[data-oz-source]")?.getAttribute("data-oz-source");
    if (marked) {
      const match = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(marked);
      if (match?.[1]) {
        return {
          functionName: null,
          fileName: match[1],
          lineNumber: match[2] ? Number(match[2]) : null,
          columnNumber: match[3] ? Number(match[3]) : null,
        };
      }
    }
    const inspected = el.closest("[data-inspector-relative-path]");
    const path = inspected?.getAttribute("data-inspector-relative-path");
    if (inspected && path) {
      const line = inspected.getAttribute("data-inspector-line");
      const column = inspected.getAttribute("data-inspector-column");
      return {
        functionName: null,
        fileName: path,
        lineNumber: line ? Number(line) : null,
        columnNumber: column ? Number(column) : null,
      };
    }
    return null;
  };

  const sourceOf = async (fiber: Fiber | null, functionName: string | null) => {
    if (!fiber) return null;
    const legacy = fiber._debugSource;
    if (legacy?.fileName) {
      return {
        functionName,
        fileName: cleanFile(legacy.fileName, location.href),
        lineNumber: legacy.lineNumber ?? null,
        columnNumber: legacy.columnNumber ?? null,
      };
    }
    const frame = userFrame(fiber._debugStack?.stack);
    if (!frame) return null;
    const mapped = await mapFrame(frame.url, frame.line, frame.column);
    return mapped
      ? { functionName, ...mapped }
      : {
          functionName,
          fileName: cleanFile(frame.url, location.href),
          lineNumber: frame.line,
          columnNumber: frame.column,
        };
  };

  const selectorOf = (el: Element) => {
    const escape = (value: string) => CSS.escape(value);
    if (el.id && document.querySelectorAll(`#${escape(el.id)}`).length === 1) {
      return `#${escape(el.id)}`;
    }
    const parts: string[] = [];
    let cursor: Element | null = el;
    while (cursor && cursor !== document.documentElement && parts.length < 5) {
      let part = cursor.tagName.toLowerCase();
      if (cursor.id) {
        parts.unshift(`${part}#${escape(cursor.id)}`);
        break;
      }
      const classes = Array.from(cursor.classList)
        .filter((name) => /^[a-zA-Z][\w-]{1,30}$/.test(name) && !/\d{3,}/.test(name))
        .slice(0, 2);
      if (classes.length > 0) part += `.${classes.map(escape).join(".")}`;
      const parent: Element | null = cursor.parentElement;
      if (parent) {
        const tag = cursor.tagName;
        const same = Array.from(parent.children).filter((child) => child.tagName === tag);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(cursor) + 1})`;
      }
      parts.unshift(part);
      cursor = parent;
    }
    return parts.join(" > ");
  };

  const STYLE_PROPS = [
    "display",
    "position",
    "width",
    "height",
    "margin",
    "padding",
    "gap",
    "flex-direction",
    "align-items",
    "justify-content",
    "grid-template-columns",
    "font-family",
    "font-size",
    "font-weight",
    "line-height",
    "letter-spacing",
    "text-align",
    "color",
    "background-color",
    "background-image",
    "border",
    "border-radius",
    "box-shadow",
    "opacity",
    "transform",
    "transition",
    "overflow",
    "z-index",
  ];
  const ALWAYS = new Set(["display", "width", "height", "font-size", "color"]);
  const QUIET =
    /^(none|normal|auto|static|visible|0px|0s|0px none.*|rgba\(0, 0, 0, 0\)|all 0s ease 0s|1|start|stretch|row)$/;
  const stylesOf = (el: Element) => {
    const computed = getComputedStyle(el);
    return STYLE_PROPS.flatMap((prop) => {
      const value = computed.getPropertyValue(prop).trim();
      if (!value || (!ALWAYS.has(prop) && QUIET.test(value))) return [];
      return [`${prop}: ${value};`];
    }).join("\n");
  };

  const describeElement = async (el: Element): Promise<PickedElementPayload> => {
    const host = fiberOf(el);
    const components = componentFibers(el, 6);
    const owner = components[0]?.name ?? null;
    const source = frameFromAttributes(el) ?? (await sourceOf(host, owner));
    const stack: PickedElementStackFrame[] = [];
    for (const [index, component] of components.entries()) {
      const frame = index < 3 ? await sourceOf(component.fiber, component.name) : null;
      stack.push(
        frame ?? {
          functionName: component.name,
          fileName: null,
          lineNumber: null,
          columnNumber: null,
        },
      );
    }
    const html = el.outerHTML;
    return {
      pageUrl: location.href,
      pageTitle: document.title || null,
      tagName: el.tagName.toLowerCase(),
      selector: selectorOf(el),
      htmlPreview: html.length > 600 ? `${html.slice(0, 600)}…` : html,
      componentName: owner,
      source,
      stack,
      styles: stylesOf(el),
      pickedAt: new Date().toISOString(),
    };
  };

  const box = (style: Partial<CSSStyleDeclaration>) => {
    const el = document.createElement("div");
    Object.assign(el.style, { position: "fixed", boxSizing: "border-box", pointerEvents: "none" });
    Object.assign(el.style, style);
    layer!.append(el);
    return el;
  };

  const place = (el: HTMLElement, rect: OzDesignRect) => {
    el.style.left = `${rect.x}px`;
    el.style.top = `${rect.y}px`;
    el.style.width = `${Math.max(0, rect.width)}px`;
    el.style.height = `${Math.max(0, rect.height)}px`;
  };

  const viewportRect = (item: Selected): OzDesignRect => {
    if (item.kind === "region") {
      return {
        x: item.x - window.scrollX,
        y: item.y - window.scrollY,
        width: item.width,
        height: item.height,
      };
    }
    const r = item.el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  };

  const render = () => {
    frame = 0;
    if (!layer) return;
    layer.replaceChildren();
    if (hoverEl && !hoverHidden && !drag && hoverEl.isConnected) {
      const r = hoverEl.getBoundingClientRect();
      const s = getComputedStyle(hoverEl);
      const px = (value: string) => Number.parseFloat(value) || 0;
      const m = [px(s.marginTop), px(s.marginRight), px(s.marginBottom), px(s.marginLeft)];
      const p = [px(s.paddingTop), px(s.paddingRight), px(s.paddingBottom), px(s.paddingLeft)];
      const margin = box({
        borderStyle: "solid",
        borderColor: MARGIN,
        borderWidth: m.map((v) => `${Math.max(0, v)}px`).join(" "),
      });
      place(margin, {
        x: r.left - Math.max(0, m[3]!),
        y: r.top - Math.max(0, m[0]!),
        width: r.width + Math.max(0, m[1]!) + Math.max(0, m[3]!),
        height: r.height + Math.max(0, m[0]!) + Math.max(0, m[2]!),
      });
      const padding = box({
        borderStyle: "solid",
        borderColor: PADDING,
        borderWidth: p.map((v) => `${v}px`).join(" "),
      });
      place(padding, { x: r.left, y: r.top, width: r.width, height: r.height });
      const outline = box({ border: `1.5px solid ${accent}`, borderRadius: "2px" });
      place(outline, { x: r.left, y: r.top, width: r.width, height: r.height });
      const name = componentNameOf(hoverEl);
      const tag = hoverEl.tagName.toLowerCase();
      const label = box({
        height: "22px",
        padding: "0 8px",
        borderRadius: "6px",
        background: accent,
        color: "#fff",
        font: "500 11px/22px ui-sans-serif, system-ui, sans-serif",
        whiteSpace: "nowrap",
        width: "auto",
        boxShadow: "0 1px 2px rgba(0,0,0,.18)",
      });
      label.textContent = `${name ? `${name}  ` : ""}${tag}  ${Math.round(r.width)}×${Math.round(r.height)}`;
      const above = r.top - Math.max(0, m[0]!) - 26;
      label.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - 240))}px`;
      label.style.top = `${above >= 4 ? above : Math.min(window.innerHeight - 26, r.bottom + 4)}px`;
    }
    selected.forEach((item, index) => {
      const rect = viewportRect(item);
      const outline = box(
        item.kind === "region"
          ? {
              border: `1.5px dashed ${accent}`,
              background: "rgba(47, 124, 246, 0.08)",
              borderRadius: "4px",
            }
          : { border: `2px solid ${accent}`, borderRadius: "3px" },
      );
      place(outline, rect);
      if (selected.length > 1) {
        const badge = box({
          width: "18px",
          height: "18px",
          borderRadius: "9px",
          background: accent,
          color: "#fff",
          font: "600 11px/18px ui-sans-serif, system-ui, sans-serif",
          textAlign: "center",
        });
        badge.textContent = String(index + 1);
        badge.style.left = `${rect.x - 9}px`;
        badge.style.top = `${rect.y - 9}px`;
      }
    });
    if (dragRect) {
      const outline = box({
        border: `1.5px dashed ${accent}`,
        background: "rgba(47, 124, 246, 0.08)",
        borderRadius: "4px",
      });
      place(outline, dragRect);
    }
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render);
  };

  const selectionLabel = (): string | null => {
    if (selected.length !== 1) return null;
    const only = selected[0]!;
    if (only.kind === "region") return null;
    return componentNameOf(only.el) ?? only.el.tagName.toLowerCase();
  };

  const emitSelection = () =>
    emit({
      type: "selection",
      count: selected.length,
      label: selectionLabel(),
      single: selected.length === 1 && selected[0]!.kind === "element",
    });

  const single = (): Element | null => {
    const only = selected.length === 1 ? selected[0]! : null;
    return only?.kind === "element" && only.el.isConnected ? only.el : null;
  };

  const ROOTISH =
    /^(:root|html|:host|body|\.dark|\.light|\[data-[\w-]+(=[^\]]*)?\]|(:root|html)([.[][^\s]*))$/;
  const tokenNames = () => {
    const names = new Set<string>();
    const scan = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if (
          rule instanceof CSSStyleRule &&
          rule.selectorText.split(",").some((part) => ROOTISH.test(part.trim()))
        ) {
          for (const prop of Array.from(rule.style)) if (prop.startsWith("--")) names.add(prop);
        }
        const nested = (rule as Partial<CSSGroupingRule>).cssRules;
        if (nested) scan(nested);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        scan(sheet.cssRules);
      } catch {
        // Cross-origin sheets cannot be read.
      }
    }
    for (const prop of Array.from(document.documentElement.style)) {
      if (prop.startsWith("--")) names.add(prop);
    }
    return names;
  };

  const PROBE_PROP: Record<OzDesignTokenGroup, string> = {
    spacing: "padding-top",
    radius: "border-top-left-radius",
    size: "font-size",
    color: "color",
  };
  const computeTokens = (): Record<OzDesignTokenGroup, OzDesignToken[]> => {
    const groups: Record<OzDesignTokenGroup, OzDesignToken[]> = {
      spacing: [],
      radius: [],
      size: [],
      color: [],
    };
    if (!layer) return groups;
    const probe = document.createElement("div");
    probe.style.display = "none";
    layer.append(probe);
    const resolve = (group: OzDesignTokenGroup, value: string) => {
      const prop = PROBE_PROP[group];
      probe.style.removeProperty(prop);
      probe.style.setProperty(prop, value);
      return getComputedStyle(probe).getPropertyValue(prop).trim();
    };
    const root = getComputedStyle(document.documentElement);
    const label = (name: string) =>
      name
        .replace(/^--/, "")
        .replace(/^(colors?|spacing|space|radius|rounded|text|font-size|fs)-/, "") || name;
    const add = (group: OzDesignTokenGroup, name: string, value: string, text = label(name)) => {
      const computed = resolve(group, value);
      if (
        !computed ||
        groups[group].some((token) => token.computed === computed && token.name === name)
      ) {
        return;
      }
      groups[group].push({ name, label: text, value, computed });
    };
    for (const name of tokenNames()) {
      if (/^--(tw-|oz-)/.test(name)) continue;
      const raw = root.getPropertyValue(name).trim();
      if (!raw || /url\(|^[\d.]+$/.test(raw)) continue;
      if (CSS.supports("color", raw)) {
        add("color", name, `var(${name})`);
        continue;
      }
      if (!/^(-?[\d.]+(px|rem|em)|calc\(.*\)|clamp\(.*\))$/.test(raw)) continue;
      const lower = name.toLowerCase();
      if (lower === "--spacing") {
        for (const step of [0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16]) {
          add("spacing", `${name}*${step}`, `calc(var(${name}) * ${step})`, String(step));
        }
      } else if (/radius|rounded/.test(lower)) add("radius", name, `var(${name})`);
      else if (
        /(^--(text|fs)-)|font-size/.test(lower) &&
        !/line-height|leading|tracking|weight/.test(lower)
      ) {
        add("size", name, `var(${name})`);
      } else if (
        /space|spacing|gap|gutter|padding|inset/.test(lower) &&
        !/letter|line|word/.test(lower)
      ) {
        add("spacing", name, `var(${name})`);
      }
    }
    const fallback: Record<Exclude<OzDesignTokenGroup, "color">, number[]> = {
      spacing: [0, 4, 8, 12, 16, 20, 24, 32, 40, 48],
      radius: [0, 4, 6, 8, 12, 16, 24, 9999],
      size: [12, 13, 14, 16, 18, 20, 24, 30, 36],
    };
    for (const group of ["spacing", "radius", "size"] as const) {
      if (groups[group].length === 0) {
        for (const px of fallback[group]) {
          add(group, `${px}px`, `${px}px`, px === 9999 ? "full" : String(px));
        }
      }
      groups[group].sort((a, b) => Number.parseFloat(a.computed) - Number.parseFloat(b.computed));
      groups[group] = groups[group].slice(0, 24);
    }
    const shade = /-(50|[1-9]00|950)$/;
    groups.color = [
      ...groups.color.filter((token) => !shade.test(token.name)),
      ...groups.color.filter((token) => shade.test(token.name)),
    ].slice(0, 48);
    probe.remove();
    return groups;
  };

  const editableText = (el: Element) =>
    el instanceof HTMLElement &&
    el.childNodes.length === 1 &&
    el.firstChild instanceof Text &&
    (el.textContent ?? "").trim() !== "";

  const editInfo = (): OzDesignEditInfo | null => {
    const el = single();
    if (!el) return null;
    tokenCache ??= computeTokens();
    const style = getComputedStyle(el);
    const read = (prop: OzDesignProperty) => style.getPropertyValue(prop).trim();
    return {
      tokens: tokenCache,
      current: {
        padding: read("padding"),
        gap: read("gap"),
        "border-radius": read("border-radius"),
        "font-size": read("font-size"),
        color: read("color"),
        "background-color": read("background-color"),
      },
      canGap: /flex|grid/.test(style.display),
      hasText: (el.textContent ?? "").trim() !== "",
      canEditText: editableText(el),
    };
  };

  const changes = (): OzDesignChange[] => {
    const out: OzDesignChange[] = [];
    const seen = new Map<string, OzDesignChange>();
    for (const edit of edits) {
      const key = `${idOf(edit.el)} ${edit.prop}`;
      const existing = seen.get(key);
      if (existing) {
        existing.value = edit.value;
        continue;
      }
      const change: OzDesignChange = {
        targetId: idOf(edit.el),
        selector: selectorOf(edit.el),
        property: edit.prop,
        previousValue: edit.before,
        value: edit.value,
      };
      seen.set(key, change);
      out.push(change);
    }
    return out.filter((change) => change.previousValue !== change.value);
  };

  const emitChanges = () => emit({ type: "changes", count: changes().length });

  const apply = (prop: OzDesignProperty, value: string) => {
    const el = single();
    const style = (el as HTMLElement | null)?.style;
    if (!el || !style) return false;
    edits.push({
      el,
      prop,
      inline: style.getPropertyValue(prop),
      priority: style.getPropertyPriority(prop),
      before: getComputedStyle(el).getPropertyValue(prop).trim(),
      value,
    });
    style.setProperty(prop, value, "important");
    emitChanges();
    schedule();
    return true;
  };

  const restore = (edit: Edit) => {
    if (edit.prop === "text") {
      const node = edit.el.firstChild;
      if (node instanceof Text) node.data = edit.before;
      return;
    }
    const style = (edit.el as HTMLElement).style;
    if (edit.inline) style.setProperty(edit.prop, edit.inline, edit.priority);
    else style.removeProperty(edit.prop);
  };

  const undo = () => {
    finishText(true);
    const edit = edits.pop();
    if (!edit) return false;
    restore(edit);
    emitChanges();
    schedule();
    return true;
  };

  const revertAll = () => {
    finishText(false);
    while (edits.length > 0) restore(edits.pop()!);
  };

  const commit = () => {
    edits.length = 0;
    emitChanges();
  };

  const editText = () => {
    const el = single();
    if (!el || !editableText(el)) return false;
    finishText(true);
    const target = el as HTMLElement;
    editing = {
      el: target,
      node: target.firstChild as Text,
      before: target.textContent ?? "",
      attr: target.getAttribute("contenteditable"),
    };
    target.setAttribute("contenteditable", "plaintext-only");
    target.focus();
    const range = document.createRange();
    range.selectNodeContents(target);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    hoverEl = null;
    schedule();
    return true;
  };

  function finishText(keep: boolean) {
    const current = editing;
    if (!current) return;
    editing = null;
    if (current.attr === null) current.el.removeAttribute("contenteditable");
    else current.el.setAttribute("contenteditable", current.attr);
    const after = current.el.textContent ?? "";
    // Typing can replace the text node; put the original back so the page's framework keeps it.
    current.node.data = keep ? after : current.before;
    if (current.el.firstChild !== current.node || current.el.childNodes.length !== 1) {
      current.el.replaceChildren(current.node);
    }
    getSelection()?.removeAllRanges();
    if (keep && after !== current.before) {
      edits.push({
        el: current.el,
        prop: "text",
        inline: "",
        priority: "",
        before: current.before,
        value: after,
      });
      emitChanges();
    }
    schedule();
  }

  const isOurs = (el: Element | null) => !el || el === host || el === document.documentElement;

  const insideEditing = (event: Event) =>
    editing !== null && event.target instanceof Node && editing.el.contains(event.target);

  const block = (event: Event) => {
    if (!running || insideEditing(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!running) return;
    if (drag) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) drag.moved = true;
      if (drag.moved) {
        dragRect = {
          x: Math.min(drag.x, event.clientX),
          y: Math.min(drag.y, event.clientY),
          width: Math.abs(event.clientX - drag.x),
          height: Math.abs(event.clientY - drag.y),
        };
      }
      schedule();
      return;
    }
    const target = document.elementFromPoint(event.clientX, event.clientY);
    const nextHover = tool === "select" && !isOurs(target) ? target : null;
    if (nextHover !== hoverEl) {
      hoverEl = nextHover;
      schedule();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (insideEditing(event)) return;
    block(event);
    if (!running || event.button !== 0) return;
    finishText(true);
    drag = { x: event.clientX, y: event.clientY, moved: false, additive: event.shiftKey };
  };

  const onPointerUp = (event: PointerEvent) => {
    if (insideEditing(event)) return;
    block(event);
    if (!running || !drag) return;
    const { additive, moved } = drag;
    const rect = dragRect;
    drag = null;
    dragRect = null;
    if (moved && rect && rect.width > 3 && rect.height > 3) {
      if (!additive) selected.length = 0;
      selected.push({
        kind: "region",
        x: rect.x + window.scrollX,
        y: rect.y + window.scrollY,
        width: rect.width,
        height: rect.height,
      });
      emitSelection();
    } else if (tool === "select") {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (!isOurs(target)) {
        const existing = selected.findIndex(
          (item) => item.kind === "element" && item.el === target,
        );
        if (additive) {
          if (existing >= 0) selected.splice(existing, 1);
          else selected.push({ kind: "element", el: target! });
        } else {
          selected.length = 0;
          selected.push({ kind: "element", el: target! });
        }
        emitSelection();
      }
    }
    schedule();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!running) return;
    if (insideEditing(event)) {
      if (event.key === "Escape" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        finishText(event.key === "Enter");
      }
      return;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (mod && !event.shiftKey && event.key.toLowerCase() === "z" && edits.length > 0) {
      block(event);
      undo();
      return;
    }
    if (mod && event.shiftKey && event.key.toLowerCase() === "d") {
      block(event);
      emit({ type: "key", key: "toggle" });
      return;
    }
    if (event.key === "Escape") {
      block(event);
      emit({ type: "key", key: "escape" });
      return;
    }
    if (mod || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "v" || key === "b") {
      block(event);
      tool = key === "v" ? "select" : "area";
      hoverEl = null;
      schedule();
      emit({ type: "key", key: tool });
    } else if (key === "c") {
      block(event);
      emit({ type: "key", key: "canvas" });
    }
  };

  const onScroll = () => {
    if (!running) return;
    const y = window.scrollY;
    const direction = y > lastScrollY ? "down" : y < lastScrollY ? "up" : null;
    lastScrollY = y;
    if (direction && direction !== lastDirection) {
      lastDirection = direction;
      emit({ type: "scroll", direction });
    }
    schedule();
  };

  const onLeave = (event: MouseEvent) => {
    if (event.relatedTarget === null && hoverEl) {
      hoverEl = null;
      schedule();
    }
  };

  const BLOCKED = [
    "click",
    "dblclick",
    "auxclick",
    "mousedown",
    "mouseup",
    "contextmenu",
    "submit",
  ];

  const start = (next: OzDesignOptions) => {
    accent = next.accent;
    tool = next.tool;
    if (running) {
      schedule();
      return;
    }
    running = true;
    tokenCache = null;
    host = document.createElement("oz-design-layer");
    Object.assign(host.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "2147483647",
      display: "block",
    });
    const shadow = host.attachShadow({ mode: "closed" });
    layer = document.createElement("div");
    shadow.append(layer);
    document.documentElement.append(host);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", schedule);
    document.addEventListener("mouseout", onLeave, true);
    for (const type of BLOCKED) window.addEventListener(type, block, true);
    document.documentElement.style.setProperty("cursor", "crosshair", "important");
  };

  const stop = () => {
    if (!running) return;
    revertAll();
    running = false;
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", schedule);
    document.removeEventListener("mouseout", onLeave, true);
    for (const type of BLOCKED) window.removeEventListener(type, block, true);
    document.documentElement.style.removeProperty("cursor");
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    host?.remove();
    host = layer = hoverEl = null;
    selected.length = 0;
    waiter?.([]);
    waiter = null;
  };

  const describe = async (): Promise<OzDesignDescription> => {
    hoverHidden = true;
    render();
    finishText(true);
    const targets: OzDesignTarget[] = [];
    const items: Selected[] = [...selected];
    for (const edit of edits) {
      if (!items.some((item) => item.kind === "element" && item.el === edit.el)) {
        items.push({ kind: "element", el: edit.el });
      }
    }
    for (const [index, item] of items.entries()) {
      const rect = viewportRect(item);
      targets.push({
        id: item.kind === "element" ? idOf(item.el) : `r${index + 1}`,
        kind: item.kind,
        rect,
        element: item.kind === "element" ? await describeElement(item.el) : null,
      });
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let crop: OzDesignRect = { x: 0, y: 0, width: vw, height: vh };
    if (targets.length > 0) {
      const pad = 24;
      const left = Math.max(0, Math.min(...targets.map((t) => t.rect.x)) - pad);
      const top = Math.max(0, Math.min(...targets.map((t) => t.rect.y)) - pad);
      const right = Math.min(vw, Math.max(...targets.map((t) => t.rect.x + t.rect.width)) + pad);
      const bottom = Math.min(vh, Math.max(...targets.map((t) => t.rect.y + t.rect.height)) + pad);
      if (right - left > 8 && bottom - top > 8) {
        crop = { x: left, y: top, width: right - left, height: bottom - top };
      }
    }
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return {
      pageUrl: location.href,
      pageTitle: document.title || null,
      viewport: { width: vw, height: vh },
      targets,
      changes: changes(),
      crop,
    };
  };

  const doneDescribing = () => {
    hoverHidden = false;
    schedule();
  };

  const clear = () => {
    selected.length = 0;
    schedule();
    emitSelection();
  };

  const setTool = (next: OzDesignTool) => {
    tool = next;
    hoverEl = null;
    schedule();
  };

  w.__ozDesign = {
    version: options.version,
    start,
    stop,
    next,
    describe,
    doneDescribing,
    clear,
    setTool,
    editInfo,
    apply,
    undo,
    commit,
    editText,
  };
  start(options);
  return true;
}

/** The script that installs (or restarts) the inspector in the page. */
export function ozDesignInstallScript(options: OzDesignOptions): string {
  return `(${installOzDesign.toString()})(${JSON.stringify(options)})`;
}
