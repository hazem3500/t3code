import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import { makeThreadFixture } from "../test-fixtures";
import { useThreadShells } from "./threadShells";
import { useZemStore } from "./store";
import { ZemBoardApp, ZemBoardAppEntry } from "./ZemBoardApp";
import { openUrl, useOpenThread } from "./ZemThreadChrome";

const desktop = vi.hoisted(() => ({ embeds: true }));

vi.mock("./threadShells", { spy: true });
vi.mock("./ZemThreadChrome", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("../components/preview/previewBridge", () => ({
  previewBridge: {
    get getPreviewConfig() {
      return desktop.embeds
        ? async () => ({
            partition: "persist:t3code-preview-demo",
            webPreferences: "",
            preloadUrl: null,
          })
        : undefined;
    },
  },
}));

// Demo data only: an invented Board address, thread and cards.
const BOARD = "https://board.example.com";
const ENV = EnvironmentId.make("11111111-2222-4333-8444-555555555555");
const THREAD = makeThreadFixture({
  environmentId: ENV,
  id: ThreadId.make("mcp:demo-thread"),
  projectId: ProjectId.make("acme-billing"),
  title: "Invoices: CSV export",
});
const DEMO_CARDS = [
  "Ship the CSV export?",
  "Pick a colour for the invoice header",
  "Rename the plan",
];

function App() {
  return (
    <div className="flex h-screen w-screen bg-background text-foreground">
      <aside className="hidden w-64 shrink-0 border-e border-border/60 p-2 sm:block">
        <ZemBoardAppEntry />
      </aside>
      <main data-slot="sidebar-inset" className="relative min-w-0 flex-1" />
      <ZemBoardApp />
    </div>
  );
}

/** The browser view is an Electron element; here it is a plain box the test drives by hand. */
function boardView(url: string) {
  const view = document.querySelector<HTMLElement>('[data-zem="board-app-view"]')!;
  Object.assign(view, {
    getURL: () => url,
    reload: vi.fn(),
    executeJavaScript: vi.fn(async () => undefined),
    // Injected styles land inside the stand-in page; its root plays the page's html and body.
    insertCSS: vi.fn(async (css: string) => {
      const style = document.createElement("style");
      style.dataset.key = String(Math.random());
      style.textContent = css.replace("html, body", "[data-stand-in]");
      view.append(style);
      return style.dataset.key;
    }),
    removeInsertedCSS: vi.fn(async (key: string) => {
      view.querySelector(`style[data-key="${key}"]`)?.remove();
    }),
    // Stands in for Electron zooming the page.
    setZoomFactor: vi.fn((factor: number) => {
      const content = view.firstElementChild as HTMLElement | null;
      if (content) content.style.zoom = String(factor);
    }),
  });
  return view;
}

function say(view: HTMLElement, message: object) {
  view.dispatchEvent(
    Object.assign(new Event("console-message"), {
      message: `zem-board-view:${JSON.stringify(message)}`,
    }),
  );
}

function demoBoard(view: HTMLElement) {
  view.style.display = "block";
  view.innerHTML = `<div style="max-width:680px;margin:0 auto;padding:24px 16px;font:14px system-ui">
    <p style="opacity:.6;margin-bottom:12px">Stand-in for the Board page (demo cards)</p>
    ${DEMO_CARDS.map((card) => `<div style="border:1px solid color-mix(in srgb, currentColor 18%, transparent);border-radius:12px;padding:14px 16px;margin-bottom:10px">${card}</div>`).join("")}
  </div>`;
}

/** A stand-in for the sign-in page the Board sends a signed-out visitor to. */
function demoSignIn(view: HTMLElement) {
  view.style.display = "block";
  view.innerHTML = `<div data-stand-in style="height:100%;overflow:hidden;font:14px system-ui">
    <style>
      [data-stand-in] { background: #222; display: grid; place-content: center; justify-items: center; gap: 16px; }
      .base_AccessLogo { color: #fff; font-weight: 600; font-size: 20px; }
      .AuthBox { background: #fff; color: #111; border-radius: 12px; padding: 24px; width: 380px; box-sizing: border-box; }
      .OrgAvatarLink { display: block; color: #666; margin-bottom: 12px; }
    </style>
    <div class="base_AccessLogo">Sign-in service</div>
    <div class="AuthBox" data-demo-card>
      <a class="OrgAvatarLink">demo-team</a>
      <p style="font-size:18px;margin-bottom:16px">Log in to the demo board</p>
      <p style="margin-bottom:6px">Email</p>
      <div style="border:1px solid #ddd;border-radius:8px;padding:10px;color:#888;margin-bottom:10px">example@email.com</div>
      <div style="background:#2563eb;color:#fff;border-radius:8px;padding:10px;text-align:center">Send login code</div>
    </div>
  </div>`;
}

function setup() {
  const stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  const openThread = vi.fn();
  vi.mocked(useThreadShells).mockReturnValue([THREAD]);
  vi.mocked(useOpenThread).mockReturnValue(openThread);
  vi.mocked(openUrl).mockReset();
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, boardApp: true },
    boardUrl: BOARD,
    boardAppOpen: false,
    boardAppCount: null,
  });
  return { stack, openThread };
}

