import { ChevronRightIcon } from "lucide-react";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { type ReactNode, useLayoutEffect } from "react";
import { cn } from "~/lib/utils";
import {
  animateSidebarLayoutChanges,
  sidebarMarkerId,
  type SidebarListMarker,
  type SidebarStatusMarker,
} from "../Sidebar.logic";
import { SIDEBAR_SORTABLE_DRAG_DISABLED } from "./SidebarThreadRow";

function SortableSidebarMarker(props: {
  marker: SidebarListMarker;
  className?: string;
  children?: ReactNode;
  revealOverflow?: boolean;
  "data-testid"?: string;
}) {
  const { node, setNodeRef, transform, transition } = useSortable({
    id: sidebarMarkerId(props.marker),
    disabled: SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the projected drop box inside the scroll viewport as drag transforms move it
  useLayoutEffect(() => {
    if (props.revealOverflow && transform?.y !== undefined) {
      node.current?.firstElementChild?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [node, props.revealOverflow, transform?.y]);
  return (
    <li
      ref={setNodeRef}
      data-thread-selection-safe
      // Electron's fallback edit menu would offer a document-wide Select All here.
      onContextMenu={(event) => event.preventDefault()}
      data-testid={props["data-testid"]}
      className={cn("list-none", props.className)}
      style={{
        transform: CSS.Translate.toString(transform),
        transition: props.marker.endsWith("-placeholder") ? "none" : transition,
        visibility: transform?.scaleY === 0 ? "hidden" : undefined,
      }}
    >
      {props.children}
    </li>
  );
}

export function SidebarSectionPlaceholder(props: {
  marker: "active-placeholder" | "settled-placeholder";
  label: string;
  showHint: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className="relative mx-0.5 -mb-px h-0"
      // Revealing on every drag scrolls the list out from under the pointer.
      revealOverflow={
        props.marker === "settled-placeholder" && props.showHint && props.isDropTarget
      }
    >
      {props.showHint ? (
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex h-9 items-center justify-center rounded-md border border-dashed border-sidebar-foreground/25 text-xs text-sidebar-foreground/80",
            props.isDropTarget && "border-primary/40 bg-primary/5 text-primary",
          )}
        >
          {props.label}
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarDragBoundary(props: {
  marker: "pinned-header" | "pinned-divider";
  label: string;
  visible: boolean;
  /** Shown without a drag, so it skips the reveal that waits for the list to open. */
  atRest?: boolean;
  isDropTarget: boolean;
}) {
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("pointer-events-none relative mx-0.5 -mb-px", !props.visible ? "h-0" : "h-6")}
    >
      {props.visible ? (
        <div
          className={cn(
            "sidebar-drag-boundary-label absolute inset-x-2 flex h-4 items-center gap-2",
            "top-1",
            props.atRest && "animate-none!",
          )}
        >
          <span
            className={cn(
              "shrink-0 text-xs font-medium",
              props.isDropTarget ? "text-primary" : "text-sidebar-foreground/80",
            )}
          >
            {props.label}
          </span>
          <span
            aria-hidden
            className={cn(
              "h-px flex-1",
              props.isDropTarget ? "bg-primary/50" : "bg-sidebar-foreground/25",
            )}
          />
        </div>
      ) : null}
    </SortableSidebarMarker>
  );
}

export function SidebarSectionHeader(props: {
  marker: "working-header" | "snoozed-header" | "settled-header";
  label: string;
  /** A muted trailing count. */
  count: number;
  className?: string;
  dragging?: boolean;
  isDropTarget?: boolean;
  toggle: { expanded: boolean; onToggle: () => void };
}) {
  const shelf =
    props.marker === "working-header"
      ? "working"
      : props.marker === "snoozed-header"
        ? "snoozed"
        : "settled";
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("relative mx-0.5 h-8", props.className)}
    >
      <CollapsibleSectionHeader
        data-sidebar-row={props.count > 0 ? `shelf:${shelf}` : undefined}
        onClick={props.count > 0 ? props.toggle.onToggle : undefined}
        expanded={props.count > 0 ? props.toggle.expanded : undefined}
        tone={props.isDropTarget ? "accent" : props.dragging ? "emphasized" : "muted"}
        data-testid={props.count > 0 ? `sidebar-${shelf}-shelf-toggle` : undefined}
        accessory={<span className="font-normal tabular-nums">{props.count}</span>}
      >
        {props.label}
      </CollapsibleSectionHeader>
    </SortableSidebarMarker>
  );
}

/**
 * A quiet line of the status sidebar: "8 running", folded until tapped. The marker for Now's own
 * rows draws nothing. Waiting is the one line whose number takes the accent.
 */
export function SidebarStatusHeader(props: {
  marker: SidebarStatusMarker;
  /** What follows the count. */
  label: string;
  count: number;
  toggle?: { expanded: boolean; onToggle: () => void };
}) {
  const group = props.marker.slice("status-".length);
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid={`sidebar-${props.marker}`}
      className={cn("relative mx-0.5", props.toggle ? "h-8" : "h-0")}
    >
      {props.toggle ? (
        <button
          type="button"
          data-sidebar-row={`status:${group}`}
          data-testid={`sidebar-quiet-${group}`}
          aria-expanded={props.toggle.expanded}
          onClick={props.toggle.onToggle}
          className="group/quiet flex h-full w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span
            className={cn(
              "font-medium tabular-nums",
              group === "waiting" && "text-warning-foreground",
            )}
          >
            {props.count}
          </span>
          <span className="min-w-0 truncate">{props.label}</span>
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "ms-auto size-3 shrink-0 opacity-0 transition-[transform,opacity] duration-150 group-hover/quiet:opacity-100 group-focus-visible/quiet:opacity-100",
              props.toggle.expanded && "rotate-90 opacity-100",
            )}
          />
        </button>
      ) : null}
    </SortableSidebarMarker>
  );
}
