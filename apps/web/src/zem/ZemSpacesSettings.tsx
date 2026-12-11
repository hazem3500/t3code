/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Settings → Spaces: the list of spaces (icon, name, theme) with add, edit and reorder through
 * the same editor as the sidebar, each space's match rules as tokens, the day-off guard, and a
 * compact project list. Projects that follow the rules fold into one line.
 */
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { useState, type CSSProperties } from "react";

import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Switch } from "../components/ui/switch";
import { cn } from "../lib/utils";
import { useProjects } from "../state/entities";
import { zemMoveSpace, zemRuleSpace, zemSetSpaceRules, zemSpaceRules } from "./spaces";
import type { ZemSpace } from "./spaceTypes";
import { useZemFlag, useZemStore, zemProjectKey } from "./store";
import {
  ZemSpaceEditorPopover,
  ZemSpaceIconView,
  zemNewDraft,
  type ZemSpaceEditing,
} from "./ZemSpaces";

const AUTO = "auto";

const dot = (space: Pick<ZemSpace, "color">): CSSProperties =>
  ({ "--zem-c": `var(--zem-color-${space.color})` }) as CSSProperties;

function SpaceLabel(props: { space: ZemSpace; muted?: boolean }) {
  return (
    <span
      className={cn("flex min-w-0 items-center gap-1.5", props.muted && "text-muted-foreground")}
    >
      <span
        aria-hidden
        data-zem="space-dot-tag"
        style={dot(props.space)}
        className="size-2 shrink-0 rounded-full"
      />
      <ZemSpaceIconView icon={props.space.icon} className="size-3.5 shrink-0 text-xs" />
      <span className="truncate">{props.space.name}</span>
    </span>
  );
}

function RuleTokens(props: { space: ZemSpace; onChange: (rules: string[]) => void }) {
  const rules = zemSpaceRules(props.space);
  const [draft, setDraft] = useState("");
  const add = () => {
    const extra = draft
      .split(/[,\n]/)
      .map((rule) => rule.trim())
      .filter(Boolean);
    if (extra.length > 0) props.onChange([...rules, ...extra]);
    setDraft("");
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" data-zem="space-rules">
      {rules.map((rule) => (
        <span
          key={rule}
          data-zem="space-rule"
          className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-muted/40 ps-2 pe-0.5 font-mono text-xs"
        >
          {rule}
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            className="size-5"
            aria-label={`Remove rule ${rule}`}
            onClick={() => props.onChange(rules.filter((item) => item !== rule))}
          >
            <XIcon aria-hidden className="size-3" />
          </Button>
        </span>
      ))}
      <Input
        size="sm"
        aria-label={`Add a rule to ${props.space.name}`}
        placeholder={rules.length === 0 ? "Add a rule, e.g. ~/work" : "Add rule"}
        className="w-40"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            add();
          }
        }}
      />
    </div>
  );
}

function SpaceRow(props: {
  space: ZemSpace;
  index: number;
  count: number;
  projects: number;
  onEdit: (anchor: HTMLElement) => void;
}) {
  const { space, index } = props;
  const update = useZemStore((state) => state.update);
  const spaces = useZemStore((state) => state.spaces);
  const set = (next: ZemSpace) =>
    update({ spaces: spaces.map((item) => (item.id === space.id ? next : item)) });
  const move = (to: number) => update({ spaces: zemMoveSpace(spaces, index, to) });
  const rules = zemSpaceRules(space);
  return (
    <SettingsRow
      id={`zem-space-${space.id}`}
      data-zem-space-row={space.id}
      devicePreference
      title={<SpaceLabel space={space} />}
      description={
        rules.length === 0
          ? `${props.projects} project${props.projects === 1 ? "" : "s"}. No rules: projects nothing else matches land here.`
          : `${props.projects} project${props.projects === 1 ? "" : "s"}. A project whose folder, repo or title contains a rule lands here.`
      }
      control={
        <div className="flex items-center gap-1">
          <label className="me-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Switch
              size="sm"
              checked={space.guard === true}
              onCheckedChange={(checked) => set({ ...space, guard: Boolean(checked) })}
              aria-label={`Day-off guard for ${space.name}`}
            />
            Day-off guard
          </label>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={`Move ${space.name} up`}
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ArrowUpIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={`Move ${space.name} down`}
            disabled={index === props.count - 1}
            onClick={() => move(index + 1)}
          >
            <ArrowDownIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={`Edit ${space.name}`}
            onClick={(event) => props.onEdit(event.currentTarget)}
          >
            <PencilIcon aria-hidden />
          </Button>
        </div>
      }
    >
      <RuleTokens space={space} onChange={(next) => set(zemSetSpaceRules(space, next))} />
    </SettingsRow>
  );
}

type Project = ReturnType<typeof useProjects>[number];

