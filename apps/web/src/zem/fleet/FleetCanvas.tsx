/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { PlusIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { serverEnvironment } from "../../state/server";
import { cn } from "../../lib/utils";
import { useOpenThread } from "../ZemThreadChrome";
import { arrange, newBoard, newNote, storageKey, type FleetBoard } from "./canvas";
import { useFleetGraph, useFleetHosts, useFleetLimitConfigs } from "./fleetBindings";
import { filterGraph, live, type FleetNode, type FleetScope } from "./graph";
import { setFleetCanvasOpen, useFleetCanvasOpen } from "./open";
import { gib, loadLevel, percent, snapshot } from "./resources";
import { formatLeft, weeklyReport } from "./usage";

const SCOPES: readonly { id: FleetScope; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
];
const NEEDS = new Set(["Input", "Approval", "Limited"]);
const COLORS = ["var(--info)", "var(--success)", "var(--warning)", "var(--muted-foreground)"];
const color = (i: number) => COLORS[i % COLORS.length];

const noSubscribe = () => () => {};
const insetHost = () => document.querySelector<HTMLElement>('main[data-slot="sidebar-inset"]');
const noHost = () => null;

function loadBoard(): FleetBoard {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw ? { ...newBoard(), ...(JSON.parse(raw) as Partial<FleetBoard>) } : newBoard();
  } catch {
    return newBoard();
  }
}
function saveBoard(board: FleetBoard) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(board));
  } catch {
    // Storage can be blocked; the board then lives for this visit only.
  }
}

function useNow(intervalMs: number) {
  const subscribe = (onChange: () => void) => {
    const timer = setInterval(onChange, intervalMs);
    return () => clearInterval(timer);
  };
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / intervalMs) * intervalMs);
}

export function FleetCanvas() {
  const open = useFleetCanvasOpen();
  const host = useSyncExternalStore(noSubscribe, insetHost, noHost);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Esc listener on window is an external subscription
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFleetCanvasOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!open) return null;
  const view = <FleetCanvasView />;
  return host ? createPortal(view, host) : view;
}

function HostLoad({ id, name, online }: { id: string; name: string; online: boolean }) {
  const result = useAtomValue(
    serverEnvironment.liveHostResources({ environmentId: id as EnvironmentId, input: {} }),
  );
  const s = online ? snapshot(result) : { status: "Unavailable" as const };
  return (
    <li data-fleet="host" className="min-w-40 shrink-0 rounded-lg border bg-card px-3 py-2 text-xs">
      <div className="flex items-center gap-1.5 font-medium">
        <span
          className={cn("size-1.5 rounded-full", online ? "bg-success" : "bg-muted-foreground")}
        />
        <span className="truncate">{name}</span>
      </div>
      {s.status ? (
        <div className="mt-1 text-muted-foreground">{online ? s.status : "Offline"}</div>
      ) : (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-muted-foreground tabular-nums">
          <dt>CPU</dt>
          <dd data-level={loadLevel(s.cpu)}>{percent(s.cpu)}</dd>
          <dt>RAM</dt>
          <dd data-level={loadLevel(s.ram)}>
            {percent(s.ram)}
            {s.free != null && s.total != null ? ` · ${gib(s.free)} free` : ""}
          </dd>
        </dl>
      )}
    </li>
  );
}