it("opens the Board from the sidebar row, shows its count and closes with Esc", async () => {
  desktop.embeds = true;
  const { stack } = setup();
  using _ = stack;
  await page.viewport(1280, 800);
  await using screen = await render(<App />);
  const row = screen.getByRole("button", { name: /^Board/ });
  const region = () => document.querySelector<HTMLElement>('[data-zem="board-app"]')!;

  // Loaded behind the scenes, but nothing shows until the row is used.
  await vi.waitFor(() => expect(boardView(`${BOARD}/oz/`)).toBeTruthy());
  expect(region().checkVisibility({ visibilityProperty: true })).toBe(false);

  await row.click();
  await expect.element(screen.getByText("Opening the Board…")).toBeVisible();
  const view = boardView(`${BOARD}/oz/`);
  demoBoard(view);
  await act(() => view.dispatchEvent(new Event("dom-ready")));
  expect(document.querySelector('[data-zem="board-app-cover"]')).toBeNull();

  await act(() => say(view, { type: "count", count: 3 }));
  await expect
    .element(screen.getByRole("button", { name: "Board: 3 waiting on you" }))
    .toBeVisible();
  for (const theme of ["light", "dark"]) {
    document.documentElement.classList.toggle("dark", theme === "dark");
    await page.screenshot({ path: `__screenshots__/board-app-${theme}-1280.png` });
  }

  await userEvent.keyboard("{Escape}");
  expect(useZemStore.getState().boardAppOpen).toBe(false);
  expect(region().checkVisibility({ visibilityProperty: true })).toBe(false);
  // The count outlives the view being closed.
  await expect
    .element(screen.getByRole("button", { name: "Board: 3 waiting on you" }))
    .toBeVisible();

  await row.click();
  await act(() => say(view, { type: "close" }));
  expect(useZemStore.getState().boardAppOpen).toBe(false);
});

it("opens a card's thread in this window and other links outside", async () => {
  desktop.embeds = true;
  const { stack, openThread } = setup();
  using _ = stack;
  await page.viewport(1280, 800);
  await using _screen = await render(<App />);
  await vi.waitFor(() => expect(boardView(`${BOARD}/oz/`)).toBeTruthy());
  const view = boardView(`${BOARD}/oz/`);
  await act(() => useZemStore.setState({ boardAppOpen: true }));
  await act(() => view.dispatchEvent(new Event("dom-ready")));

  await act(() => say(view, { type: "open", url: "https://example.com/pull/1" }));
  expect(openUrl).toHaveBeenCalledWith("https://example.com/pull/1");
  expect(useZemStore.getState().boardAppOpen).toBe(true);

  await act(() => say(view, { type: "open", url: `t3code://threads/${ENV}/mcp%3Ademo-thread` }));
  expect(openThread).toHaveBeenCalledWith({ environmentId: ENV, threadId: THREAD.id });
  expect(useZemStore.getState().boardAppOpen).toBe(false);
});