function ProjectLine(props: { project: Project; spaces: readonly ZemSpace[] }) {
  const { project, spaces } = props;
  const key = zemProjectKey(project);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const update = useZemStore((state) => state.update);
  const explicit = spaces.some((space) => space.id === projectSpaces[key])
    ? projectSpaces[key]!
    : null;
  const ruleSpace = spaces.find((space) => space.id === zemRuleSpace(project, spaces)) ?? null;
  const shown = spaces.find((space) => space.id === explicit) ?? ruleSpace;
  const hidden = hiddenProjects.includes(key);
  return (
    <li
      data-zem-project={project.title}
      className={cn("flex h-9 items-center gap-2 px-3", hidden && "opacity-56")}
    >
      <span className="min-w-0 flex-1 truncate text-sm">{project.title}</span>
      <Select
        value={explicit ?? AUTO}
        onValueChange={(value) => {
          const next = { ...projectSpaces };
          if (value === AUTO || typeof value !== "string") delete next[key];
          else next[key] = value;
          update({ projectSpaces: next });
        }}
      >
        <SelectTrigger size="xs" className="w-36 min-w-0" aria-label={`Space for ${project.title}`}>
          <SelectValue>
            {shown ? <SpaceLabel space={shown} muted={explicit === null} /> : "No space"}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup align="end" alignItemWithTrigger={false}>
          <SelectItem value={AUTO}>
            <span className="text-muted-foreground">
              Follow rules{ruleSpace ? ` (${ruleSpace.name})` : ""}
            </span>
          </SelectItem>
          {spaces.map((space) => (
            <SelectItem key={space.id} value={space.id}>
              <SpaceLabel space={space} />
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Button
        type="button"
        variant="ghost-muted"
        size="icon-xs"
        aria-label={hidden ? `Show ${project.title}` : `Hide ${project.title}`}
        aria-pressed={hidden}
        onClick={() =>
          update({
            hiddenProjects: hidden
              ? hiddenProjects.filter((item) => item !== key)
              : [...hiddenProjects, key],
          })
        }
      >
        {hidden ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
      </Button>
    </li>
  );
}

function ProjectsRow(props: { spaces: readonly ZemSpace[]; projects: readonly Project[] }) {
  const { spaces, projects } = props;
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const hiddenProjects = useZemStore((state) => state.hiddenProjects);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const needle = query.trim().toLowerCase();
  const pinned = (project: Project) => {
    const key = zemProjectKey(project);
    return spaces.some((space) => space.id === projectSpaces[key]) || hiddenProjects.includes(key);
  };
  const matching = needle
    ? projects.filter((project) => project.title.toLowerCase().includes(needle))
    : projects;
  const byHand = needle ? matching : matching.filter(pinned);
  const auto = needle ? [] : matching.filter((project) => !pinned(project));
  return (
    <SettingsRow
      id="zem-space-projects"
      devicePreference
      title="Projects"
      description="Projects follow the rules above unless you pick a space. The eye hides a project from the sidebar."
      control={
        <Input
          size="sm"
          type="search"
          aria-label="Search projects"
          placeholder="Search projects"
          className="w-44"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      }
    >
      <div
        className="mt-3 overflow-hidden rounded-lg border border-border"
        data-zem="space-projects"
      >
        {byHand.length > 0 ? (
          <ul className="divide-y divide-border/60">
            {byHand.map((project) => (
              <ProjectLine key={zemProjectKey(project)} project={project} spaces={spaces} />
            ))}
          </ul>
        ) : null}
        {needle && matching.length === 0 ? (
          <p className="px-3 py-2.5 text-sm text-muted-foreground">No project matches.</p>
        ) : null}
        {auto.length > 0 ? (
          <>
            <button
              type="button"
              aria-expanded={open}
              data-zem="space-projects-auto"
              className={cn(
                "flex h-9 w-full items-center gap-2 px-3 text-start text-sm text-muted-foreground outline-none hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                byHand.length > 0 && "border-t border-border/60",
              )}
              onClick={() => setOpen((value) => !value)}
            >
              <ChevronRightIcon
                aria-hidden
                className={cn("size-3.5 transition-transform", open && "rotate-90")}
              />
              {auto.length} project{auto.length === 1 ? "" : "s"} follow the rules
            </button>
            {open ? (
              <ul className="divide-y divide-border/60 border-t border-border/60 bg-muted/20">
                {auto.map((project) => (
                  <ProjectLine key={zemProjectKey(project)} project={project} spaces={spaces} />
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </div>
    </SettingsRow>
  );
}

/** The Spaces section. Renders nothing while the Spaces flag is off. */
export function ZemSpacesSettings() {
  const on = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const projectSpaces = useZemStore((state) => state.projectSpaces);
  const projects = useProjects().filter((project) => !project.archivedAt);
  const [editing, setEditing] = useState<ZemSpaceEditing | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!on) return null;
  const perSpace: Record<string, number> = {};
  for (const project of projects) {
    const explicit = projectSpaces[zemProjectKey(project)];
    const id = spaces.some((space) => space.id === explicit)
      ? explicit!
      : zemRuleSpace(project, spaces);
    if (id) perSpace[id] = (perSpace[id] ?? 0) + 1;
  }
  const openEditor = (target: HTMLElement, next: ZemSpaceEditing) => {
    setAnchor(target);
    setEditing(next);
  };
  return (
    <SettingsSection
      id="zem-spaces"
      title="Spaces"
      data-zem="spaces-settings"
      description="Arc-style spaces in the sidebar. The first space with no rules catches everything else."
      headerAction={
        <Button
          type="button"
          variant="outline"
          size="xs"
          data-zem="settings-space-add"
          disabled={spaces.length >= 9}
          onClick={(event) =>
            openEditor(event.currentTarget, { id: null, draft: zemNewDraft(spaces) })
          }
        >
          <PlusIcon aria-hidden />
          New space
        </Button>
      }
    >
      {spaces.map((space, index) => (
        <SpaceRow
          key={space.id}
          space={space}
          index={index}
          count={spaces.length}
          projects={perSpace[space.id] ?? 0}
          onEdit={(target) =>
            openEditor(target, {
              id: space.id,
              draft: { name: space.name, icon: space.icon, color: space.color },
            })
          }
        />
      ))}
      <ProjectsRow spaces={spaces} projects={projects} />
      <ZemSpaceEditorPopover
        editing={editing}
        anchor={anchor}
        side="bottom"
        onChange={setEditing}
      />
    </SettingsSection>
  );
}
