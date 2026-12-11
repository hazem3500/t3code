import "~/index.css";
import "./zem.css";

import { ChevronRightIcon, PinIcon } from "lucide-react";
import { useEffect } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../test/render";
import type { ZemSpace } from "./spaceTypes";
import {
  ZEM_ALL,
  ZemSpaceEditorView,
  ZemSpaceFlashView,
  ZemSpaceHeaderView,
  ZemSpaceSwitcherView,
} from "./ZemSpacesV2";

// Demo data only: neutral names, no real threads or projects.
const SPACES: ZemSpace[] = [
  { id: "work", name: "Work", icon: "briefcase", color: "blue", match: "work" },
  { id: "personal", name: "Personal", icon: "leaf", color: "teal", match: "personal" },
  { id: "side", name: "Side projects", icon: "rocket", color: "amber", match: "" },
];

type Tone = "waiting" | "running" | "idle";
interface Row {
  title: string;
  tone: Tone;
  when: string;
  project: string;
}

const PINS: Record<string, Row[]> = {
  work: [
    { title: "Invoices: CSV export", tone: "waiting", when: "2m", project: "A" },
    { title: "Billing retries on 5xx", tone: "running", when: "now", project: "A" },
    { title: "Weekly release notes", tone: "idle", when: "1h", project: "D" },
  ],
  personal: [{ title: "Garden planner: frost dates", tone: "running", when: "now", project: "G" }],
  side: [{ title: "Pixel font editor", tone: "idle", when: "3h", project: "P" }],
};
const LIVE: Record<string, Row[]> = {
  work: [
    { title: "Fix broken anchor links", tone: "running", when: "now", project: "D" },
    { title: "Search ranking tweaks", tone: "waiting", when: "12m", project: "A" },
    { title: "Onboarding copy pass", tone: "idle", when: "40m", project: "D" },
    { title: "Flaky export test", tone: "idle", when: "2h", project: "A" },
  ],
  personal: [
    { title: "Seed tray layout", tone: "idle", when: "1h", project: "G" },
    { title: "Reading list sync", tone: "waiting", when: "3h", project: "R" },
  ],
  side: [{ title: "Synth patch browser", tone: "running", when: "now", project: "S" }],
};
const DONE: Record<string, number> = { work: 6, personal: 2, side: 1 };
const WAITING = { work: 2, personal: 1, side: 0 };

function Glyph(props: { tone: Tone }) {
  if (props.tone === "idle") return <span aria-hidden className="size-1.5 shrink-0" />;
  return (
    <span
      aria-hidden
      className={
        props.tone === "waiting"
          ? "size-1.5 shrink-0 rounded-full bg-warning"
          : "size-1.5 shrink-0 animate-pulse rounded-full bg-primary"
      }
    />
  );
}

function ThreadRow(props: { row: Row; current?: boolean; spaceColor?: string }) {
  return (
    <div
      className={
        props.current
          ? "flex h-8 items-center gap-2 rounded-md bg-background/80 px-2 text-sm shadow-xs/5 dark:bg-foreground/8"
          : "flex h-8 items-center gap-2 rounded-md px-2 text-sm text-foreground/90"
      }
    >
      <span className="flex size-4 shrink-0 items-center justify-center rounded bg-foreground/8 text-3xs font-semibold text-muted-foreground">
        {props.row.project}
      </span>
      <span className="min-w-0 flex-1 truncate">{props.row.title}</span>
      {props.spaceColor ? (
        <span
          aria-hidden
          data-zem="space-dot-tag"
          style={{ "--zem-c": `var(--zem-color-${props.spaceColor})` } as React.CSSProperties}
          className="size-1.5 shrink-0 rounded-full"
        />
      ) : null}
      <Glyph tone={props.row.tone} />
      <span className="w-7 shrink-0 text-right text-2xs text-muted-foreground tabular-nums">
        {props.row.when}
      </span>
    </div>
  );
}

function DoneShelf(props: { count: number }) {
  return (
    <div className="flex h-7 items-center gap-1.5 px-2 text-xs text-muted-foreground">
      <ChevronRightIcon aria-hidden className="size-3.5" />
      Done
      <span className="tabular-nums">{props.count}</span>
    </div>
  );
}

