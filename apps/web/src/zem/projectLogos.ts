/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab project logos: the Board's project icon set (project-logos/, copied by its sync.mjs) and the Board's matching
 * rule, so a project shows the same logo in both apps. A project with no logo here keeps T3's own lookup (its repo's
 * favicon), then the letter tile.
 */
import logos from "./project-logos/logos.json";

const LOGO_URLS = import.meta.glob<string>("./project-logos/*.png", {
  eager: true,
  query: "?url",
  import: "default",
});

const SLUGS: ReadonlySet<string> = new Set(logos.slugs);
const BY_NAME: ReadonlyMap<string, string> = new Map(
  Object.entries(logos.names).map(([slug, name]) => [name.toLowerCase(), slug]),
);
const BY_REPO: ReadonlyMap<string, string> = new Map(Object.entries(logos.repos));

/** The Board's `projectSlug`. */
export function zemProjectSlug(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * The Board's `iconSlug` for one name: its own slug, else the nearest family member ("toggl-focus" takes
 * "toggl-focus-fe", "toggl-doop-ds" takes "toggl"), else the one logo whose slug starts with it ("marble" →
 * "marble-run").
 */
export function zemLogoSlugFor(name: string, slugs: ReadonlySet<string> = SLUGS): string | null {
  let slug = zemProjectSlug(name);
  if (!slug) return null;
  if (slugs.has(slug)) return slug;
  const longer = [...slugs].filter((key) => key.startsWith(`${slug}-`)).sort();
  if (longer.length > 0 && (slug.includes("-") || longer.length === 1)) return longer[0]!;
  while (slug.includes("-")) {
    slug = slug.slice(0, slug.lastIndexOf("-"));
    if (slugs.has(slug)) return slug;
  }
  return null;
}

export interface ZemLogoProject {
  readonly title: string;
  readonly workspaceRoot: string;
}

function folderName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? "";
}

/**
 * Names to try for a project, best first: a Toggl repo (any folder under a `toggl` folder) by its Board repo name,
 * then the title (or the Board's display name for it), then the folder name.
 */
export function zemLogoNames(project: ZemLogoProject): string[] {
  const folder = folderName(project.workspaceRoot);
  const parts = project.workspaceRoot.split(/[\\/]+/).filter(Boolean);
  const toggl = parts.slice(0, -1).some((part) => part.toLowerCase() === "toggl");
  const names: string[] = [];
  if (toggl) {
    const repo = BY_REPO.get(`toggl/${folder.toLowerCase()}`);
    names.push(repo ?? `toggl-${folder}`);
  }
  const titleSlug = BY_NAME.get(project.title.trim().toLowerCase());
  if (titleSlug) names.push(titleSlug);
  names.push(project.title, folder);
  return names;
}

export function zemLogoSlug(
  project: ZemLogoProject,
  slugs: ReadonlySet<string> = SLUGS,
): string | null {
  for (const name of zemLogoNames(project)) {
    const slug = zemLogoSlugFor(name, slugs);
    if (slug) return slug;
  }
  return null;
}

/** The bundled logo URL for a project, or null. */
export function zemProjectLogoUrl(project: ZemLogoProject): string | null {
  const slug = zemLogoSlug(project);
  return slug ? (LOGO_URLS[`./project-logos/${slug}.png`] ?? null) : null;
}
