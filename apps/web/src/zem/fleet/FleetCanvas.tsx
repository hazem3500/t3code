/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import {
  FolderTreeIcon,
  MaximizeIcon,
  MinusIcon,
  PlusIcon,
  StickyNoteIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";

import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { Toggle, ToggleGroup } from "../../components/ui/toggle-group";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { cn, randomUUID } from "../../lib/utils";
import { useProjects, useThreadShells } from "../../state/entities";
import { useOpenThread } from "../ZemThreadChrome";
import {
  arrange,
  geometry,
  newBoard,
  newNote,
  storageKey,
  type Box,
  type FleetBoard,
  type FleetTile,
} from "./canvas";
import { DeviceTile, TerminalTile } from "./FleetDevices";
import { ActivityPanel, GitPanel, NotePanel, PreviewPanel } from "./FleetPanels";
import { QuickView, type PinKind } from "./FleetQuickView";
import { MachinesPanel, UsagePanel } from "./FleetSidePanels";
import {
  useFleetGraph,
  useFleetHosts,
  useFleetLimitConfig,
  useFleetOs,
  useFleetProjections,
} from "./fleetBindings";
import { filterGraph, key, live, type FleetNode, type FleetScope } from "./graph";
import { setFleetCanvasOpen, useFleetCanvasOpen } from "./open";

const SCOPES: readonly { id: FleetScope; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "24h", label: "24 hours" },
  { id: "7d", label: "7 days" },
];
const NEEDS = new Set(["Input", "Approval", "Limited"]);
const COLORS = ["var(--info)", "var(--success)", "var(--warning)", "var(--muted-foreground)"];
const color = (i: number) => COLORS[i % COLORS.length];
const MIN_ZOOM = 0.05;
const MAX_ZOOM = 2.4;
const TILE_SIZE: Record<Exclude<PinKind, "note">, readonly [number, number]> = {
  git: [390, 320],
  activity: [390, 320],
  terminal: [500, 360],
  preview: [600, 440],
  device: [330, 600],
};
const TILE_TITLE: Record<string, string> = {
  note: "Note",
  git: "Git",
  activity: "Activity",
  preview: "Preview",
  terminal: "Terminal",
  device: "Device",
};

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
  if (!open) return null;
  const view = <FleetCanvasView />;
  return host ? createPortal(view, host) : view;
}

type Drag =
  | { kind: "pan"; x: number; y: number }
  | { kind: "card"; id: string; sx: number; sy: number; box: Box; moved: boolean }
  | { kind: "frame"; id: string; sx: number; sy: number; origin: { x: number; y: number } }
  | { kind: "tile"; id: string; sx: number; sy: number; ox: number; oy: number }
  | { kind: "size"; id: string; sx: number; sy: number; w: number; h: number };

const clampZoom = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

