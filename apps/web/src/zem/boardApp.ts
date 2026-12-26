/**
 * Oz Lab Board view: the pure parts. The Board is a separate signed-in site, shown inside the
 * desktop app in its own browser view. A small script injected into that view tells T3 three
 * things over the console: a link was opened, Esc was pressed with nothing open, and the Board's
 * own count changed. Everything it says is checked here before T3 acts on it.
 */
import { parseThreadLinkHref, type ThreadLink } from "@t3tools/shared/threadLinks";

import { DEFAULT_BOARD_URL } from "./overview";

/** The browser session the Board signs in to; one for the app, whatever is connected. */
export const ZEM_BOARD_SESSION = "zem-board";

const MESSAGE_PREFIX = "zem-board-view:";
const HOSTED_THREADS = "https://app.t3.codes/threads/";
const DESKTOP_THREADS = "t3code://threads/";
/** T3 Code served for Hazem, whose thread links the Board also writes. */
const ZEM_APP_ORIGINS = ["https://t3.zem.cool"];
const COUNT_MAX = 9999;

export function zemBoardUrl(saved: string): string {
  const url = saved.trim() || DEFAULT_BOARD_URL;
  const fallback = new URL(DEFAULT_BOARD_URL).href;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

/** True while the view shows the Board itself and not a sign-in page it was sent to. */
export function zemBoardIsHome(boardUrl: string, currentUrl: string): boolean {
  try {
    return new URL(currentUrl).origin === new URL(boardUrl).origin;
  } catch {
    return false;
  }
}

/** The Board's sign-in page, served by its login provider rather than by the Board. */
export function zemBoardIsSignIn(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && hostname.endsWith(".cloudflareaccess.com");
  } catch {
    return false;
  }
}

/**
 * Dresses the sign-in page in the panel's own surface, so it reads as part of the Board: the
 * page takes T3's background and the card a hairline, and the provider's logo and team name go,
 * since the panel already says Board. Colours come from the app as computed values.
 */
export function zemBoardSignInCss(surface: string, line: string): string {
  const color = (value: string) => (/^[\w\s#(),.%/-]+$/.test(value) ? value : "transparent");
  return [
    `html, body { background: ${color(surface)} !important; }`,
    ".base_AccessLogo, .OrgAvatarLink { display: none !important; }",
    `.AuthBox { box-shadow: 0 0 0 1px ${color(line)} !important; }`,
  ].join("\n");
}

/** The sign-in page the Board sends you to is laid out for at least this width. */
const SIGN_IN_MIN_WIDTH = 500;

/**
 * The Board fits any width itself, but its sign-in page is not ours and runs off a narrow panel,
 * so in a narrow panel that page alone is shown smaller.
 */
export function zemBoardZoom(home: boolean, width: number): number {
  if (home || width <= 0 || width >= SIGN_IN_MIN_WIDTH) return 1;
  return Math.max(0.6, Math.round((width / SIGN_IN_MIN_WIDTH) * 100) / 100);
}

export type ZemBoardMessage =
  | { readonly type: "close" }
  | { readonly type: "count"; readonly count: number }
  | { readonly type: "open"; readonly url: string };

/** Reads one console line from the Board view; anything that is not ours, or malformed, is null. */
export function zemParseBoardMessage(line: string): ZemBoardMessage | null {
  if (!line.startsWith(MESSAGE_PREFIX)) return null;
  let value: unknown;
  try {
    value = JSON.parse(line.slice(MESSAGE_PREFIX.length));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { type, count, url } = value as Record<string, unknown>;
  if (type === "close") return { type };
  if (type === "count") {
    return typeof count === "number" && Number.isInteger(count) && count >= 0 && count <= COUNT_MAX
      ? { type, count }
      : null;
  }
  if (type === "open") {
    return typeof url === "string" && url.length <= 2048 ? { type, url } : null;
  }
  return null;
}

export type ZemBoardLinkTarget =
  | { readonly kind: "thread"; readonly link: ThreadLink; readonly href: string }
  | { readonly kind: "external"; readonly url: string };

/** Where a link opened on the Board goes: a T3 thread here, a web page outside, or nowhere. */
export function zemBoardLinkTarget(
  url: string,
  appOrigins: ReadonlyArray<string> = [],
): ZemBoardLinkTarget | null {
  const href = url.startsWith(DESKTOP_THREADS)
    ? `${HOSTED_THREADS}${url.slice(DESKTOP_THREADS.length)}`
    : url;
  const link = parseThreadLinkHref(href, [...ZEM_APP_ORIGINS, ...appOrigins]);
  if (link) return { kind: "thread", link, href };
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? { kind: "external", url } : null;
  } catch {
    return null;
  }
}

/** The Board's own title sits under T3's header, so it would read "Board" twice. */
export const ZEM_BOARD_VIEW_CSS =
  "[data-app-logo], [data-app-logo] + span { display: none !important; }";

/**
 * Runs inside the Board page. It only reports; T3 decides what to do.
 * Links that leave the page are reported after the Board's own click handlers ran, Esc only when
 * the Board has nothing to close, and the count is the Board's own app badge number.
 */
export const ZEM_BOARD_VIEW_SCRIPT = `(() => {
  if (window.__zemBoardView) return;
  window.__zemBoardView = true;
  const send = (message) => console.log(${JSON.stringify(MESSAGE_PREFIX)} + JSON.stringify(message));
  const leaves = (anchor) => {
    try {
      const url = new URL(anchor.href, location.href);
      return anchor.target === "_blank" || url.origin !== location.origin;
    } catch {
      return false;
    }
  };
  window.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!anchor || !leaves(anchor)) return;
    event.preventDefault();
    send({ type: "open", url: anchor.href });
  });
  window.open = (url) => {
    try {
      send({ type: "open", url: new URL(String(url), location.href).href });
    } catch {}
    return null;
  };
  const OWN = "dialog[open],[role=dialog],[role=menu],[role=listbox],[data-github-sheet],[data-lightbox],[data-shot-viewer],[data-stories]";
  const TYPING = "input,textarea,select,[contenteditable]";
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (document.querySelector(OWN)) return;
    if (document.activeElement && document.activeElement.matches(TYPING)) return;
    send({ type: "close" });
  }, true);
  const badge = (name, read) => {
    const original = navigator[name];
    const wrapped = function (...args) {
      send({ type: "count", count: read(args) });
      try {
        return original ? original.apply(navigator, args) : Promise.resolve();
      } catch {
        return Promise.resolve();
      }
    };
    try {
      Object.defineProperty(navigator, name, { configurable: true, writable: true, value: wrapped });
    } catch {}
  };
  badge("setAppBadge", (args) => (Number.isInteger(args[0]) ? args[0] : 0));
  badge("clearAppBadge", () => 0);
})();`;
