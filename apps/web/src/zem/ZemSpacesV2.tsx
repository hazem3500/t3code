/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab spaces, second pass: an Arc-style switcher with a visible All entry and a "+", a flash
 * that names the space you landed in, a space editor (name, icon or emoji, theme, delete), and a
 * calm pinned tray. Pure views: the wiring lives in ZemSpaces.tsx.
 */
import {
  BookOpenIcon,
  BriefcaseIcon,
  CodeIcon,
  FlaskConicalIcon,
  HouseIcon,
  LayoutGridIcon,
  LeafIcon,
  MusicIcon,
  PaletteIcon,
  PlaneIcon,
  PlusIcon,
  RocketIcon,
  StarIcon,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { cn } from "../lib/utils";
import { ZEM_SPACE_COLORS, type ZemSpace, type ZemSpaceColor } from "./spaceTypes";

export const ZEM_ALL = "all";

const ICONS: Record<string, LucideIcon> = {
  briefcase: BriefcaseIcon,
  leaf: LeafIcon,
  home: HouseIcon,
  code: CodeIcon,
  star: StarIcon,
  flask: FlaskConicalIcon,
  book: BookOpenIcon,
  rocket: RocketIcon,
  palette: PaletteIcon,
  plane: PlaneIcon,
  music: MusicIcon,
};
export const ZEM_ICON_NAMES = Object.keys(ICONS);

/** A space's icon: a named icon, or the emoji the person typed. */
export function ZemSpaceIconView(props: { icon: string; className?: string }) {
  const Icon = ICONS[props.icon];
  if (Icon) return <Icon aria-hidden className={props.className} />;
  return (
    <span aria-hidden className={cn("leading-none", props.className)} data-zem="space-emoji">
      {props.icon || "•"}
    </span>
  );
}

const colorVar = (color: ZemSpaceColor): CSSProperties =>
  ({ "--zem-c": `var(--zem-color-${color})`, "--zem-c2": `var(--zem-color2-${color})` }) as CSSProperties;

// ── Switcher ──────────────────────────────────────────────────────────────────

export interface ZemSwitcherProps {
  spaces: readonly ZemSpace[];
  active: string;
  waiting: Readonly<Record<string, number>>;
  keyLabel: (index: number) => string;
  onPick: (id: string) => void;
  onAdd: () => void;
  onEdit: (id: string) => void;
}

/**
 * All, then every space, then "+". The active space shows its name; the rest are icons with a
 * dot when something there waits on you. Right-click or double-click a space to edit it.
 */
export function ZemSpaceSwitcherView(props: ZemSwitcherProps) {
  const entries: Array<{ id: string; name: string; icon: ReactNode; color: ZemSpaceColor | null }> =
    [
      {
        id: ZEM_ALL,
        name: "All",
        icon: <LayoutGridIcon aria-hidden className="size-4" />,
        color: null,
      },
      ...props.spaces.map((space) => ({
        id: space.id,
        name: space.name,
        icon: <ZemSpaceIconView icon={space.icon} className="size-4 text-sm" />,
        color: space.color,
      })),
    ];
  return (
    <div
      role="tablist"
      aria-label="Spaces"
      data-zem="space-switcher"
      className="flex items-center gap-1 px-2 py-1.5"
    >
      {entries.map((entry, index) => {
        const selected = entry.id === props.active;
        const waiting = entry.id === ZEM_ALL ? 0 : (props.waiting[entry.id] ?? 0);
        const label = `${entry.name}${waiting > 0 ? `, ${waiting} waiting on you` : ""} (${props.keyLabel(index)})`;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={label}
            data-zem-switch={entry.id}
            style={entry.color ? colorVar(entry.color) : undefined}
            className={cn(
              "relative flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-lg outline-none transition-[background-color,color,padding] duration-200 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset motion-reduce:transition-none",
              selected
                ? "px-2.5 text-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
            onClick={() => props.onPick(entry.id)}
            onDoubleClick={() => entry.id !== ZEM_ALL && props.onEdit(entry.id)}
            onContextMenu={(event) => {
              if (entry.id === ZEM_ALL) return;
              event.preventDefault();
              props.onEdit(entry.id);
            }}
          >
            {entry.icon}
            {selected ? (
              <span className="max-w-24 truncate text-xs font-semibold">{entry.name}</span>
            ) : null}
            {!selected && waiting > 0 ? (
              <span
                aria-hidden
                data-zem="space-badge"
                className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-1 text-3xs leading-none font-semibold tabular-nums"
              >
                {waiting}
              </span>
            ) : null}
          </button>
        );
      })}
      <button
        type="button"
        aria-label="New space"
        data-zem="space-add"
        className="ms-auto flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={props.onAdd}
      >
        <PlusIcon aria-hidden className="size-4" />
      </button>
    </div>
  );
}

// ── Flash ─────────────────────────────────────────────────────────────────────

/** The name and icon of the space you just landed in, shown briefly over the sidebar. */
export function ZemSpaceFlashView(props: { name: string; icon: string | null; visible: boolean }) {
  return (
    <div
      aria-live="polite"
      data-zem="space-flash"
      data-visible={props.visible}
      className="pointer-events-none absolute inset-x-0 top-1/3 z-20 flex justify-center"
    >
      <div className="flex items-center gap-2 rounded-xl bg-popover/95 px-3.5 py-2 text-sm font-semibold text-popover-foreground shadow-lg ring-1 ring-border">
        {props.icon ? (
          <ZemSpaceIconView icon={props.icon} className="size-4 text-base" />
        ) : (
          <LayoutGridIcon aria-hidden className="size-4" />
        )}
        {props.name}
      </div>
    </div>
  );
}

// ── Header ────────────────────────────────────────────────────────────────────

export function ZemSpaceHeaderView(props: { name: string; icon: string | null; count: number }) {
  return (
    <div data-zem="space-header" className="flex items-center gap-2 px-3 pt-2 pb-1.5">
      <span data-zem="space-header-icon" className="flex size-5 items-center justify-center rounded-md">
        {props.icon ? (
          <ZemSpaceIconView icon={props.icon} className="size-3.5 text-xs" />
        ) : (
          <LayoutGridIcon aria-hidden className="size-3.5" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight">
        {props.name}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">{props.count}</span>
    </div>
  );
}

// ── Editor ────────────────────────────────────────────────────────────────────

export interface ZemSpaceDraft {
  name: string;
  icon: string;
  color: ZemSpaceColor;
}

export function ZemSpaceEditorView(props: {
  draft: ZemSpaceDraft;
  isNew: boolean;
  fallbackName: string | null;
  onChange: (draft: ZemSpaceDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: (() => void) | null;
}) {
  const { draft } = props;
  const set = (patch: Partial<ZemSpaceDraft>) => props.onChange({ ...draft, ...patch });
  return (
    <form
      data-zem="space-editor"
      aria-label={props.isNew ? "New space" : `Edit ${draft.name}`}
      className="flex w-64 flex-col gap-3 rounded-xl bg-popover p-3 text-popover-foreground shadow-xl ring-1 ring-border"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave();
      }}
    >
      <div
        data-zem="space-editor-preview"
        style={colorVar(draft.color)}
        className="flex h-14 items-end gap-2 rounded-lg px-3 pb-2"
      >
        <ZemSpaceIconView icon={draft.icon} className="size-5 text-lg" />
        <span className="truncate text-sm font-semibold">{draft.name || "Untitled"}</span>
      </div>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
        Name
        <input
          className="h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </label>
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1 text-xs font-medium text-muted-foreground">Icon or emoji</legend>
        <div className="grid grid-cols-6 gap-1">
          {ZEM_ICON_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              aria-pressed={draft.icon === name}
              className={cn(
                "flex size-8 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                draft.icon === name ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent",
              )}
              onClick={() => set({ icon: name })}
            >
              <ZemSpaceIconView icon={name} className="size-4" />
            </button>
          ))}
          <input
            aria-label="Emoji"
            placeholder="🙂"
            maxLength={4}
            className="size-8 rounded-md border border-input bg-background text-center text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            value={ICONS[draft.icon] ? "" : draft.icon}
            onChange={(event) => set({ icon: event.target.value.trim() || "star" })}
          />
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-1">
        <legend className="pb-1 text-xs font-medium text-muted-foreground">Theme</legend>
        <div className="flex flex-wrap gap-1.5">
          {ZEM_SPACE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={draft.color === color}
              data-zem="space-swatch"
              style={colorVar(color)}
              className={cn(
                "size-6 rounded-full outline-none ring-offset-2 ring-offset-popover focus-visible:ring-2 focus-visible:ring-ring",
                draft.color === color && "ring-2 ring-foreground",
              )}
              onClick={() => set({ color })}
            />
          ))}
        </div>
      </fieldset>
      <div className="flex items-center gap-2 pt-1">
        {props.onDelete ? (
          <button
            type="button"
            className="h-8 rounded-md px-2 text-xs font-medium text-destructive-foreground hover:bg-destructive/10"
            onClick={props.onDelete}
          >
            Delete
          </button>
        ) : null}
        <span className="flex-1" />
        <button
          type="button"
          className="h-8 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent"
          onClick={props.onCancel}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={draft.name.trim() === ""}
          className="h-8 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {props.isNew ? "Create" : "Save"}
        </button>
      </div>
      {props.onDelete && props.fallbackName ? (
        <p className="text-2xs text-muted-foreground">
          Deleting keeps every thread: they move to {props.fallbackName}.
        </p>
      ) : null}
    </form>
  );
}
