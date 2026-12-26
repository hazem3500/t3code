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
  ServerCogIcon,
  SmilePlusIcon,
  StarIcon,
  type LucideIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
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
  server: ServerCogIcon,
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
  ({
    "--zem-c": `var(--zem-color-${color})`,
    "--zem-c2": `var(--zem-color2-${color})`,
  }) as CSSProperties;

// ── Switcher ──────────────────────────────────────────────────────────────────

export interface ZemSwitcherProps {
  spaces: readonly ZemSpace[];
  active: string;
  /** The tab that just took the sidebar glows once; seq restarts the glow on the same tab. */
  landed?: { readonly id: string; readonly seq: number } | null | undefined;
  waiting: Readonly<Record<string, number>>;
  /** A plain dot instead of the count: something waits there, which is all the switcher says. */
  dot?: boolean | undefined;
  keyLabel: (index: number) => string;
  onPick: (id: string) => void;
  onAdd: (anchor: HTMLElement) => void;
  onEdit: (id: string, anchor: HTMLElement) => void;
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
            onDoubleClick={(event) =>
              entry.id !== ZEM_ALL && props.onEdit(entry.id, event.currentTarget)
            }
            onContextMenu={(event) => {
              if (entry.id === ZEM_ALL) return;
              event.preventDefault();
              props.onEdit(entry.id, event.currentTarget);
            }}
          >
            {props.landed?.id === entry.id ? (
              <span
                key={props.landed.seq}
                aria-hidden
                data-zem="space-landed"
                className="pointer-events-none absolute inset-0 rounded-lg"
              />
            ) : null}
            {/* Icon only: the header right above names the space, so a label here repeated it and got cut. */}
            {entry.icon}
            {!selected && waiting > 0 ? (
              props.dot ? (
                <span
                  aria-hidden
                  data-zem="space-badge"
                  className="absolute top-0.5 right-0.5 size-2 rounded-full bg-warning ring-2 ring-background"
                />
              ) : (
                <span
                  aria-hidden
                  data-zem="space-badge"
                  className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-1 text-3xs leading-none font-semibold tabular-nums"
                >
                  {waiting}
                </span>
              )
            ) : null}
          </button>
        );
      })}
      <button
        type="button"
        aria-label="New space"
        data-zem="space-add"
        className="ms-auto flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={(event) => props.onAdd(event.currentTarget)}
      >
        <PlusIcon aria-hidden className="size-4" />
      </button>
    </div>
  );
}

// ── Header ────────────────────────────────────────────────────────────────────

