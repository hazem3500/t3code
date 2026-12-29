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
import { mostCommonOwners } from "./upstream";
import { zemOmb } from "./omb";
import { useZemOmbBridge } from "./ZemCos";
import { ZEM_DEFAULTS, useZemFlag, useZemStore, type ZemFlag } from "./store";

interface FlagCopy {
  readonly flag: ZemFlag;
  readonly title: string;
  readonly description: string;
  /** Keys as [mac, other]; shown as key chips next to the switch on wide screens. */
  readonly keys?: readonly [readonly string[], readonly string[]];
}

// One line each. Credits for where ideas came from live in docs/zem/README.md, not here.
const FLAGS: readonly FlagCopy[] = [
  {
    flag: "stage",
    title: "Stage",
    description: "The Oz Lab look: one calm design across T3, the team's faces and their chat.",
  },
  {
    flag: "threadPulse",
    title: "Status sidebar",
    description: "Now on top, the rest folded into quiet lines and Later.",
  },
  {
    flag: "stuckThreads",
    title: "Stuck threads",
    description: "A Stuck line for failed or abandoned threads.",
  },
  {
    flag: "spaces",
    title: "Spaces",
    description: "Arc-style spaces for your projects.",
    keys: [
      ["⌃", "1–9"],
      ["Alt", "Shift", "1–9"],
    ],
  },
  {
    flag: "calmThread",
    title: "Calm thread",
    description: "A finished turn folds what the agent did into one line above its answer.",
  },
  {
    flag: "threadTabs",
    title: "Thread tabs",
    description: "Tabs above the chat.",
    keys: [
      ["⌘", "⌥", "←→"],
      ["Ctrl", "Alt", "←→"],
    ],
  },
  {
    flag: "projectLogos",
    title: "Project logos",
    description: "Each project shows its own logo.",
  },
  {
    flag: "sideView",
    title: "Side view",
    description:
      "The latest picture or preview beside a thread, one sentence on what is happening, and the one thing to do next.",
    keys: [
      ["⌘", "⇧", "B"],
      ["Ctrl", "Shift", "B"],
    ],
  },
  {
    flag: "designMode",
    title: "Design mode",
    description: "Point at the live preview and tell the agent what to change.",
    keys: [
      ["⌘", "⇧", "D"],
      ["Ctrl", "Shift", "D"],
    ],
  },
  {
    flag: "workdayGuard",
    title: "Day-off guard",
    description: "Guarded spaces ask before sending on days off.",
  },
  {
    flag: "hideUpstream",
    title: "Hide fork upstreams",
    description: "Issues and Pull requests skip repos you don’t own, with a Show upstream switch.",
  },
  {
    flag: "chiefOfStaff",
    title: "Chief of Staff",
    description: "Ask about the thread from a side tab.",
  },
  {
    flag: "cosChat",
    title: "Chief of Staff chat",
    description:
      "A button on every screen that opens your real Chief of Staff conversation, with pictures and files. Needs the pairing below.",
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

function FlagRows() {
  const flags = useZemStore((state) => state.flags);
  const setFlag = useZemStore((state) => state.setFlag);
  return (
    <>
      {FLAGS.map(({ flag, title, description, keys }) => (
        <div
          key={flag}
          id={`zem-${flag}`}
          data-zem-flag={flag}
          className="flex items-center gap-3 border-t border-border/60 px-4 py-2.5 first:border-t-0"
        >
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-medium text-foreground">{title}</h3>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
          <Keys keys={keys} />
          <Switch
            checked={flags[flag]}
            onCheckedChange={(checked) => setFlag(flag, Boolean(checked))}
            aria-label={title}
          />
        </div>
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

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function GithubAccountsRow() {
  const accounts = useZemStore((state) => state.githubAccounts);
  const update = useZemStore((state) => state.update);
  const auto = mostCommonOwners(useProjects()).join(", ");
  return (
    <SettingsRow
      id="zem-github-accounts"
      title="My GitHub accounts"
      devicePreference
      description="Repos owned by these accounts are yours, and an org you work in goes here too. Others count as upstream."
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

function MoreRow() {
  const state = useZemStore();
  return (
    <SettingsRow id="zem-more" title="Days off and Board" devicePreference>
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
          hint="Card links to this address show in a thread's side view and open in the Board. Leave empty to hide them."
        >
          <input
            className={inputClass}
            placeholder="https://"
            value={state.boardUrl}
            onChange={(event) => state.update({ boardUrl: event.target.value })}
          />
        </Field>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="mt-3"
        title="Tabs, spaces and pins stay as they are."
        onClick={() => {
          const {
            tabs,
            hiddenProjects,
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
            hiddenProjects,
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
  const tabOn = useZemFlag("chiefOfStaff");
  const chatOn = useZemFlag("cosChat");
  const enabled = tabOn || chatOn;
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
  return (
    <div data-zem="lab-settings" className="contents">
      <SettingsSection
        id="zem-lab"
        title="Oz Lab"
        description="Personal add-ons, saved on this device."
      >
        <FlagRows />
      </SettingsSection>
      <details data-zem="lab-more" className="contents">
        <summary className="cursor-pointer px-1 py-2 text-sm text-muted-foreground">
          More: days off, Board, pairing, spaces
        </summary>
        <SettingsSection id="zem-lab-options" title="Options">
          <MoreRow />
          <GithubAccountsRow />
          <ChiefOfStaffRow />
        </SettingsSection>
        <ZemSpacesSettings />
      </details>
    </div>
  );
}