function WeeklyLimits({ hosts }: { hosts: ReturnType<typeof useFleetHosts> }) {
  const configs = useFleetLimitConfigs();
  const now = useNow(60_000);
  const report = weeklyReport(hosts, (id) => configs.get(id), now);
  if (!report.sections.length && !report.missing.length && !report.offline.length) return null;
  return (
    <section data-fleet="weekly" className="rounded-lg border bg-card px-3 py-2 text-xs">
      <h3 className="font-medium">Weekly quota left</h3>
      <div className="mt-1 flex flex-wrap gap-x-6 gap-y-2">
        {report.sections.map((s) => (
          <div key={s.title}>
            <div className="text-muted-foreground">{s.title}</div>
            <ul>
              {s.rows.map((r) => (
                <li key={r.account} className="flex gap-2 tabular-nums">
                  <b
                    className={
                      r.level === "low"
                        ? "text-destructive-foreground"
                        : r.level === "warn"
                          ? "text-warning-foreground"
                          : ""
                    }
                  >
                    {formatLeft(r.left)}%
                  </b>
                  <span className="truncate">{r.account}</span>
                  <span className="text-muted-foreground">{r.resetLabel}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {report.missing.map((n) => (
        <div key={n} className="text-muted-foreground">
          {n} · No weekly quota reported
        </div>
      ))}
      {report.offline.map((n) => (
        <div key={n} className="text-muted-foreground">
          Offline · {n}
        </div>
      ))}
    </section>
  );
}

function FleetCanvasView() {
  const hosts = useFleetHosts();
  const graph = useFleetGraph(hosts);
  const openThread = useOpenThread();
  const [scope, setScope] = useState<FleetScope>("live");
  const [query, setQuery] = useState("");
  const [board, setBoard] = useState(loadBoard);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 24, y: 24, k: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const now = useNow(30_000);
  const filtered = filterGraph(graph, scope, query, now, "", new Set(Object.keys(board.pins)));
  const surface = arrange(filtered, board, graph.nodes, query);
  const needs = [...graph.nodes.values()].filter((n) => NEEDS.has(n.state));
  const chosen = selected ? graph.nodes.get(selected) : undefined;

  const update = (next: FleetBoard) => {
    setBoard(next);
    saveBoard(next);
  };
  const open = (n: FleetNode) => {
    setFleetCanvasOpen(false);
    openThread(scopeThreadRef(n.ref.environmentId as EnvironmentId, n.ref.threadId as ThreadId));
  };
  const addNote = (n: FleetNode) => {
    const note = newNote(n, surface);
    update({ ...board, tiles: { ...board.tiles, [note.id]: note } });
  };
  const zoom = (factor: number) =>
    setView((v) => ({ ...v, k: Math.min(2, Math.max(0.3, v.k * factor)) }));

  return (
    <div
      data-fleet="canvas"
      role="dialog"
      aria-label="Fleet canvas"
      className="absolute inset-0 z-30 flex flex-col bg-background text-foreground"
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <h2 className="me-auto text-sm font-semibold">Fleet canvas</h2>
        <input
          type="search"
          aria-label="Search threads"
          placeholder="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-8 w-32 rounded-md border bg-background px-2 text-xs sm:w-48"
        />
        <div role="radiogroup" aria-label="Time range" className="flex rounded-md border p-0.5">
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={scope === s.id}
              onClick={() => setScope(s.id)}
              className={cn(
                "h-7 rounded px-2 text-xs",
                scope === s.id ? "bg-accent text-foreground" : "text-muted-foreground",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => zoom(0.8)}
            className="size-8 rounded-md border text-sm"
          >
            −
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => zoom(1.25)}
            className="size-8 rounded-md border text-sm"
          >
            +
          </button>
          <button
            type="button"
            aria-label="Close Fleet canvas"
            onClick={() => setFleetCanvasOpen(false)}
            className="grid size-8 place-items-center rounded-md border"
          >
            <XIcon className="size-4" />
          </button>
        </div>
      </header>

      {needs.length ? (
        <section data-fleet="needs" aria-label="Needs input" className="border-b px-3 py-2">
          <h3 className="text-xs font-medium text-warning-foreground">
            Needs input ({needs.length})
          </h3>
          <ul className="mt-1 flex gap-2 overflow-x-auto">
            {needs.map((n) => (
              <li key={n.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => setSelected(n.id)}
                  className="max-w-56 truncate rounded-md border bg-card px-2 py-1 text-xs"
                >
                  {n.title} · {n.attention ?? n.state}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="flex gap-2 overflow-x-auto border-b px-3 py-2">
        <ul data-fleet="shelf" aria-label="Machines" className="flex gap-2">
          {hosts.map((h) => (
            <HostLoad key={h.id} id={h.id} name={h.name} online={h.online} />
          ))}
        </ul>
        <WeeklyLimits hosts={hosts} />
      </div>

      <div
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("[data-fleet-card],[data-fleet-note]")) return;
          drag.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          drag.current = { x: e.clientX, y: e.clientY };
          setView((v) => ({ ...v, x: v.x + e.clientX - d.x, y: v.y + e.clientY - d.y }));
        }}
        onPointerUp={() => (drag.current = null)}
        onWheel={(e) => zoom(e.deltaY < 0 ? 1.1 : 0.9)}
      >
        {!surface.cards.length && !surface.tiles.length ? (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            Nothing running right now
          </p>
        ) : null}
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{
            transform: `translate(${view.x - surface.left * view.k}px, ${view.y - surface.top * view.k}px) scale(${view.k})`,
          }}
        >
          <svg
            className="pointer-events-none absolute overflow-visible"
            width="1"
            height="1"
            aria-hidden
          >
            {surface.paths.map((p) => (
              <path
                key={`${p.d}${p.color}`}
                d={p.d}
                fill="none"
                stroke={color(p.color)}
                strokeWidth={1.5}
                strokeDasharray={p.remote ? "4 4" : undefined}
                opacity={p.active ? 0.9 : 0.4}
              />
            ))}
          </svg>
          {surface.hubs.map((h) => (
            <div
              key={h.id}
              className="absolute rounded-xl border bg-card px-3 py-2 text-xs"
              style={{ left: h.x, top: h.y, width: h.w, height: h.h }}
            >
              <b>{h.name}</b>
              <div className="text-muted-foreground">
                {h.online ? `${h.count} threads` : "Offline"}
              </div>
            </div>
          ))}
          {surface.cards.map((n) => (
            <button
              key={n.id}
              type="button"
              data-fleet-card=""
              data-state={n.state}
              onClick={() => setSelected(n.id)}
              className={cn(
                "absolute overflow-hidden rounded-xl border bg-card p-3 text-left text-xs",
                selected === n.id && "ring-2 ring-ring",
                NEEDS.has(n.state) && "border-warning/60",
              )}
              style={{
                left: n.x,
                top: n.y,
                width: n.w,
                height: n.h,
                borderInlineStartColor: color(n.color),
                borderInlineStartWidth: 3,
              }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    live(n.state) ? "bg-success" : "bg-muted-foreground",
                  )}
                />
                <span className="truncate text-muted-foreground">{n.state}</span>
              </div>
              <div className="mt-1 line-clamp-2 text-sm font-medium">{n.title}</div>
              <div className="mt-1 truncate text-muted-foreground">
                {[n.project, n.branch, n.model].filter(Boolean).join(" · ")}
              </div>
              {n.info ? (
                <div className="mt-1 line-clamp-2 text-muted-foreground">{n.info}</div>
              ) : null}
            </button>
          ))}
          {surface.tiles.map((t) => (
            <textarea
              key={t.id}
              data-fleet-note=""
              aria-label="Note"
              value={t.text ?? ""}
              onChange={(e) =>
                update({
                  ...board,
                  tiles: {
                    ...board.tiles,
                    [t.id]: {
                      id: t.id,
                      type: t.type,
                      ...(t.owner ? { owner: t.owner } : {}),
                      ...(t.last ? { last: t.last } : {}),
                      ...board.tiles[t.id],
                      text: e.target.value,
                    },
                  },
                })
              }
              className="absolute resize-none rounded-lg border bg-card p-2 text-xs"
              style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
            />
          ))}
        </div>

        {chosen ? (
          <aside
            data-fleet="quick-view"
            aria-label={chosen.title}
            className="absolute inset-x-0 bottom-0 z-10 max-h-[60%] overflow-auto rounded-t-2xl border-t bg-popover p-4 text-sm shadow-lg sm:inset-x-auto sm:end-3 sm:bottom-3 sm:w-80 sm:rounded-2xl sm:border"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-muted-foreground">
                  {chosen.state} · {chosen.host}
                </div>
                <h3 className="font-semibold">{chosen.title}</h3>
              </div>
              <button
                type="button"
                aria-label="Close quick view"
                onClick={() => setSelected(null)}
                className="grid size-8 place-items-center rounded-md border"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            {chosen.attention ? (
              <p className="mt-2 text-warning-foreground">{chosen.attention}</p>
            ) : null}
            {chosen.info ? <p className="mt-2 text-muted-foreground">{chosen.info}</p> : null}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => open(chosen)}
                className="h-8 rounded-md bg-primary px-3 text-xs text-primary-foreground"
              >
                Open thread
              </button>
              <button
                type="button"
                onClick={() => addNote(chosen)}
                className="flex h-8 items-center gap-1 rounded-md border px-3 text-xs"
              >
                <PlusIcon className="size-3.5" /> Add note
              </button>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
