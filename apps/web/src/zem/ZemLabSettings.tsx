/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
import { useState, type ReactNode } from "react";

import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Kbd, KbdGroup } from "../components/ui/kbd";
import { Switch } from "../components/ui/switch";
import { isMacPlatform } from "../lib/utils";
import { ZemSpacesSettings } from "./ZemSpacesSettings";
import { useProjects } from "../state/entities";
import { useEnvironments } from "../state/environments";
import { zemOmb } from "./omb";
import { mostCommonOwners } from "./upstream";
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

interface FlagCopy {
  readonly flag: ZemFlag;
  readonly title: string;
  readonly description: string;
  /** Keys as [mac, other]; shown as key chips next to the switch on wide screens. */
  readonly keys?: readonly [readonly string[], readonly string[]];
}

interface FlagGroup {
  readonly id: string;
  readonly title: string;
  readonly flags: readonly FlagCopy[];
}

// One line each. Credits for where ideas came from live in docs/zem/README.md, not here.
const FLAG_GROUPS: readonly FlagGroup[] = [
  {
    id: "zem-lab",
    title: "Oz Lab",
    flags: [
      {
        flag: "threadTabs",
        title: "Thread tabs",
        description: "Tabs above the chat. Cmd or Ctrl+click a thread to open one.",
        keys: [
          ["⌘", "⌥", "←→"],
          ["Ctrl", "Alt", "←→"],
        ],
      },
      {
        flag: "jumpPalette",
        title: "Jump palette",
        description: "Type a few letters to jump to any recent thread.",
        keys: [
          ["⌘", "⌥", "J"],
          ["Ctrl", "Alt", "J"],
        ],
      },
      {
        flag: "threadLabels",
        title: "Labels",
        description: "Tag threads, then show one tag at a time in the sidebar.",
      },
      {
        flag: "originChip",
        title: "Who started it",
        description: "Shows the bot or thread that started a thread, with its Board card.",
      },
      {
        flag: "pingButtons",
        title: "Ping and Board buttons",
        description: "One tap asks the agent to ping you when done, or to use the Board.",
      },
      {
        flag: "imagePreviews",
        title: "Image previews",
        description: "Thumbnails under image links in messages.",
      },
      {
        flag: "costHints",
        title: "Token and cost hints",
        description: "Token totals per thread, and a cost when prices are set below.",
      },
      {
        flag: "hideUpstream",
        title: "Hide fork upstreams",
        description:
          "Issues and Pull requests skip the parent repo of a fork, with a Show upstream switch on each page.",
      },
    ],
  },
  {
    id: "zem-lab-sidebar",
    title: "Sidebar and spaces",
    flags: [
      {
        flag: "threadPulse",
        title: "Status sidebar",
        description: "One calm list: what needs you, what’s running and what’s done.",
      },
      {
        flag: "stuckThreads",
        title: "Show stuck threads",
        description:
          "Threads that stopped with work left (a failed run, an unkept promise, a dead wait) get a Stuck group with a Continue button.",
      },
      {
        flag: "spaces",
        title: "Spaces",
        description: "Arc-style spaces, each with its own projects, colour and icon.",
        keys: [
          ["⌃", "1–9"],
          ["Alt", "Shift", "1–9"],
        ],
      },
      {
        flag: "projectLogos",
        title: "Project logos",
        description: "Each project shows its own logo, the same one the Board uses.",
      },
      {
        flag: "projectTint",
        title: "Work and Personal tint",
        description: "A blue stripe on Work threads and a green one on Personal.",
      },
      {
        flag: "sidebarFilter",
        title: "Sidebar filter",
        description: "Switch the sidebar between All, Work and Personal.",
      },
      {
        flag: "workdayGuard",
        title: "Day-off guard",
        description: "On your days off, Work threads ask before sending.",
      },
    ],
  },
  {
    id: "zem-lab-panels",
    title: "Panels",
    flags: [
      {
        flag: "boardPanel",
        title: "Thread overview",
        description: "Status, decisions, PRs and workers in a side tab.",
        keys: [
          ["⌘", "⇧", "B"],
          ["Ctrl", "Shift", "B"],
        ],
      },
      {
        flag: "kanban",
        title: "Kanban",
        description:
          "Your threads in columns by state. Arrow keys move between cards, Enter opens one.",
        keys: [
          ["⌘", "⌥", "K"],
          ["Ctrl", "Alt", "K"],
        ],
      },
      {
        flag: "kanbanBacklog",
        title: "Kanban backlog",
        description: "A Backlog column with Board cards nobody has started, and Start on each.",
      },
      {
        flag: "kanbanPr",
        title: "Pull requests on cards",
        description: "Checks, review and size on each card. Tap to read the PR beside its thread.",
      },
      {
        flag: "chiefOfStaff",
        title: "Ask Chief of Staff",
        description: "Ask Chief of Staff about the thread from a side tab. Pair it below.",
      },
    ],
  },
];