export function ZemSpaceHeaderView(props: { name: string; icon: string | null; count: number }) {
  return (
    <div data-zem="space-header" className="flex items-center gap-2 px-3 pt-2 pb-1.5">
      <span
        data-zem="space-header-icon"
        className="flex size-5 items-center justify-center rounded-md"
      >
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
  /** Used when the name is left blank, shown as the field's placeholder. */
  defaultName: string;
  fallbackName: string | null;
  onChange: (draft: ZemSpaceDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: (() => void) | null;
  /** Draw its own card (for use outside a popover). */
  framed?: boolean;
}) {
  const { draft } = props;
  const set = (patch: Partial<ZemSpaceDraft>) => props.onChange({ ...draft, ...patch });
  const customEmoji = ICONS[draft.icon] ? "" : draft.icon;
  // Purple only exists so older saves keep their colour: offer it only to a space that has it.
  // No purple: indigo's gradient ends in purple too. A space already using one keeps it.
  const colors = ZEM_SPACE_COLORS.filter(
    (color) => (color !== "purple" && color !== "indigo") || draft.color === color,
  );
  return (
    <form
      data-zem="space-editor"
      aria-label={props.isNew ? "New space" : `Edit ${draft.name}`}
      className={cn(
        // On a phone it spans the screen less a 16px inset each side (26px is the popover's own padding and border).
        "flex w-[calc(100vw-2rem-26px)] flex-col sm:w-80 gap-4 text-popover-foreground",
        props.framed && "rounded-xl bg-popover p-3 shadow-xl ring-1 ring-border",
        !props.framed && "px-1 py-1",
      )}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave();
      }}
    >
      <div
        data-zem="space-editor-preview"
        style={colorVar(draft.color)}
        className="flex items-center gap-3 rounded-xl p-3"
      >
        <span
          data-zem="space-editor-preview-icon"
          className="flex size-10 shrink-0 items-center justify-center rounded-lg"
        >
          <ZemSpaceIconView icon={draft.icon} className="size-5 text-xl" />
        </span>
        <span className="min-w-0 truncate text-base font-semibold">
          {draft.name.trim() || props.defaultName}
        </span>
      </div>

      <Input
        autoFocus
        aria-label="Space name"
        placeholder={props.defaultName}
        enterKeyHint="done"
        autoComplete="off"
        value={draft.name}
        onChange={(event) => set({ name: event.target.value })}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-xs font-medium text-muted-foreground">Icon</legend>
        <div className="grid grid-cols-6 gap-1">
          <ToggleGroup
            variant="tile"
            aria-label="Icon"
            className="contents"
            value={ICONS[draft.icon] ? [draft.icon] : []}
            onValueChange={(value) => {
              const next = value[0];
              if (typeof next === "string") set({ icon: next });
            }}
          >
            {ZEM_ICON_NAMES.map((name) => (
              <Toggle
                key={name}
                value={name}
                aria-label={name}
                data-zem="space-icon"
                className="aspect-square h-auto w-full min-w-0 sm:h-auto sm:min-w-0"
              >
                <ZemSpaceIconView icon={name} className="size-[18px]" />
              </Toggle>
            ))}
          </ToggleGroup>
          <label
            data-zem="space-icon"
            data-pressed={customEmoji ? "" : undefined}
            className="relative flex aspect-square cursor-text items-center justify-center rounded-lg text-muted-foreground hover:bg-accent focus-within:ring-2 focus-within:ring-ring focus-within:ring-inset data-pressed:text-foreground"
          >
            {customEmoji ? null : (
              <SmilePlusIcon aria-hidden className="pointer-events-none absolute size-[18px]" />
            )}
            <input
              aria-label="Your own emoji"
              maxLength={4}
              autoComplete="off"
              className="size-full bg-transparent text-center text-xl outline-none"
              value={customEmoji}
              onChange={(event) => set({ icon: event.target.value.trim() || "star" })}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-xs font-medium text-muted-foreground">Theme</legend>
        <ToggleGroup
          variant="swatch"
          aria-label="Theme"
          className="flex w-full justify-between"
          value={[draft.color]}
          onValueChange={(value) => {
            const next = value[0] as ZemSpaceColor | undefined;
            if (next) set({ color: next });
          }}
        >
          {colors.map((color) => (
            <Toggle
              key={color}
              value={color}
              aria-label={color}
              className="size-9 min-w-9 sm:size-9 sm:min-w-9"
            >
              <span
                aria-hidden
                data-zem="space-swatch"
                style={colorVar(color)}
                className="size-7 rounded-full"
              />
            </Toggle>
          ))}
        </ToggleGroup>
      </fieldset>

      <div className="flex items-center gap-2">
        {props.onDelete ? (
          <Button type="button" variant="ghost-destructive" size="sm" onClick={props.onDelete}>
            Delete
          </Button>
        ) : null}
        <span className="flex-1" />
        <Button type="button" variant="ghost" size="sm" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          {props.isNew ? "Create space" : "Save"}
        </Button>
      </div>
      {props.onDelete && props.fallbackName ? (
        <p className="-mt-2 text-xs text-muted-foreground">
          Deleting keeps every thread: they move to {props.fallbackName}.
        </p>
      ) : null}
    </form>
  );
}