function FleetCanvasView() {
  const { hosts, environmentIds } = useFleetHosts();
  const shells = useThreadShells();
  const projects = useProjects();
  const limitConfig = useFleetLimitConfig();
  const osFor = useFleetOs();
  const openThread = useOpenThread();
  const phone = useMediaQuery("max-md");

  const [scope, setScope] = useState<FleetScope>("live");
  const [query, setQuery] = useState("");
  const [machine, setMachine] = useState("");
  const [board, setBoard] = useState(loadBoard);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<"machines" | "usage" | null>(null);
  const [view, setView] = useState({ x: 24, y: 24, k: 1 });

  const boardRef = useRef(board);
  const dialogRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const fitted = useRef(false);
  const now = useNow(30_000);

  const refs = useMemo(() => {
    const recent = shells
      .filter((t) => !t.archivedAt)
      .toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
      .slice(0, 40)
      .map((t) => ({ environmentId: t.environmentId, threadId: t.id }));
    if (selected) {
      const [env, threadId] = JSON.parse(selected) as [string, string];
      const environmentId = environmentIds.get(env);
      if (environmentId && !recent.some((r) => r.environmentId === env && r.threadId === threadId))
        recent.push({ environmentId, threadId });
    }
    return recent;
  }, [shells, selected, environmentIds]);
  const projections = useFleetProjections(refs);
  const graph = useFleetGraph(hosts, projections);

  const surface = useMemo(
    () =>
      arrange(
        filterGraph(graph, scope, query, now, machine, new Set(Object.keys(board.pins))),
        board,
        graph.nodes,
        query,
      ),
    [graph, scope, query, now, machine, board],
  );
  const needs = [...graph.nodes.values()].filter((n) => NEEDS.has(n.state));
  const chosen = selected
    ? (surface.cards.find((n) => n.id === selected) ?? graph.nodes.get(selected))
    : undefined;
  const hasContent = surface.cards.length + surface.tiles.length > 0;

  const commit = (next: FleetBoard, persist = true) => {
    boardRef.current = next;
    setBoard(next);
    if (persist) saveBoard(next);
  };
  const patchTile = (id: string, patch: Partial<FleetTile>, persist = true) => {
    const current = boardRef.current;
    const tile = current.tiles[id];
    if (!tile) return;
    commit({ ...current, tiles: { ...current.tiles, [id]: { ...tile, ...patch } } }, persist);
  };

  const fit = () => {
    const el = viewportRef.current;
    if (!el) return;
    const { width: vw, height: vh } = el.getBoundingClientRect();
    const k = clampZoom(Math.min((vw - 48) / surface.width, (vh - 48) / surface.height, 1));
    setView({ k, x: (vw - surface.width * k) / 2, y: (vh - surface.height * k) / 2 });
  };
  const zoomAt = (factor: number, cx: number, cy: number) =>
    setView((v) => {
      const k = clampZoom(v.k * factor);
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  const zoomCenter = (factor: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    zoomAt(factor, (rect?.width ?? 0) / 2, (rect?.height ?? 0) / 2);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus moves into the dialog on open and back to the opener on close
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fits the first non-empty board to the measured viewport once
  useEffect(() => {
    if (!hasContent || fitted.current) return;
    fitted.current = true;
    fit();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- runs once when content first appears
  }, [hasContent]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape and shortcuts are window-level keyboard subscriptions
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key === "Escape") {
        if (selected) {
          if (!phone) setSelected(null);
        } else if (panel) setPanel(null);
        else if (!typing || e.target === searchRef.current) setFleetCanvasOpen(false);
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "+" || e.key === "=") zoomCenter(1.25);
      else if (e.key === "-") zoomCenter(0.8);
      else if (e.key === "0") fit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const openNode = (n: FleetNode) => {
    setFleetCanvasOpen(false);
    openThread(scopeThreadRef(n.ref.environmentId as EnvironmentId, n.ref.threadId as ThreadId));
  };

  const pin = (node: FleetNode, kind: PinKind) => {
    const current = boardRef.current;
    if (kind === "note") {
      const note = { ...newNote(node, surface), floating: true };
      commit({ ...current, tiles: { ...current.tiles, [note.id]: note } });
      return;
    }
    const existing = Object.values(current.tiles).find(
      (t) => t.owner === node.id && t.type === kind,
    );
    if (existing) {
      const { [existing.id]: _removed, ...rest } = current.tiles;
      commit({ ...current, tiles: rest });
      return;
    }
    const [w, h] = TILE_SIZE[kind];
    const id = randomUUID();
    const tile: FleetTile = {
      id,
      type: kind,
      owner: node.id,
      floating: true,
      x: node.w + 34,
      y: 0,
      w,
      h,
      last: { x: node.x + node.w + 34, y: node.y },
      env: node.env,
      ...(node.cwd ? { cwd: node.cwd } : {}),
      ...(kind === "terminal" ? { terminalId: id } : {}),
    };
    commit({ ...current, tiles: { ...current.tiles, [id]: tile } });
  };

  const addFreeNote = () => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const w = 300;
    const h = 232;
    const x = surface.left + ((rect?.width ?? 600) / 2 - view.x) / view.k - w / 2;
    const y = surface.top + ((rect?.height ?? 400) / 2 - view.y) / view.k - h / 2;
    const id = randomUUID();
    const current = boardRef.current;
    commit({
      ...current,
      tiles: { ...current.tiles, [id]: { id, type: "note", text: "", x, y, w, h } },
    });
  };

  const begin = (e: ReactPointerEvent, next: Drag) => {
    e.stopPropagation();
    drag.current = next;
    viewportRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const frameAt = (cx: number, cy: number) =>
    surface.frames.find(
      (f) => !f.folded && cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h,
    );

  const moveCard = (d: Extract<Drag, { kind: "card" }>, dx: number, dy: number) => {
    const box = { ...d.box, x: d.box.x + dx, y: d.box.y + dy };
    const current = boardRef.current;
    if (!current.projects) {
      commit({ ...current, positions: { ...current.positions, [d.id]: box } }, false);
      return;
    }
    const target = frameAt(box.x + box.w / 2, box.y + box.h / 2);
    const spot = { ...geometry(box, target?.origin), frame: target?.id ?? null };
    commit({ ...current, grouped: { ...current.grouped, [d.id]: spot } }, false);
  };

  const onMove = (e: ReactPointerEvent) => {
    const previous = pointers.current.get(e.pointerId);
    const moved = { x: e.clientX, y: e.clientY };
    if (previous) pointers.current.set(e.pointerId, moved);
    if (previous && pointers.current.size === 2) {
      const rect = viewportRef.current?.getBoundingClientRect();
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
      if (!rect || !other) return;
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(moved.x - other.x, moved.y - other.y);
      if (before > 0 && after > 0)
        zoomAt(
          after / before,
          (moved.x + other.x) / 2 - rect.left,
          (moved.y + other.y) / 2 - rect.top,
        );
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (d.kind === "pan") {
      drag.current = { kind: "pan", x: e.clientX, y: e.clientY };
      setView((v) => ({ ...v, x: v.x + e.clientX - d.x, y: v.y + e.clientY - d.y }));
      return;
    }
    const dx = (e.clientX - d.sx) / view.k;
    const dy = (e.clientY - d.sy) / view.k;
    if (d.kind === "card") {
      if (!d.moved && Math.hypot(dx, dy) * view.k < 4) return;
      d.moved = true;
      moveCard(d, dx, dy);
    } else if (d.kind === "frame") {
      const current = boardRef.current;
      commit(
        {
          ...current,
          frames: { ...current.frames, [d.id]: { x: d.origin.x + dx, y: d.origin.y + dy } },
        },
        false,
      );
    } else if (d.kind === "tile") patchTile(d.id, { x: d.ox + dx, y: d.oy + dy }, false);
    else patchTile(d.id, { w: Math.max(240, d.w + dx), h: Math.max(160, d.h + dy) }, false);
  };

  const end = (e: ReactPointerEvent, cancelled: boolean) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    drag.current = null;
    if (viewportRef.current?.hasPointerCapture(e.pointerId))
      viewportRef.current.releasePointerCapture(e.pointerId);
    if (!d || d.kind === "pan") return;
    if (d.kind === "card" && !d.moved && !cancelled) setSelected(d.id);
    else saveBoard(boardRef.current);
  };

  const cardKey = (e: ReactKeyboardEvent, id: string) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setSelected(id);
    }
  };

  const toggleFold = (id: string) => {
    const current = boardRef.current;
    commit({ ...current, collapsed: { ...current.collapsed, [id]: !current.collapsed[id] } });
  };

  const cwdFor = (environmentId: string) =>
    phone
      ? null
      : (projects.find((p) => p.environmentId === environmentId && p.workspaceRoot)
          ?.workspaceRoot ?? null);

  const machineLabel = machine
    ? (hosts.find((h) => h.id === machine)?.name ?? "All machines")
    : "All machines";
  const pinnedKinds = new Set<PinKind>(
    chosen
      ? Object.values(board.tiles).flatMap((t) =>
          t.owner === chosen.id ? [t.type as PinKind] : [],
        )
      : [],
  );

  return (
    <div
      ref={dialogRef}
      data-fleet="canvas"
      role="dialog"
      aria-label="Fleet canvas"
      tabIndex={-1}
      className="absolute inset-0 z-30 flex flex-col bg-background text-foreground outline-none"
    >
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <h2 className="me-auto text-sm font-semibold">Fleet canvas</h2>
        <Input
          ref={searchRef}
          nativeInput
          type="search"
          size="sm"
          aria-label="Search threads"
          placeholder="Search ( / )"
          className="w-36 sm:w-52"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ToggleGroup
          aria-label="Time range"
          value={[scope]}
          onValueChange={(v) => v[0] && setScope(v[0] as FleetScope)}
        >
          {SCOPES.map((s) => (
            <Toggle key={s.id} value={s.id}>
              {s.label}
            </Toggle>
          ))}
        </ToggleGroup>
        {hosts.length > 1 ? (
          <Select
            value={machine || "all"}
            onValueChange={(v) => {
              if (v === null) return;
              setMachine(v === "all" ? "" : v);
            }}
          >
            <SelectTrigger size="sm" aria-label="Machine filter" className="w-40">
              <SelectValue>{machineLabel}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="all">All machines</SelectItem>
              {hosts.map((h) => (
                <SelectItem key={h.id} value={h.id}>
                  {h.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
        <Toggle
          size="sm"
          variant="outline"
          aria-label="Group by project"
          pressed={board.projects}
          onPressedChange={(projectsOn) => commit({ ...boardRef.current, projects: projectsOn })}
        >
          <FolderTreeIcon /> Projects
        </Toggle>
        <Button size="sm" variant="outline" onClick={addFreeNote}>
          <StickyNoteIcon /> Note
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={panel === "machines"}
          onClick={() => setPanel(panel === "machines" ? null : "machines")}
        >
          Machines
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={panel === "usage"}
          onClick={() => setPanel(panel === "usage" ? null : "usage")}
        >
          Usage
        </Button>
        <Button size="icon-sm" variant="outline" aria-label="Fit to screen" onClick={fit}>
          <MaximizeIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Zoom out"
          onClick={() => zoomCenter(0.8)}
        >
          <MinusIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Zoom in"
          onClick={() => zoomCenter(1.25)}
        >
          <PlusIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Close Fleet canvas"
          onClick={() => setFleetCanvasOpen(false)}
        >
          <XIcon />
        </Button>
      </header>

      {needs.length ? (
        <section data-fleet="needs" aria-label="Needs input" className="border-b px-3 py-2">
          <h3 className="text-xs font-medium text-warning-foreground">
            Needs input ({needs.length})
          </h3>
          <ul className="mt-1 flex gap-2 overflow-x-auto">
            {needs.map((n) => (
              <li key={n.id} className="shrink-0">
                <Button
                  size="xs"
                  variant="outline"
                  className="max-w-56"
                  onClick={() => setSelected(n.id)}
                >
                  <span className="truncate">
                    {n.title} · {n.attention ?? n.state}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        onPointerDown={(e) => {
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          drag.current = { kind: "pan", x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={onMove}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
        onLostPointerCapture={(e) => pointers.current.delete(e.pointerId)}
        onWheel={(e) => {
          if ((e.target as HTMLElement).closest("[data-fleet-tile]")) return;
          const rect = e.currentTarget.getBoundingClientRect();
          zoomAt(e.deltaY < 0 ? 1.1 : 0.9, e.clientX - rect.left, e.clientY - rect.top);
        }}
      >
        {!hasContent ? (
          <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">
            {hosts.length ? "Nothing running right now" : "No machines connected"}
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
            {surface.paths.map((p, i) => (
              <path
                key={`${i}${p.d}`}
                d={p.d}
                fill="none"
                stroke={color(p.color)}
                strokeWidth={1.5}
                strokeDasharray={p.remote ? "4 4" : undefined}
                opacity={p.active ? 0.9 : 0.4}
              />
            ))}
          </svg>
          {surface.frames.map((f) => (
            <div
              key={f.id}
              data-fleet-frame=""
              className={cn(
                "absolute rounded-2xl border border-dashed bg-muted/20",
                f.active && "border-solid",
              )}
              style={{ left: f.x, top: f.y, width: f.w, height: f.h, borderColor: color(f.color) }}
            >
              <div
                className="flex cursor-grab items-center gap-2 px-3 py-2 text-xs active:cursor-grabbing"
                style={{ height: f.head }}
                onPointerDown={(e) =>
                  begin(e, {
                    kind: "frame",
                    id: f.id,
                    sx: e.clientX,
                    sy: e.clientY,
                    origin: f.origin,
                  })
                }
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{f.name}</div>
                  <div className="truncate text-muted-foreground">
                    {f.host} · {f.count} threads
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-expanded={!f.folded}
                  aria-label={`${f.folded ? "Expand" : "Collapse"} ${f.name}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => toggleFold(f.id)}
                >
                  {f.folded ? "Expand" : "Collapse"}
                </Button>
              </div>
            </div>
          ))}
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
            <div
              key={n.id}
              role="button"
              tabIndex={0}
              data-fleet-card=""
              data-state={n.state}
              aria-pressed={selected === n.id}
              onKeyDown={(e) => cardKey(e, n.id)}
              onPointerDown={(e) =>
                begin(e, {
                  kind: "card",
                  id: n.id,
                  sx: e.clientX,
                  sy: e.clientY,
                  box: { x: n.x, y: n.y, w: n.w, h: n.h },
                  moved: false,
                })
              }
              className={cn(
                "absolute cursor-grab overflow-hidden rounded-xl border bg-card p-3 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing",
                selected === n.id && "ring-2 ring-ring",
                NEEDS.has(n.state) && "border-warning/60",
                n.context && "opacity-60",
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
                {n.subCount ? (
                  <span className="ms-auto text-muted-foreground">{n.subCount} sub</span>
                ) : null}
              </div>
              <div className="mt-1 line-clamp-2 text-sm font-medium">{n.title}</div>
              <div className="mt-1 truncate text-muted-foreground">
                {[n.project, n.branch, n.model].filter(Boolean).join(" · ")}
              </div>
              {n.info ? (
                <div className="mt-1 line-clamp-2 text-muted-foreground">{n.info}</div>
              ) : null}
            </div>
          ))}
          {surface.tiles.map((t) => {
            const owner = t.owner ? graph.nodes.get(t.owner) : undefined;
            const environmentId = environmentIds.get(t.env ?? owner?.env ?? "") ?? null;
            const stored = board.tiles[t.id];
            const online = hosts.find((h) => h.id === (t.env ?? owner?.env))?.online ?? false;
            return (
              <section
                key={t.id}
                data-fleet-tile=""
                data-type={t.type}
                aria-label={TILE_TITLE[t.type] ?? "Tile"}
                className="absolute flex flex-col overflow-hidden rounded-xl border bg-popover shadow-md"
                style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className="flex cursor-grab items-center gap-2 border-b px-2 py-1 text-xs active:cursor-grabbing"
                  onPointerDown={(e) =>
                    begin(e, {
                      kind: "tile",
                      id: t.id,
                      sx: e.clientX,
                      sy: e.clientY,
                      ox: stored?.x ?? 0,
                      oy: stored?.y ?? 0,
                    })
                  }
                >
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {TILE_TITLE[t.type] ?? t.type}
                    {owner ? ` · ${owner.title}` : ""}
                  </span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Close ${TILE_TITLE[t.type] ?? "tile"}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => {
                      const { [t.id]: _gone, ...rest } = boardRef.current.tiles;
                      commit({ ...boardRef.current, tiles: rest });
                    }}
                  >
                    <XIcon />
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto">
                  {t.type === "note" && stored ? (
                    <NotePanel tile={stored} onChange={(patch) => patchTile(t.id, patch)} />
                  ) : t.type === "preview" && stored ? (
                    <PreviewPanel tile={stored} onChange={(patch) => patchTile(t.id, patch)} />
                  ) : !owner && t.type !== "terminal" && t.type !== "device" ? (
                    <p className="p-3 text-sm text-muted-foreground">Thread no longer available</p>
                  ) : t.type === "git" && owner ? (
                    <GitPanel node={owner} environmentIds={environmentIds} online={online} />
                  ) : t.type === "activity" && owner ? (
                    <ActivityPanel
                      projection={projections.get(key(owner.ref.environmentId, owner.ref.threadId))}
                    />
                  ) : t.type === "terminal" && environmentId && t.cwd && !phone ? (
                    <TerminalTile
                      environmentId={environmentId}
                      cwd={t.cwd}
                      terminalId={t.terminalId ?? t.id}
                    />
                  ) : t.type === "device" && environmentId && !phone ? (
                    <DeviceTile environmentId={environmentId} />
                  ) : (
                    <p className="p-3 text-sm text-muted-foreground">
                      Not available on this device
                    </p>
                  )}
                </div>
                {t.type !== "note" ? (
                  <div
                    aria-hidden
                    className="absolute end-0 bottom-0 size-4 cursor-nwse-resize"
                    onPointerDown={(e) =>
                      begin(e, {
                        kind: "size",
                        id: t.id,
                        sx: e.clientX,
                        sy: e.clientY,
                        w: t.w,
                        h: t.h,
                      })
                    }
                  />
                ) : null}
              </section>
            );
          })}
        </div>

        {panel ? (
          <aside
            data-fleet="panel"
            aria-label={panel === "machines" ? "Machines" : "Usage"}
            className="absolute start-3 top-3 z-10 max-h-[calc(100%-1.5rem)] w-[min(24rem,calc(100%-1.5rem))] overflow-auto rounded-2xl border bg-popover shadow-lg"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-3 py-2">
              <h3 className="text-sm font-medium">{panel === "machines" ? "Machines" : "Usage"}</h3>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Close panel"
                onClick={() => setPanel(null)}
              >
                <XIcon />
              </Button>
            </div>
            {panel === "machines" ? (
              <MachinesPanel
                hosts={hosts}
                environmentIds={environmentIds}
                osFor={osFor}
                cwdFor={cwdFor}
              />
            ) : (
              <UsagePanel hosts={hosts} configFor={limitConfig} now={now} />
            )}
          </aside>
        ) : null}

        {chosen ? (
          <div onPointerDown={(e) => e.stopPropagation()}>
            <QuickView
              node={chosen}
              projection={projections.get(key(chosen.ref.environmentId, chosen.ref.threadId))}
              environmentId={environmentIds.get(chosen.env) ?? null}
              online={hosts.find((h) => h.id === chosen.env)?.online ?? false}
              phone={phone}
              pinned={pinnedKinds}
              onOpenThread={() => openNode(chosen)}
              onPin={(kind) => pin(chosen, kind)}
              onClose={() => setSelected(null)}
            />
          </div>
        ) : null}
      </div>

      <footer className="flex items-center justify-between border-t px-3 py-1 text-xs text-muted-foreground tabular-nums">
        <span>{surface.cards.filter((n) => !n.context).length} threads</span>
        <span>{Math.round(view.k * 100)}%</span>
      </footer>
    </div>
  );
}