function Keys({ keys }: { keys: FlagCopy["keys"] }) {
  if (!keys) return null;
  const parts = isMacPlatform(navigator.platform) ? keys[0] : keys[1];
  return (
    <KbdGroup className="hidden sm:inline-flex" data-zem="lab-keys">
      {parts.map((part) => (
        <Kbd key={part}>{part}</Kbd>
      ))}
    </KbdGroup>
  );
}

function FlagRows({ flags: copy }: { flags: readonly FlagCopy[] }) {
  const flags = useZemStore((state) => state.flags);
  const setFlag = useZemStore((state) => state.setFlag);
  return (
    <>
      {copy.map(({ flag, title, description, keys }) => (
        <SettingsRow
          key={flag}
          id={`zem-${flag}`}
          data-zem-flag={flag}
          title={title}
          description={description}
          devicePreference
          control={
            <div className="flex items-center gap-3">
              <Keys keys={keys} />
              <Switch
                checked={flags[flag]}
                onCheckedChange={(checked) => setFlag(flag, Boolean(checked))}
                aria-label={title}
              />
            </div>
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

function GithubAccountsRow() {
  const accounts = useZemStore((state) => state.githubAccounts);
  const update = useZemStore((state) => state.update);
  const projects = useProjects();
  const auto = mostCommonOwners(projects).join(", ");
  return (
    <SettingsRow
      id="zem-github-accounts"
      title="My GitHub accounts"
      devicePreference
      description="Repos owned by these accounts are yours. Others count as upstream and are hidden above. Orgs matching the work patterns stay visible."
    >
      <div className="mt-3">
        <input
          aria-label="My GitHub accounts"
          className={`${inputClass} w-full`}
          placeholder={auto === "" ? "for example: my-login, my-org" : `Auto: ${auto}`}
          value={accounts}
          onChange={(event) => update({ githubAccounts: event.target.value })}
        />
      </div>
    </SettingsRow>
  );
}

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
                      <Switch
                        aria-label={`Show ${project.title}`}
                        checked={!hidden}
                        onCheckedChange={(checked) =>
                          state.update({
                            hiddenProjects: checked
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
    <SettingsRow id="zem-more" title="Days off, Board and prices" devicePreference>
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
                  className={`h-7 rounded-md border px-2 text-xs ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`}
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
      <Button
        variant="outline"
        size="sm"
        className="mt-3"
        title="Projects, presets, tabs, labels, spaces and pins stay as they are."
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
            projectSpaces,
            threadSpaces,
            pinsMigrated,
            spacesIntroduced,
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
            projectSpaces,
            threadSpaces,
            pinsMigrated,
            spacesIntroduced,
          });
        }}
      >
        Reset these options
      </Button>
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
        ? bridge.overridden
          ? "The saved address isn't answering. Clear it to search automatically."
          : "The OpenMausBot bridge isn't answering right now."
        : bridge.health?.paired
          ? `Paired through ${bridge.base}.`
          : `Found ${bridge.base}, not paired yet.`;
  return (
    <SettingsRow
      id="zem-cos"
      title="Chief of Staff pairing"
      devicePreference
      description="One pairing on the Oz Lab server, shared by every device. Nothing secret is kept here."
    >
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field
          label="Oz Lab server"
          hint="Optional. Leave empty to find it automatically (oz-box first)."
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
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !bridge.base || code.trim() === ""}
              onClick={() => void run(() => zemOmb.pair(bridge.base ?? "", code.trim()), "Paired.")}
            >
              Pair
            </Button>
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

export function ZemLabSettings() {
  const spaces = useZemFlag("spaces");
  const [threads, sidebar, panels] = FLAG_GROUPS;
  return (
    <div data-zem="lab-settings" className="contents">
      <SettingsSection
        id={threads!.id}
        title={threads!.title}
        description="Personal add-ons. Each starts off and is saved on this device."
      >
        <FlagRows flags={threads!.flags} />
        <GithubAccountsRow />
      </SettingsSection>
      <SettingsSection id={sidebar!.id} title={sidebar!.title}>
        <FlagRows flags={sidebar!.flags} />
        {spaces ? null : <ProjectsRow />}
      </SettingsSection>
      <SettingsSection id={panels!.id} title={panels!.title}>
        <FlagRows flags={panels!.flags} />
        <ChiefOfStaffRow />
      </SettingsSection>
      <SettingsSection id="zem-lab-options" title="Options">
        <MoreRow />
      </SettingsSection>
      <ZemSpacesSettings />
    </div>
  );
}
