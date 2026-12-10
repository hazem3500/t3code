/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { useState, type ReactNode } from "react";

import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Switch } from "../components/ui/switch";
import { ZemSpaceGlyph } from "./ZemSpaces";
import {
  ZEM_DEFAULT_SPACES,
  ZEM_SPACE_COLORS,
  ZEM_SPACE_ICONS,
  type ZemSpace,
  type ZemSpaceColor,
  type ZemSpaceIcon,
} from "./spaceTypes";
import { useProjects } from "../state/entities";
import { useEnvironments } from "../state/environments";
import { zemOmb } from "./omb";
import { useZemOmbBridge } from "./ZemCos";
import {
  ZEM_DEFAULTS,
  useZemFlag,
  useZemStore,
  zemProjectGroup,
  zemProjectKey,
  type ZemFlag,
  type ZemGroup,
} from "./store";

const FLAG_COPY: ReadonlyArray<{ flag: ZemFlag; title: string; description: string }> = [
  {
    flag: "projectTint",
    title: "Work / personal tint",
    description:
      "Colour stripe on sidebar threads (blue for Work, green for Personal) and a Work chip in the thread strip. Work is decided by the projects below.",
  },
  {
    flag: "sidebarFilter",
    title: "Sidebar filter",
    description:
      "All / Work / Personal switch above the thread list, per-project hide, and saved presets.",
  },
  {
    flag: "workdayGuard",
    title: "Day-off guard",
    description: "On your days off, Work threads show a banner and ask before a message is sent.",
  },
  {
    flag: "boardPanel",
    title: "Thread overview",
    description:
      "An Overview tab on the right: status, decisions, PRs, workers and changes for the thread. Toggle with Mod+Shift+B.",
  },
  {
    flag: "originChip",
    title: "Thread origin",
    description:
      "Shows who started a thread (a bot, another thread, an agent over MCP) and links its Board card when the first message has one.",
  },
  {
    flag: "pingButtons",
    title: "Ping and Board buttons",
    description:
      "One click adds a line to your next message asking the agent to ping you when done, or to use the Board for decisions.",
  },
  {
    flag: "imagePreviews",
    title: "Image link previews",
    description:
      "Image links in messages (screenshots, mockups, GitHub attachments) show a thumbnail. PR links already get upstream's preview card.",
  },
  {
    flag: "costHints",
    title: "Token and cost hints",
    description:
      "Token totals for the thread from the turns that report usage, with a $ estimate when prices are set below.",
  },
  {
    flag: "threadTabs",
    title: "Thread tabs",
    description:
      "Tab bar above the chat. Ctrl/Cmd+click a sidebar thread to open it in a tab. Mod+Alt+←/→ or 1–9 switches, Mod+Alt+W closes, drag to reorder.",
  },
  {
    flag: "jumpPalette",
    title: "Jump palette",
    description:
      "Mod+Alt+J opens a quick switcher: recent threads first, type to match titles, projects, branches or labels, Enter to open. Idea from Orca's jump palette.",
  },
  {
    flag: "threadLabels",
    title: "Thread labels",
    description:
      "Add your own labels to a thread from the thread strip, then show one label at a time in the sidebar. Idea from Amp's thread labels.",
  },
  {
    flag: "kanban",
    title: "Kanban",
    description:
      "Your threads in columns by state: working, waiting on you, in review, done. Follows the All / Work / Personal space. Open it from the sidebar or Mod+Alt+K. A view only: decisions stay on the Board. Idea from t3kanban.",
  },
  {
    flag: "chiefOfStaff",
    title: "Ask Chief of Staff",
    description:
      'A right-panel tab ("+" menu) that asks your OpenMausBot Chief of Staff about the thread, with its title, branch, PR and recent messages. Pair below first.',
  },
  {
    flag: "spaces",
    title: "Spaces",
    description:
      "Arc-style spaces: icons at the foot of the sidebar replace the All / Work / Personal switch and the title-bar tabs. Each space has its own pins (⌘1–⌘9), accent and sidebar tint, and a badge when threads there wait on you. Switch with a click, a sideways swipe over the sidebar, or Ctrl+1/2 (Alt+1/2 off Mac); Ctrl+0 shows every project.",
  },
];

