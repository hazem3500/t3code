/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn, isMacPlatform } from "../lib/utils";
import { useProjects } from "../state/entities";
import { useThreadShells } from "./threadShells";
import { Kbd } from "../components/ui/kbd";
import { ZemStatusDot, threadTone, useOpenThread } from "./ZemThreadChrome";
import { useZemFlag, useZemStore } from "./store";

const RECENT = 6;
const MAX = 30;

/** Quick thread switcher on Mod+Alt+J (Mod+J is the terminal upstream). */
export function ZemJumpPalette() {
  const enabled = useZemFlag("jumpPalette");
  const [open, setOpen] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener for the palette shortcut while mounted
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (mod && event.altKey && event.code === "KeyJ") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [enabled]);

  if (!enabled || !open) return null;
  return <PaletteDialog onClose={() => setOpen(false)} />;
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const shells = useThreadShells();
  const projects = useProjects();
  const labels = useZemStore((state) => state.threadLabels);
  const openThread = useOpenThread();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const projectTitle = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = shells
    .filter((shell) => shell.archivedAt === null)
    .map((shell) => {
      const ref = scopeThreadRef(shell.environmentId, shell.id);
      const key = scopedThreadKey(ref);
      const project = projectTitle.get(`${shell.environmentId}:${shell.projectId}`) ?? "";
      const threadLabels = labels[key] ?? [];
      const haystack = [shell.title, project, shell.branch ?? "", ...threadLabels]
        .join("\n")
        .toLowerCase();
      const recency = shell.latestUserMessageAt ?? shell.updatedAt;
      return { shell, ref, key, project, threadLabels, haystack, recency };
    })
    .filter((row) => terms.every((term) => row.haystack.includes(term)))
    .sort((a, b) => b.recency.localeCompare(a.recency))
    .slice(0, terms.length === 0 ? RECENT : MAX);
  const current = Math.min(active, Math.max(rows.length - 1, 0));

  const choose = (index: number) => {
    const row = rows[index];
    if (!row) return;
    onClose();
    openThread(row.ref);
  };

  return (
    <div
      data-zem="jump-palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-background/40 px-3 pt-16 sm:pt-24"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-popover shadow-2xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <SearchIcon className="size-4 text-muted-foreground" />
          <input
            autoFocus
            aria-label="Jump to thread"
            placeholder="Jump to a thread"
            className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive(Math.min(current + 1, rows.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive(Math.max(current - 1, 0));
              } else if (event.key === "Enter") {
                event.preventDefault();
                choose(current);
              }
            }}
          />
        </div>
        <ul role="listbox" aria-label="Threads" className="max-h-[50vh] overflow-y-auto py-1">
          {rows.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">No thread matches.</li>
          ) : null}
          {rows.map((row, index) => (
            <li
              key={row.key}
              role="option"
              aria-selected={index === current}
              className={cn(
                "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm",
                index === current ? "bg-accent text-accent-foreground" : "text-foreground",
              )}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(index)}
            >
              <ZemStatusDot tone={threadTone(row.shell)} />
              <span className="min-w-0 flex-1 truncate">{row.shell.title}</span>
              {row.threadLabels.map((label) => (
                <span
                  key={label}
                  className="rounded-full border border-border px-1.5 text-xs text-muted-foreground"
                >
                  {label}
                </span>
              ))}
              <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground">
                {row.project}
              </span>
            </li>
          ))}
        </ul>
        <div
          data-zem="palette-hints"
          className="hidden items-center gap-3 border-t border-border px-3 py-1.5 text-xs text-muted-foreground sm:flex pointer-coarse:hidden"
        >
          <span className="inline-flex items-center gap-1">
            <Kbd>↑↓</Kbd> Move
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>↵</Kbd> Open
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>Esc</Kbd> Close
          </span>
        </div>
      </div>
    </div>
  );
}