it("has a state for signing in and for no connection, down to a phone", async () => {
  desktop.embeds = true;
  const { stack } = setup();
  using _ = stack;
  await page.viewport(390, 844);
  await using screen = await render(<App />);
  await vi.waitFor(() => expect(boardView(`${BOARD}/oz/`)).toBeTruthy());
  const login = boardView(
    "https://demo.cloudflareaccess.com/cdn-cgi/access/login/board.example.com",
  );
  demoSignIn(login);
  await act(() => useZemStore.setState({ boardAppOpen: true }));
  await act(() => login.dispatchEvent(new Event("dom-ready")));
  // The sign-in page is not ours and does not fit a phone-width panel, so it is shown smaller.
  const card = login.querySelector<HTMLElement>("[data-demo-card]")!;
  expect(card.getBoundingClientRect().right).toBeLessThanOrEqual(
    login.getBoundingClientRect().right,
  );
  await expect.element(screen.getByText("Log in to the demo board")).toBeVisible();
  // A page that is not the Board cannot set the count.
  await act(() => say(login, { type: "count", count: 9 }));
  expect(useZemStore.getState().boardAppCount).toBeNull();
  // The sign-in page wears the panel's surface, without the provider's logo, in either theme.
  const standIn = login.querySelector<HTMLElement>("[data-stand-in]")!;
  const region = document.querySelector<HTMLElement>('[data-zem="board-app"]')!;
  await vi.waitFor(() =>
    expect(getComputedStyle(standIn).backgroundColor).toBe(
      getComputedStyle(region).backgroundColor,
    ),
  );
  expect(login.querySelector<HTMLElement>(".base_AccessLogo")!.checkVisibility()).toBe(false);
  // Header buttons are full-size tap targets on a phone.
  for (const button of document.querySelectorAll<HTMLElement>(
    '[data-zem="board-app"] header button',
  )) {
    expect(button.getBoundingClientRect().height, button.getAttribute("aria-label") ?? "").toBe(44);
  }
  await page.screenshot({ path: "__screenshots__/board-app-sign-in-390.png" });
  await act(() => document.documentElement.classList.add("dark"));
  await vi.waitFor(() =>
    expect(getComputedStyle(standIn).backgroundColor).toBe(
      getComputedStyle(region).backgroundColor,
    ),
  );
  await page.screenshot({ path: "__screenshots__/board-app-sign-in-dark-390.png" });
  await act(() => document.documentElement.classList.remove("dark"));

  await act(() =>
    login.dispatchEvent(
      Object.assign(new Event("did-fail-load"), { errorCode: -106, isMainFrame: true }),
    ),
  );
  await expect.element(screen.getByText("Can't reach the Board")).toBeVisible();
  await page.screenshot({ path: "__screenshots__/board-app-offline-390.png" });
  const header = document.querySelector<HTMLElement>('[data-zem="board-app"] header')!;
  expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
  const retry = screen.getByRole("button", { name: "Try again" });
  // A full-size tap target on a phone.
  expect(retry.element().getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  await retry.click();
  await expect.element(screen.getByText("Opening the Board…")).toBeVisible();
});

it("opens the Board itself where it cannot be shown inside", async () => {
  desktop.embeds = false;
  const { stack } = setup();
  using _ = stack;
  await page.viewport(1280, 800);
  await using screen = await render(<App />);
  await screen.getByRole("button", { name: "Open the Board in your browser" }).click();
  expect(openUrl).toHaveBeenCalledWith(`${BOARD}/`);
  expect(useZemStore.getState().boardAppOpen).toBe(false);
  expect(document.querySelector('[data-zem="board-app"]')).toBeNull();
});
