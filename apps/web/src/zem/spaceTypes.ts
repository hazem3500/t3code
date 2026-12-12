/** Oz Lab spaces: the shapes and defaults, kept apart so the store can import them. */
/** Picker order. Purple stays last: it only exists so older saves keep their colour. */
export const ZEM_SPACE_COLORS = [
  "blue",
  "green",
  "teal",
  "amber",
  "rose",
  "indigo",
  "slate",
  "purple",
] as const;
export type ZemSpaceColor = (typeof ZEM_SPACE_COLORS)[number];

export const ZEM_SPACE_ICONS = [
  "briefcase",
  "leaf",
  "home",
  "code",
  "star",
  "flask",
  "book",
  "rocket",
  "palette",
  "plane",
  "music",
  "server",
] as const;
export type ZemSpaceIcon = (typeof ZEM_SPACE_ICONS)[number];

export interface ZemSpace {
  readonly id: string;
  readonly name: string;
  /** A named icon from ZEM_SPACE_ICONS, or an emoji the person typed. */
  readonly icon: ZemSpaceIcon | (string & {});
  readonly color: ZemSpaceColor;
  /**
   * The space's match rules: comma separated text matched against a project's folder, repo and
   * title. Older saves hold "work" or "personal", which follow the Work / Personal grouping.
   */
  readonly match: string;
  /** Threads here ask before sending on your days off (the day-off guard). */
  readonly guard?: boolean;
}

/** Matched against folder, repo and title; edit it in Settings → Labs → Oz Lab. */
export const ZEM_DEFAULT_WORK_PATTERNS = "toggl";

/**
 * Infra and bot projects: the home server, Kody, the box, n8n, OpenMausBot, bot agent folders,
 * fleet upkeep and deploys. Bot threads land here by their project, so they stop filling Personal.
 */
export const ZEM_INFRA_PATTERNS =
  "oz-home, oz-box, kody, n8n, automate, openmausbot, openbot/, dokploy, deploy, fleet-";

export const ZEM_INFRA_SPACE: ZemSpace = {
  id: "infra",
  name: "Infra & bots",
  icon: "server",
  color: "teal",
  match: ZEM_INFRA_PATTERNS,
};

export const ZEM_DEFAULT_SPACES: readonly ZemSpace[] = [
  {
    id: "work",
    name: "Work",
    icon: "briefcase",
    color: "blue",
    match: ZEM_DEFAULT_WORK_PATTERNS,
    guard: true,
  },
  ZEM_INFRA_SPACE,
  { id: "personal", name: "Personal", icon: "leaf", color: "green", match: "" },
];

export type ZemPins = Readonly<Record<string, readonly string[]>>;

export interface ZemProjectLike {
  readonly id: string;
  readonly environmentId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly repositoryIdentity?:
    | {
        readonly canonicalKey?: string | undefined;
        readonly owner?: string | undefined;
        readonly name?: string | undefined;
      }
    | null
    | undefined;
}

export function zemProjectKey(project: Pick<ZemProjectLike, "environmentId" | "id">): string {
  return `${project.environmentId}:${project.id}`;
}

export function parseZemPatterns(raw: string): string[] {
  return raw
    .split(/[\n,]/)
    .map((pattern) => pattern.trim().toLowerCase())
    .filter((pattern) => pattern.length > 0);
}
