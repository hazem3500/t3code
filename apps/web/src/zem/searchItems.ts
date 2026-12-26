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
    id: "zem-calmThread",
    title: "Calm thread",
    to: LABS,
    searchTerms: ["oz lab beta fold worked commands files answer summary"],
  },
  {
    id: "zem-threadTabs",
    title: "Thread tabs",
    to: LABS,
    searchTerms: ["oz lab beta tabs open threads"],
  },
  {
    id: "zem-more",
    title: "Oz Lab options",
    to: LABS,
    searchTerms: ["oz lab board url days off work hours"],
  },
  {
    id: "zem-spaces",
    title: "Spaces",
    to: LABS,
    searchTerms: ["oz lab beta spaces arc work personal pins pinned accent sidebar switch"],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