function FlagRows() {
  const flags = useZemStore((state) => state.flags);
  const setFlag = useZemStore((state) => state.setFlag);
  return (
    <>
      {FLAG_COPY.map(({ flag, title, description }) => (
        <SettingsRow
          key={flag}
          id={`zem-${flag}`}
          data-zem-flag={flag}
          title={title}
          description={description}
          devicePreference
          control={
            <Switch
              checked={flags[flag]}
              onCheckedChange={(checked) => setFlag(flag, Boolean(checked))}
              aria-label={title}
            />
          }
        />
      ))}
    </>
  );
}

function Field(props: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-foreground">{props.label}</span>
      {props.children}
      {props.hint ? <span className="text-muted-foreground">{props.hint}</span> : null}
    </label>
  );
}

const inputClass =
  "h-8 rounded-md border border-border bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function ProjectsRow() {
  const projects = useProjects().filter((project) => !project.archivedAt);
  const state = useZemStore();
  const [presetName, setPresetName] = useState("");
  return (
    <SettingsRow
      id="zem-projects"
      title="Projects: Work, Personal, hidden"
      devicePreference
      description="Used by the tint, the sidebar filter and the day-off guard. Auto uses the patterns."
    >
      <div className="mt-3 flex flex-col gap-3">
        <Field
          label="Work patterns"
          hint="Comma or newline separated. A project whose folder, repo or title contains one counts as Work."
        >
          <textarea
            aria-label="Work patterns"
            className={`${inputClass} h-16 py-1`}
            placeholder="for example: ~/work/company, my-org/"
            value={state.workPatterns}
            onChange={(event) => state.update({ workPatterns: event.target.value })}
          />
        </Field>
        <div className="overflow-hidden rounded-md border border-border">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th className="px-2 py-1 text-start font-medium">Project</th>
                <th className="px-2 py-1 text-start font-medium">Group</th>
                <th className="px-2 py-1 text-center font-medium">Show</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((project) => {
                const key = zemProjectKey(project);
                const explicit = state.projectGroups[key];
                const resolved = zemProjectGroup(project, state);
                const hidden = state.hiddenProjects.includes(key);
                return (
                  <tr
                    key={key}
                    data-zem-project={project.title}
                    className="border-t border-border/60"
                  >
                    <td className="max-w-0 truncate px-2 py-1">{project.title}</td>
                    <td className="px-2 py-1">
                      <select
                        aria-label={`Group for ${project.title}`}
                        className="h-6 rounded border border-border bg-transparent px-1"
                        value={explicit ?? "auto"}
                        onChange={(event) => {
                          const value = event.target.value;
                          const next = { ...state.projectGroups };
                          if (value === "auto") delete next[key];
                          else next[key] = value as ZemGroup;
                          state.update({ projectGroups: next });
                        }}
                      >
                        <option value="auto">
                          Auto ({resolved === "work" ? "Work" : "Personal"})
                        </option>
                        <option value="work">Work</option>
                        <option value="personal">Personal</option>
                      </select>
                    </td>
                    <td className="px-2 py-1 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Show ${project.title}`}
                        checked={!hidden}
                        onChange={(event) =>
                          state.update({
                            hiddenProjects: event.target.checked
                              ? state.hiddenProjects.filter((item) => item !== key)
                              : [...state.hiddenProjects, key],
                          })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Save the current filter as a preset">
            <input
              className={inputClass}
              placeholder="Preset name"
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
            />
          </Field>
          <button
            type="button"
            className="h-8 rounded-md border border-border px-3 text-sm hover:bg-accent disabled:opacity-50"
            disabled={presetName.trim().length === 0}
            onClick={() => {
              const name = presetName.trim();
              state.update({
                presets: [
                  ...state.presets.filter((preset) => preset.name !== name),
                  { name, mode: state.filterMode, hidden: [...state.hiddenProjects] },
                ],
              });
              setPresetName("");
            }}
          >
            Save preset
          </button>
          {state.presets.map((preset) => (
            <span
              key={preset.name}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-border px-2 text-xs"
            >
              {preset.name}
              <button
                type="button"
                aria-label={`Delete preset ${preset.name}`}
                className="opacity-60 hover:opacity-100"
                onClick={() =>
                  state.update({
                    presets: state.presets.filter((item) => item.name !== preset.name),
                  })
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
    </SettingsRow>
  );
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function MoreRow() {
  const state = useZemStore();
  const parsePrice = (value: string) => (value.trim() === "" ? null : Number(value));
  return (
    <SettingsRow
      id="zem-more"
      title="Oz Lab options"
      devicePreference
      description="Saved on this device."
    >
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Days off (day-off guard)">
          <div className="flex flex-wrap gap-1">
            {DAY_NAMES.map((name, day) => {
              const on = state.guardDays.includes(day);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  className={`h-7 rounded-md border px-2 text-xs ${on ? "border-warning/60 bg-warning/10" : "border-border"}`}
                  onClick={() =>
                    state.update({
                      guardDays: on
                        ? state.guardDays.filter((item) => item !== day)
                        : [...state.guardDays, day].sort(),
                    })
                  }
                >
                  {name}
                </button>
              );
            })}
          </div>
        </Field>
        <Field label="Time zone for days off">
          <input
            className={inputClass}
            value={state.guardTimeZone}
            onChange={(event) => state.update({ guardTimeZone: event.target.value })}
          />
        </Field>
        <Field
          label="Board URL"
          hint="Card links to this address show in a thread's Overview and open in the Board. Leave empty to hide them."
        >
          <input
            className={inputClass}
            placeholder="https://"
            value={state.boardUrl}
            onChange={(event) => state.update({ boardUrl: event.target.value })}
          />
        </Field>
        <Field label="Heavy thread warning (tokens)">
          <input
            className={inputClass}
            type="number"
            min={0}
            value={state.heavyTokens}
            onChange={(event) => state.update({ heavyTokens: Number(event.target.value) || 0 })}
          />
        </Field>
        <Field label="Input price, $ per 1M tokens" hint="Leave empty for tokens only.">
          <input
            className={inputClass}
            type="number"
            min={0}
            step="0.01"
            value={state.priceInputPerM ?? ""}
            onChange={(event) => state.update({ priceInputPerM: parsePrice(event.target.value) })}
          />
        </Field>
        <Field label="Output price, $ per 1M tokens">
          <input
            className={inputClass}
            type="number"
            min={0}
            step="0.01"
            value={state.priceOutputPerM ?? ""}
            onChange={(event) => state.update({ priceOutputPerM: parsePrice(event.target.value) })}
          />
        </Field>
        <Field label="Ping me text">
          <textarea
            className={`${inputClass} h-16 py-1`}
            value={state.pingText}
            onChange={(event) => state.update({ pingText: event.target.value })}
          />
        </Field>
        <Field label="Ask via Board text">
          <textarea
            className={`${inputClass} h-16 py-1`}
            value={state.boardText}
            onChange={(event) => state.update({ boardText: event.target.value })}
          />
        </Field>
      </div>
      <button
        type="button"
        className="mt-3 h-8 rounded-md border border-border px-3 text-sm hover:bg-accent"
        onClick={() => {
          const {
            tabs,
            projectGroups,
            hiddenProjects,
            presets,
            workPatterns,
            threadLabels,
            spaces,
            activeSpace,
            spacePins,
          } = useZemStore.getState();
          state.update({
            ...ZEM_DEFAULTS,
            tabs,
            projectGroups,
            hiddenProjects,
            presets,
            workPatterns,
            threadLabels,
            spaces,
            activeSpace,
            spacePins,
          });
        }}
      >
        Reset options (keeps projects, presets, tabs, labels, spaces and pins)
      </button>
    </SettingsRow>
  );
}

function ChiefOfStaffRow() {
  const enabled = useZemFlag("chiefOfStaff");
  const saved = useZemStore((state) => state.ombBridgeUrl);
  const update = useZemStore((state) => state.update);
  const { environments } = useEnvironments();
  const bridge = useZemOmbBridge(environments.map((environment) => environment.displayUrl));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  if (!enabled) return null;
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      setMessage(done);
      setCode("");
      bridge.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const status =
    bridge.status === "looking"
      ? "Looking for the Oz Lab server…"
      : bridge.status === "missing"
        ? "No Oz Lab server with the OpenMausBot bridge found. Set its address."
        : bridge.health?.paired
          ? `Paired through ${bridge.base}.`
          : `Found ${bridge.base}, not paired yet.`;
  return (
    <SettingsRow
      id="zem-cos"
      title="Chief of Staff pairing"
      devicePreference
      description="The pairing lives on the Oz Lab server, so every device that uses it shares one pairing. Nothing secret is saved on this device."
    >
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field
          label="Oz Lab server"
          hint="Leave empty to find it on this page's server or your connected machines."
        >
          <input
            className={inputClass}
            placeholder="https://"
            value={saved}
            onChange={(event) => update({ ombBridgeUrl: event.target.value })}
          />
        </Field>
        <Field
          label="Pairing code"
          hint="OpenMausBot → Settings → Devices → Add a phone. Paste the code, then Pair."
        >
          <div className="flex gap-1">
            <input
              className={`${inputClass} min-w-0 flex-1`}
              value={code}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setCode(event.target.value)}
            />
            <button
              type="button"
              className="h-8 rounded-md border border-border px-2 text-xs hover:bg-accent disabled:opacity-50"
              disabled={busy || !bridge.base || code.trim() === ""}
              onClick={() => void run(() => zemOmb.pair(bridge.base ?? "", code.trim()), "Paired.")}
            >
              Pair
            </button>
          </div>
        </Field>
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
        <span data-zem="cos-status" className="min-w-0 flex-1">
          {message ?? status}
        </span>
        <button type="button" className="underline" onClick={bridge.refresh}>
          Check again
        </button>
        {bridge.health?.paired ? (
          <button
            type="button"
            className="underline disabled:opacity-50"
            disabled={busy}
            onClick={() => void run(() => zemOmb.unpair(bridge.base ?? ""), "Unpaired.")}
          >
            Unpair
          </button>
        ) : null}
      </div>
    </SettingsRow>
  );
}

function SpacesRow() {
  const spaces = useZemStore((state) => state.spaces);
  const update = useZemStore((state) => state.update);
  const set = (index: number, patch: Partial<ZemSpace>) =>
    update({
      spaces: spaces.map((space, at) => (at === index ? { ...space, ...patch } : space)),
    });
  const add = () => {
    let n = spaces.length + 1;
    while (spaces.some((space) => space.id === `space-${n}`)) n += 1;
    update({
      spaces: [
        ...spaces,
        {
          id: `space-${n}`,
          name: `Space ${n}`,
          icon: "star",
          color: ZEM_SPACE_COLORS[spaces.length % ZEM_SPACE_COLORS.length]!,
          match: "",
        },
      ],
    });
  };
  return (
    <SettingsRow
      id="zem-space-list"
      title="Spaces: name, icon, colour, projects"
      devicePreference
      description={`"work" or "personal" follows the Projects grouping above; anything else is the space's own comma-separated patterns, matched against folder, repo and title.`}
    >
      <div className="mt-3 flex flex-col gap-2">
        {spaces.map((space, index) => (
          <div
            key={space.id}
            className="flex flex-wrap items-center gap-2"
            data-zem-space-row={space.id}
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border">
              <ZemSpaceGlyph icon={space.icon} className="size-4" />
            </span>
            <input
              aria-label="Space name"
              className={`${inputClass} w-28`}
              value={space.name}
              onChange={(event) => set(index, { name: event.target.value })}
            />
            <select
              aria-label="Space icon"
              className={inputClass}
              value={space.icon}
              onChange={(event) => set(index, { icon: event.target.value as ZemSpaceIcon })}
            >
              {ZEM_SPACE_ICONS.map((icon) => (
                <option key={icon} value={icon}>
                  {icon}
                </option>
              ))}
            </select>
            <select
              aria-label="Space colour"
              className={inputClass}
              value={space.color}
              onChange={(event) => set(index, { color: event.target.value as ZemSpaceColor })}
            >
              {ZEM_SPACE_COLORS.map((color) => (
                <option key={color} value={color}>
                  {color}
                </option>
              ))}
            </select>
            <input
              aria-label="Space projects"
              placeholder="work, personal or patterns"
              className={`${inputClass} min-w-32 flex-1`}
              value={space.match}
              onChange={(event) => set(index, { match: event.target.value })}
            />
            <button
              type="button"
              className="h-8 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
              disabled={spaces.length <= 1}
              onClick={() => update({ spaces: spaces.filter((_, at) => at !== index) })}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex gap-2">
          <button
            type="button"
            className="h-8 rounded-md border border-border px-3 text-xs hover:bg-accent disabled:opacity-40"
            disabled={spaces.length >= 9}
            onClick={add}
          >
            Add space
          </button>
          <button
            type="button"
            className="h-8 rounded-md px-3 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => update({ spaces: ZEM_DEFAULT_SPACES })}
          >
            Reset to Work and Personal
          </button>
        </div>
      </div>
    </SettingsRow>
  );
}

export function ZemLabSettings() {
  return (
    <SettingsSection id="zem-lab" title="Oz Lab" data-zem="lab-settings">
      <FlagRows />
      <ProjectsRow />
      <SpacesRow />
      <MoreRow />
      <ChiefOfStaffRow />
    </SettingsSection>
  );
}
