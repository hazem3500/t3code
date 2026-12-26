/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { XIcon } from "lucide-react";

import { Button } from "../../components/ui/button";
import {
  Sheet,
  SheetDescription,
  SheetHeader,
  SheetPopup,
  SheetTitle,
} from "../../components/ui/sheet";
import { useFleetDevice, useFleetTerminalAccess } from "./FleetDevices";
import type { FleetNode, FleetProjection } from "./graph";

export type PinKind = "note" | "git" | "activity" | "preview" | "terminal" | "device";

interface QuickViewProps {
  node: FleetNode;
  projection: FleetProjection | undefined;
  environmentId: EnvironmentId | null;
  online: boolean;
  phone: boolean;
  pinned: ReadonlySet<PinKind>;
  onOpenThread: () => void;
  onPin: (kind: PinKind) => void;
  onClose: () => void;
}

function Body({
  node,
  projection,
  environmentId,
  online,
  phone,
  pinned,
  onOpenThread,
  onPin,
}: QuickViewProps) {
  const terminalAccess = useFleetTerminalAccess(environmentId);
  const device = useFleetDevice(environmentId);
  const subagents = projection?.subagents ?? [];
  const pins: { kind: PinKind; label: string }[] = [
    { kind: "note", label: "Note" },
    { kind: "git", label: "Git" },
    { kind: "activity", label: "Activity" },
    { kind: "preview", label: "Preview" },
    ...(!phone && online && terminalAccess && node.cwd
      ? [{ kind: "terminal" as const, label: "Terminal" }]
      : []),
    ...(!phone && online && device ? [{ kind: "device" as const, label: "Device" }] : []),
  ];
  return (
    <div className="grid gap-3 text-sm">
      {node.attention ? <p className="text-warning-foreground">{node.attention}</p> : null}
      {node.info ? <p className="text-muted-foreground">{node.info}</p> : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">Project</dt>
        <dd className="truncate">{node.project}</dd>
        {node.branch ? (
          <>
            <dt className="text-muted-foreground">Branch</dt>
            <dd className="truncate">{node.branch}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Model</dt>
        <dd className="truncate">{node.model}</dd>
      </dl>
      {subagents.length ? (
        <section aria-label="Subagents">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">
            Subagents ({subagents.length})
          </h4>
          <ul className="grid gap-1">
            {subagents.map((s) => (
              <li key={s.id} className="rounded-md border px-2 py-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="truncate font-medium">
                    {s.title || s.workflow?.name || "Subagent"}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{s.status ?? ""}</span>
                </div>
                {s.progress ? (
                  <div className="line-clamp-2 text-muted-foreground">{s.progress}</div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onOpenThread}>
          Open thread
        </Button>
        {pins.map((p) => (
          <Button
            key={p.kind}
            size="sm"
            variant="outline"
            aria-pressed={pinned.has(p.kind)}
            onClick={() => onPin(p.kind)}
          >
            {pinned.has(p.kind) && p.kind !== "note" ? `Hide ${p.label}` : p.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function QuickView(props: QuickViewProps) {
  const { node, phone, onClose } = props;
  const subtitle = `${node.state} · ${node.host}`;
  if (phone)
    return (
      <Sheet open onOpenChange={(open) => !open && onClose()}>
        <SheetPopup side="bottom" data-fleet="quick-view">
          <SheetHeader>
            <SheetTitle>{node.title}</SheetTitle>
            <SheetDescription>{subtitle}</SheetDescription>
          </SheetHeader>
          <div className="overflow-auto p-4 pt-0">
            <Body {...props} />
          </div>
        </SheetPopup>
      </Sheet>
    );
  return (
    <aside
      data-fleet="quick-view"
      aria-label={node.title}
      className="absolute end-3 bottom-3 z-10 max-h-[70%] w-80 overflow-auto rounded-2xl border bg-popover p-4 shadow-lg"
    >
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted-foreground">{subtitle}</div>
          <h3 className="font-semibold">{node.title}</h3>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Close quick view" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <Body {...props} />
    </aside>
  );
}
