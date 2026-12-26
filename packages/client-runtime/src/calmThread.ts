/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab calm thread: the one line above a finished turn's answer. It counts what the agent did
 * from the work entries the turn fold already hides, so no new data is read.
 */

export interface CalmWorkEntry {
  readonly itemType?: string | undefined;
  readonly changedFiles?: ReadonlyArray<string> | undefined;
}

export interface CalmWorkCounts {
  readonly commands: number;
  readonly files: number;
}

export function calmWorkCounts(entries: Iterable<CalmWorkEntry>): CalmWorkCounts {
  let commands = 0;
  const files = new Set<string>();
  for (const entry of entries) {
    if (entry.itemType === "command_execution") commands += 1;
    for (const file of entry.changedFiles ?? []) files.add(file);
  }
  return { commands, files: files.size };
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** "Worked 12m 3s · ran 3 commands · changed 4 files", skipping what is zero. */
export function calmFoldLabel(input: {
  readonly duration: string | null;
  readonly counts: CalmWorkCounts;
}): string {
  const parts = [input.duration === null ? "Worked" : `Worked ${input.duration}`];
  if (input.counts.commands > 0) {
    parts.push(`ran ${plural(input.counts.commands, "command", "commands")}`);
  }
  if (input.counts.files > 0) {
    parts.push(`changed ${plural(input.counts.files, "file", "files")}`);
  }
  return parts.join(" · ");
}
