/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import { useState, type ClipboardEvent, type DragEvent } from "react";

import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Input } from "../../components/ui/input";
import { Textarea } from "../../components/ui/textarea";
import type { FleetTile } from "./canvas";
import type { FleetNode, FleetProjection } from "./graph";
import { useFleetGit } from "./fleetBindings";
import { activity, acceptScreenshot, previewURL, screenshotError, toWebp } from "./panels";
import type { EnvironmentId } from "@t3tools/contracts";

const WEBP = "data:image/webp;base64,";

export function NotePanel({
  tile,
  onChange,
}: {
  tile: FleetTile;
  onChange: (patch: Partial<FleetTile>) => void;
}) {
  const [error, setError] = useState("");
  const tasks = tile.tasks ?? [];
  const photos = (tile.photos ?? []).filter((src) => src.startsWith(WEBP));

  const addFiles = async (files: readonly File[]) => {
    setError("");
    const next = [...(tile.photos ?? [])];
    for (const file of files) {
      if (!acceptScreenshot(file)) {
        setError(screenshotError);
        continue;
      }
      try {
        next.push(await toWebp(file));
      } catch {
        setError(screenshotError);
      }
    }
    onChange({ photos: next });
  };
  const images = (items: DataTransferItemList | DataTransfer["files"]) =>
    Array.from(items as ArrayLike<DataTransferItem | File>).flatMap((item) => {
      const file = item instanceof File ? item : item.kind === "file" ? item.getAsFile() : null;
      return file && file.type.startsWith("image/") ? [file] : [];
    });
  const onPaste = (event: ClipboardEvent) => {
    const files = images(event.clipboardData.items);
    if (!files.length) return;
    event.preventDefault();
    void addFiles(files);
  };
  const onDrop = (event: DragEvent) => {
    const files = images(event.dataTransfer.files);
    if (!files.length) return;
    event.preventDefault();
    void addFiles(files);
  };

  return (
    <div
      className="flex h-full flex-col gap-2 p-2"
      onDrop={onDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      <Textarea
        aria-label="Note"
        className="min-h-24 flex-1"
        placeholder="Write a note or paste a screenshot…"
        value={tile.text ?? ""}
        onChange={(e) => onChange({ text: e.target.value })}
        onPaste={onPaste}
      />
      {tasks.map((task, i) => (
        <label key={i} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={task.done}
            onCheckedChange={(done) =>
              onChange({
                tasks: tasks.map((t, j) => (j === i ? { ...t, done: done === true } : t)),
              })
            }
          />
          <Input
            nativeInput
            size="sm"
            aria-label={`Checklist item ${i + 1}`}
            value={task.text}
            onChange={(e) =>
              onChange({
                tasks: tasks.map((t, j) => (j === i ? { ...t, text: e.target.value } : t)),
              })
            }
          />
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Remove checklist item ${i + 1}`}
            onClick={() => onChange({ tasks: tasks.filter((_, j) => j !== i) })}
          >
            ×
          </Button>
        </label>
      ))}
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((src, i) => (
            <div key={i} className="relative">
              <img alt="Pasted screenshot" className="max-h-24 rounded-md border" src={src} />
              <Button
                className="absolute top-0 right-0"
                size="icon-sm"
                variant="glass"
                aria-label="Remove screenshot"
                onClick={() => onChange({ photos: (tile.photos ?? []).filter((p) => p !== src) })}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
      )}
      {error && (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          size="xs"
          variant="outline"
          onClick={() => onChange({ tasks: [...tasks, { text: "", done: false }] })}
        >
          ＋ Checklist
        </Button>
      </div>
    </div>
  );
}

interface PullRequestSummary {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  readonly isDraft?: boolean;
}

export function GitPanel({
  node,
  environmentIds,
  online,
}: {
  node: FleetNode;
  environmentIds: ReadonlyMap<string, EnvironmentId>;
  online: boolean;
}) {
  const git = useFleetGit(node, environmentIds);
  if (!online) return <p className="p-3 text-muted-foreground text-sm">Machine offline</p>;
  if (!node.cwd) return <p className="p-3 text-muted-foreground text-sm">No workspace path</p>;
  if (git.isPending)
    return <p className="p-3 text-muted-foreground text-sm">Reading working tree…</p>;
  const status = git.data;
  if (git.error || !status)
    return <p className="p-3 text-muted-foreground text-sm">Git status unavailable</p>;
  if (!status.isRepo)
    return <p className="p-3 text-muted-foreground text-sm">No Git repository here</p>;
  const pr: PullRequestSummary | null = status.pr ?? null;
  const files = status.workingTree.files;
  return (
    <div className="flex h-full flex-col gap-1 overflow-auto p-3 text-sm">
      <div className="font-medium">{status.refName ?? "Detached HEAD"}</div>
      {pr && (
        <a
          className="text-info hover:underline"
          href={pr.url}
          rel="noreferrer noopener"
          target="_blank"
        >
          PR #{pr.number} · {pr.isDraft ? "draft" : pr.state} {pr.title}
        </a>
      )}
      <div className="text-muted-foreground">
        {files.length
          ? `${status.workingTree.fileCount ?? files.length} changed`
          : "Working tree clean"}
        {status.workingTree.fileCount != null || files.length
          ? ` · +${status.workingTree.insertions} −${status.workingTree.deletions}`
          : ""}
        {status.aheadCount ? ` · ${status.aheadCount} ahead` : ""}
        {status.behindCount ? ` · ${status.behindCount} behind` : ""}
      </div>
      <ul className="font-mono text-xs">
        {files.map((f) => (
          <li key={f.path} className="flex justify-between gap-2">
            <span className="truncate">{f.path}</span>
            <span className="shrink-0 text-muted-foreground">
              +{f.insertions} −{f.deletions}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ActivityPanel({ projection }: { projection: FleetProjection | undefined }) {
  return (
    <pre className="h-full overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">
      {activity(projection)}
    </pre>
  );
}

export function PreviewPanel({
  tile,
  onChange,
}: {
  tile: FleetTile;
  onChange: (patch: Partial<FleetTile>) => void;
}) {
  const [draft, setDraft] = useState(tile.url ?? "");
  const [loaded, setLoaded] = useState(tile.url ? previewURL(tile.url) : null);
  const [reloads, setReloads] = useState(0);
  const invalid = draft.trim() !== "" && previewURL(draft) === null;
  const load = () => {
    const url = previewURL(draft);
    if (!url) return;
    setLoaded(url);
    setReloads((n) => n + 1);
    onChange({ url: draft.trim() });
  };
  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <Input
          nativeInput
          size="sm"
          aria-label="Local preview URL"
          placeholder="localhost:5173"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button size="xs" type="submit" variant="outline" disabled={!draft.trim() || invalid}>
          {loaded ? "Reload" : "Load"}
        </Button>
      </form>
      {invalid ? (
        <p className="text-destructive text-xs" role="alert">
          Use localhost, 127.0.0.1 or [::1] without credentials, query or fragment.
        </p>
      ) : (
        !loaded && (
          <p className="text-muted-foreground text-xs">
            Enter a local address on this Mac. Use a forwarded port for other machines.
          </p>
        )
      )}
      {loaded && (
        <iframe
          key={reloads}
          className="min-h-0 w-full flex-1 rounded-md border bg-white"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms"
          src={loaded}
          title="Local web preview"
        />
      )}
    </div>
  );
}
