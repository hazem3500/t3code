/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/** Settings search entries for Oz Lab, so "oz lab" or a flag name jumps to its row in Labs. */
import type { SettingsSearchItem } from "../components/settings/settingsSearch";

const LABS = "/settings/labs" as const;

export const ZEM_SEARCH_ITEMS = [
  {
    id: "zem-lab",
    title: "Oz Lab",
    to: LABS,
    searchTerms: ["oz lab beta personal features fork"],
  },
  {
    id: "zem-projectLogos",
    title: "Project logos",
    to: LABS,
    searchTerms: ["oz lab beta project logo icon favicon board"],
  },
  {
    id: "zem-projectTint",
    title: "Work / personal tint",
    to: LABS,
    searchTerms: ["oz lab beta work personal color project"],
  },
  {
    id: "zem-sidebarFilter",
    title: "Sidebar filter",
    to: LABS,
    searchTerms: ["oz lab beta hide projects filter presets"],
  },
  {
    id: "zem-workdayGuard",
    title: "Day-off guard",
    to: LABS,
    searchTerms: ["oz lab beta weekend work hours warning"],
  },
  {
    id: "zem-boardPanel",
    title: "Thread overview",
    to: LABS,
    searchTerms: ["oz lab beta overview board side panel status decisions"],
  },
  {
    id: "zem-originChip",
    title: "Thread origin",
    to: LABS,
    searchTerms: ["oz lab beta started by source chip"],
  },
  {
    id: "zem-pingButtons",
    title: "Ping and Board buttons",
    to: LABS,
    searchTerms: ["oz lab beta notify ping done"],
  },
  {
    id: "zem-imagePreviews",
    title: "Image link previews",
    to: LABS,
    searchTerms: ["oz lab beta images inline preview"],
  },
  {
    id: "zem-costHints",
    title: "Token and cost hints",
    to: LABS,
    searchTerms: ["oz lab beta tokens price usage"],
  },
  {
    id: "zem-threadTabs",
    title: "Thread tabs",
    to: LABS,
    searchTerms: ["oz lab beta tabs open threads"],
  },
  {
    id: "zem-jumpPalette",
    title: "Jump palette",
    to: LABS,
    searchTerms: ["oz lab beta quick switch command palette"],
  },
  {
    id: "zem-threadLabels",
    title: "Thread labels",
    to: LABS,
    searchTerms: ["oz lab beta tags labels colors"],
  },
  {
    id: "zem-projects",
    title: "Projects: Work, Personal, hidden",
    to: LABS,
    searchTerms: ["oz lab work personal patterns groups"],
  },
  {
    id: "zem-more",
    title: "Oz Lab options",
    to: LABS,
    searchTerms: ["oz lab board url prices work hours"],
  },
  {
    id: "zem-kanban",
    title: "Kanban",
    to: LABS,
    searchTerms: ["oz lab beta kanban board columns threads working review done"],
  },
  {
    id: "zem-fleetCanvas",
    title: "Fleet canvas",
    to: LABS,
    searchTerms: ["oz lab beta fleet canvas machines threads needs input quota cpu"],
  },
  {
    id: "zem-spaces",
    title: "Spaces",
    to: LABS,
    searchTerms: ["oz lab beta spaces arc work personal pins pinned accent sidebar switch"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
