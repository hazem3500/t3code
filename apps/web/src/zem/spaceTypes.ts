/** Oz Lab spaces: the shapes and defaults, kept apart so the store can import them. */
export const ZEM_SPACE_COLORS = ["purple", "teal", "blue", "amber", "rose", "green"] as const;
export type ZemSpaceColor = (typeof ZEM_SPACE_COLORS)[number];

export const ZEM_SPACE_ICONS = [
  "briefcase",
  "leaf",
  "home",
  "code",
  "sparkles",
  "flask",
  "book",
] as const;
export type ZemSpaceIcon = (typeof ZEM_SPACE_ICONS)[number];

export interface ZemSpace {
  readonly id: string;
  readonly name: string;
  readonly icon: ZemSpaceIcon;
  readonly color: ZemSpaceColor;
  /** "work" or "personal" follow the Projects grouping; any other text is the space's own patterns. */
  readonly match: string;
}

export const ZEM_DEFAULT_SPACES: readonly ZemSpace[] = [
  { id: "work", name: "Work", icon: "briefcase", color: "purple", match: "work" },
  { id: "personal", name: "Personal", icon: "leaf", color: "teal", match: "personal" },
];

export type ZemPins = Readonly<Record<string, readonly string[]>>;