function SpaceBody(props: { space: string }) {
  const pins = PINS[props.space] ?? [];
  const live = LIVE[props.space] ?? [];
  const space = SPACES.find((item) => item.id === props.space)!;
  return (
    <>
      <ZemSpaceHeaderView name={space.name} icon={space.icon} count={pins.length + live.length} />
      <div data-zem="pinned-tray" className="mx-2 rounded-xl p-1">
        <div className="flex items-center gap-1 px-2 pt-0.5 pb-1 text-2xs font-medium text-muted-foreground">
          <PinIcon aria-hidden className="size-3" /> Pinned
        </div>
        {pins.map((row, index) => (
          <ThreadRow key={row.title} row={row} current={index === 0} />
        ))}
      </div>
      <div className="mx-4 my-2 h-px bg-border" />
      <div className="flex flex-col gap-px px-2">
        {live.map((row) => (
          <ThreadRow key={row.title} row={row} />
        ))}
        <DoneShelf count={DONE[props.space] ?? 0} />
      </div>
    </>
  );
}

function AllBody() {
  return (
    <>
      <ZemSpaceHeaderView name="All spaces" icon={null} count={14} />
      <div className="flex flex-col gap-2 px-2">
        {SPACES.map((space) => (
          <div key={space.id}>
            <div className="flex items-center gap-1.5 px-2 py-1 text-2xs font-semibold tracking-wide text-muted-foreground uppercase">
              <span
                aria-hidden
                data-zem="space-dot-tag"
                style={{ "--zem-c": `var(--zem-color-${space.color})` } as React.CSSProperties}
                className="size-1.5 rounded-full"
              />
              {space.name}
            </div>
            {[...(PINS[space.id] ?? []), ...(LIVE[space.id] ?? [])].slice(0, 3).map((row) => (
              <ThreadRow key={row.title} row={row} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

type Mode = "space" | "all" | "flash" | "editor" | "create";

function Mock(props: { space: string; mode: Mode }) {
  const active = props.mode === "all" ? ZEM_ALL : props.space;
  const color = SPACES.find((space) => space.id === props.space)?.color ?? "slate";
  useEffect(() => {
    document.documentElement.dataset.zemSpaceColor = props.mode === "all" ? "slate" : color;
  }, [color, props.mode]);
  return (
    <div
      data-sidebar="sidebar"
      className="relative flex h-full flex-col text-sidebar-foreground"
      style={{ width: 300 }}
    >
      <div className="flex-1 overflow-hidden pt-1">
        {props.mode === "all" ? <AllBody /> : <SpaceBody space={props.space} />}
      </div>
      {props.mode === "flash" ? (
        <ZemSpaceFlashView
          name={SPACES.find((space) => space.id === props.space)!.name}
          icon={SPACES.find((space) => space.id === props.space)!.icon}
          visible
        />
      ) : null}
      {props.mode === "create" ? (
        <div className="absolute inset-x-0 bottom-14 z-20 flex justify-center">
          <ZemSpaceEditorView
            draft={{ name: "Reading", icon: "📚", color: "rose" }}
            isNew
            defaultName="Space 4"
            fallbackName={null}
            onChange={() => {}}
            onSave={() => {}}
            onCancel={() => {}}
            onDelete={null}
            framed
          />
        </div>
      ) : null}
      {props.mode === "editor" ? (
        <div className="absolute inset-x-0 bottom-14 z-20 flex justify-center">
          <ZemSpaceEditorView
            draft={{ name: "Side projects", icon: "rocket", color: "amber" }}
            isNew={false}
            defaultName="Side projects"
            fallbackName="Work"
            onChange={() => {}}
            onSave={() => {}}
            onCancel={() => {}}
            onDelete={() => {}}
            framed
          />
        </div>
      ) : null}
      <div className="border-t border-border/60">
        <ZemSpaceSwitcherView
          spaces={SPACES}
          active={active}
          waiting={WAITING}
          keyLabel={(index) => `⌃${index}`}
          onPick={() => {}}
          onAdd={() => {}}
          onEdit={() => {}}
        />
      </div>
    </div>
  );
}

async function shoot(name: string, theme: "light" | "dark", node: React.ReactElement) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  const container = document.createElement("div");
  container.className = "bg-background text-foreground";
  container.style.width = "300px";
  container.style.height = "600px";
  await using screen = await render(node, { container });
  await expect.element(screen.getByRole("tab", { name: /^All/ })).toBeVisible();
  await page.screenshot({ path: `__screenshots__/mock-${name}-${theme}.png`, element: container });
}

it("renders the Spaces v2 mockup", async () => {
  for (const theme of ["light", "dark"] as const) {
    await shoot("work", theme, <Mock space="work" mode="space" />);
    await shoot("flash", theme, <Mock space="personal" mode="flash" />);
    await shoot("all", theme, <Mock space="work" mode="all" />);
    await shoot("editor", theme, <Mock space="side" mode="editor" />);
    await shoot("create", theme, <Mock space="work" mode="create" />);
  }
  document.documentElement.classList.remove("dark");
  delete document.documentElement.dataset.zemSpaceColor;
});
