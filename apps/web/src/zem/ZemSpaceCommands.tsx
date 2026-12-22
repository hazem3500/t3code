/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab spaces in the command palette and in Settings → Keyboard. Both list the space shortcuts,
 * which never clash with T3's own: ⌘1–⌘9 stay the pinned-thread jumps.
 */
import { ArrowLeftRightIcon, LayoutGridIcon, PlusIcon } from "lucide-react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Kbd, KbdGroup } from "../components/ui/kbd";
import { ZEM_ALL_SPACE } from "./spaces";
import { useZemFlag, useZemStore } from "./store";
import { ZemSpaceIconView, zemSpaceKeys, zemStepActiveSpace, zemSwitchSpace } from "./ZemSpaces";

const keyHint = (label: string) => <Kbd>{label}</Kbd>;

/** Palette actions: go to each space and All, next / previous, and a new space. */
export function useZemSpacePaletteItems(): CommandPaletteActionItem[] {
  const on = useZemFlag("spaces");
  const spaces = useZemStore((state) => state.spaces);
  const tabsOn = useZemFlag("threadTabs");
  if (!on) return [];
  const keys = zemSpaceKeys(tabsOn);
  return [
    ...spaces.map((space, index): CommandPaletteActionItem => ({
      kind: "action",
      value: `action:zem-space:${space.id}`,
      searchTerms: ["space", "switch space", space.name.toLowerCase()],
      title: `Go to space: ${space.name}`,
      icon: <ZemSpaceIconView icon={space.icon} className={ITEM_ICON_CLASS} />,
      ...(index < 9 ? { titleTrailingContent: keyHint(keys.jump(index + 1)) } : {}),
      run: async () => zemSwitchSpace(space.id),
    })),
    {
      kind: "action",
      value: "action:zem-space:all",
      searchTerms: ["space", "all spaces", "every space"],
      title: "Go to All spaces",
      icon: <LayoutGridIcon className={ITEM_ICON_CLASS} />,
      titleTrailingContent: keyHint(keys.jump(0)),
      run: async () => zemSwitchSpace(ZEM_ALL_SPACE),
    },
    {
      kind: "action",
      value: "action:zem-space:next",
      searchTerms: ["space", "next space"],
      title: "Next space",
      icon: <ArrowLeftRightIcon className={ITEM_ICON_CLASS} />,
      titleTrailingContent: keyHint(keys.next),
      run: async () => zemStepActiveSpace(1),
    },
    {
      kind: "action",
      value: "action:zem-space:previous",
      searchTerms: ["space", "previous space"],
      title: "Previous space",
      icon: <ArrowLeftRightIcon className={ITEM_ICON_CLASS} />,
      titleTrailingContent: keyHint(keys.previous),
      run: async () => zemStepActiveSpace(-1),
    },
    {
      kind: "action",
      value: "action:zem-space:new",
      searchTerms: ["space", "new space", "create space", "add space"],
      title: "New space…",
      icon: <PlusIcon className={ITEM_ICON_CLASS} />,
      run: async () => {
        document.querySelector<HTMLButtonElement>('[data-zem="space-add"]')?.click();
      },
    },
  ];
}

/** Read-only list of the space shortcuts at the foot of Settings → Keyboard. */
export function ZemSpaceKeybindings() {
  const on = useZemFlag("spaces");
  const tabsOn = useZemFlag("threadTabs");
  if (!on) return null;
  const keys = zemSpaceKeys(tabsOn);
  const rows: Array<{ title: string; description: string; keys: string[] }> = [
    {
      title: "Go to space 1–9",
      description: "Spaces in switcher order. ⌘1–⌘9 stay the pinned-thread jumps.",
      keys: [keys.jump(1), "…", keys.jump(9)],
    },
    { title: "Go to All spaces", description: "Every space at once.", keys: [keys.jump(0)] },
    {
      title: "Next / previous space",
      description: "Also a sideways two-finger swipe over the sidebar.",
      keys: [keys.previous, keys.next],
    },
    {
      title: "Cycle spaces",
      description: "Works in the desktop app; browsers keep Ctrl+Tab for their own tabs.",
      keys: [keys.cycle, keys.cycleBack],
    },
  ];
  return (
    <SettingsSection id="zem-space-keys" title="Oz Lab spaces">
      {rows.map((row) => (
        <SettingsRow
          key={row.title}
          title={row.title}
          description={row.description}
          devicePreference
          control={
            <KbdGroup>
              {row.keys.map((key) =>
                key === "…" ? (
                  <span key={key} className="text-xs text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Kbd key={key}>{key}</Kbd>
                ),
              )}
            </KbdGroup>
          }
        />
      ))}
    </SettingsSection>
  );
}
