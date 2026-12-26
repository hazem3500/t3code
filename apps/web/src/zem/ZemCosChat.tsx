/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: the Chief of Staff's own OpenMausBot conversation (not a copy), one tap away from every
 * screen, read through the bridge at /zem/omb. A floating panel on desktop, a draggable bottom
 * sheet on a phone. Sending from a thread adds its title, project, PR and state above your words.
 */
import { useParams } from "@tanstack/react-router";
import {
  ArrowUpIcon,
  ExternalLinkIcon,
  FileIcon,
  MessageCircleIcon,
  MicIcon,
  PaperclipIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";
import { useProjects, useThreadShell } from "../state/entities";
import { resolveThreadRouteRef } from "../threadRoutes";
import { threadPulseStatus, type ThreadPulseStatus } from "./threadPulse";
import {
  type ZemCosConversation,
  type ZemOmbAttachment,
  type ZemOmbChatLine,
  type ZemUploaded,
  zemBuildThreadContext,
  zemComposeQuestion,
  zemIsChatNoise,
  zemOmb,
  zemOmbDeviceToken,
  zemOmbPictureBlob,
  zemOmbPictureUrl,
  zemParseAttachmentTags,
  zemStripContext,
} from "./omb";
import { useZemOmbBridge } from "./ZemCos";
import { useZemFlag } from "./store";
import { openUrl } from "./ZemThreadChrome";

const BOT_NAME = "Chief of Staff";
const IMAGE_TYPE = /^image\/(png|jpeg|webp|gif)$/;

/** Mounted once beside the sidebar layout; nothing renders while the switch is off. */
export function ZemCosChat() {
  const enabled = useZemFlag("cosChat");
  return enabled ? <ZemCosChatShell /> : null;
}

function stateWords(state: string | undefined, working: boolean): string {
  if (working || state === "working") return "Working";
  if (state === "waiting") return "Waiting on teammates";
  if (state === "stuck") return "Stuck";
  if (state === "done") return "Has news for you";
  return "Quiet";
}

function ZemCosChatShell() {
  const [open, setOpen] = useState(false);
  // Opened once, kept mounted: the panel slides away and back without losing the draft.
  const [opened, setOpened] = useState(false);
  const toggle = (next: boolean) => {
    setOpen(next);
    if (next) setOpened(true);
  };
  const dragRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape closes the panel; a window-level key listener is external to React
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div
        ref={backdropRef}
        aria-hidden
        data-open={open}
        className="fixed inset-0 z-(--z-sheet) bg-background/50 opacity-0 transition-opacity duration-200 pointer-events-none data-[open=true]:pointer-events-auto data-[open=true]:opacity-100 sm:hidden"
        onClick={() => setOpen(false)}
      />
      <div
        ref={dragRef}
        role="dialog"
        aria-label={`${BOT_NAME} chat`}
        aria-modal="false"
        data-zem="cos-chat"
        data-open={open}
        inert={!open}
        className={cn(
          "invisible fixed z-(--z-sheet) flex flex-col overflow-hidden border border-border bg-popover text-popover-foreground opacity-0",
          "data-[open=true]:visible data-[open=true]:opacity-100",
          "max-sm:inset-x-0 max-sm:bottom-0 max-sm:h-[min(88dvh,760px)] max-sm:rounded-t-3xl max-sm:border-b-0 max-sm:[transform:translateY(100%)] max-sm:data-[open=true]:[transform:none]",
          "sm:right-5 sm:bottom-20 sm:h-[min(640px,calc(100dvh-7rem))] sm:w-[400px] sm:origin-bottom-right sm:rounded-2xl sm:shadow-lg/8 sm:[transform:translateY(8px)_scale(0.98)] sm:data-[open=true]:[transform:none]",
        )}
      >
        {opened ? (
          <CosChatBody
            open={open}
            onClose={() => setOpen(false)}
            sheetRef={dragRef}
            backdropRef={backdropRef}
          />
        ) : null}
      </div>
      <button
        type="button"
        data-zem="cos-chat-trigger"
        aria-label={open ? `Close ${BOT_NAME} chat` : `Open ${BOT_NAME} chat`}
        aria-expanded={open}
        className={cn(
          "fixed z-(--z-sheet) flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg/20 outline-none transition-[transform,opacity] duration-150 ease-out active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
          "max-sm:right-4 max-sm:bottom-[calc(env(safe-area-inset-bottom)+5.75rem)] sm:right-5 sm:bottom-5",
          open && "max-sm:pointer-events-none max-sm:scale-90 max-sm:opacity-0",
        )}
        onClick={() => toggle(!open)}
      >
        {open ? <XIcon className="size-5" /> : <MessageCircleIcon className="size-5" />}
      </button>
    </>
  );
}

// ── Sheet drag ────────────────────────────────────────────────────────────────

/**
 * On a phone the header drags the sheet. The sheet follows the finger 1:1 (direct style writes, no
 * state); on release a far or fast pull down closes it, anything else springs back. Pulling up
 * resists.
 */
function useSheetDrag(
  sheetRef: React.RefObject<HTMLDivElement | null>,
  backdropRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  const start = useRef<{ y: number; at: number; last: number; lastAt: number; id: number } | null>(
    null,
  );
  const phone = () => window.matchMedia("(max-width: 639.98px)").matches;
  const move = (dy: number) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const shown = dy < 0 ? dy * 0.15 : dy;
    sheet.style.transform = `translateY(${shown}px)`;
    const backdrop = backdropRef.current;
    if (backdrop) backdrop.style.opacity = String(Math.max(0, 1 - shown / sheet.offsetHeight));
  };
  const settle = (dismiss: boolean) => {
    const sheet = sheetRef.current;
    if (sheet) {
      sheet.style.transition = "";
      sheet.style.transform = "";
    }
    const backdrop = backdropRef.current;
    if (backdrop) {
      backdrop.style.transition = "";
      backdrop.style.opacity = "";
    }
    if (dismiss) onClose();
  };
  return {
    onPointerDown: (event: React.PointerEvent) => {
      if (!phone() || (event.target as HTMLElement).closest("button")) return;
      const now = performance.now();
      start.current = {
        y: event.clientY,
        at: now,
        last: event.clientY,
        lastAt: now,
        id: event.pointerId,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (sheetRef.current) sheetRef.current.style.transition = "none";
      if (backdropRef.current) backdropRef.current.style.transition = "none";
    },
    onPointerMove: (event: React.PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== event.pointerId) return;
      s.last = event.clientY;
      s.lastAt = performance.now();
      move(event.clientY - s.y);
    },
    onPointerUp: (event: React.PointerEvent) => {
      const s = start.current;
      if (!s || s.id !== event.pointerId) return;
      start.current = null;
      const dy = event.clientY - s.y;
      const velocity = dy / Math.max(1, s.lastAt - s.at);
      const height = sheetRef.current?.offsetHeight ?? 600;
      settle(dy > height * 0.3 || velocity > 0.6);
    },
    onPointerCancel: () => {
      start.current = null;
      settle(false);
    },
  };
}

// ── Body ──────────────────────────────────────────────────────────────────────

interface Draft {
  readonly key: string;
  readonly name: string;
  readonly kind: "image" | "file";
  readonly preview: string | null;
  readonly uploaded: ZemUploaded | null;
  readonly failed: boolean;
}

interface PendingLine {
  readonly id: string;
  readonly text: string;
  readonly drafts: readonly Draft[];
}

const PULSE_STATE: Record<ThreadPulseStatus, string> = {
  "needs-you": "Needs you",
  stuck: "Stuck",
  running: "Running",
  "pr-waiting": "PR waiting",
  done: "Done",
};

/** An open PR first, then the newest one that was linked. */
function primaryPullRequest(
  links: ReadonlyArray<{
    readonly number: number;
    readonly url: string;
    readonly source?: string;
    readonly snapshot?: { readonly state?: string } | null;
  }>,
) {
  const live = links.filter((link) => link.source !== "stack-dismissed");
  const pick = live.find((link) => link.snapshot?.state === "open") ?? live.at(-1);
  return pick ? { number: pick.number, url: pick.url } : null;
}

function CosChatBody(props: {
  open: boolean;
  onClose: () => void;
  sheetRef: React.RefObject<HTMLDivElement | null>;
  backdropRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { open } = props;
  const params = useParams({ strict: false }) as {
    environmentId?: string;
    threadId?: string;
  };
  const threadRef = resolveThreadRouteRef(params);
  const shell = useThreadShell(threadRef);
  const projects = useProjects();
  const project = shell ? projects.find((item) => item.id === shell.projectId) : undefined;
  const bridge = useZemOmbBridge([]);
  const base = bridge.base;
  const ready = bridge.status === "ready" && bridge.health?.paired === true;
  const drag = useSheetDrag(props.sheetRef, props.backdropRef, props.onClose);

  const [chat, setChat] = useState<ZemCosConversation | null>(null);
  const [error, setError] = useState<{ message: string; code: string | null } | null>(null);
  const [draft, setDraft] = useState("");
  const [drafts, setDrafts] = useState<readonly Draft[]>([]);
  const [shareThread, setShareThread] = useState(true);
  const [pending, setPending] = useState<PendingLine | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);

  const load = async () => {
    if (!base) return;
    try {
      const next = await zemOmb.cos(base);
      setChat(next);
      setError(null);
    } catch (cause) {
      const failure = cause as { message?: string; code?: string | null };
      setError({ message: failure.message ?? String(cause), code: failure.code ?? null });
    }
  };
  const poll = useEffectEvent(() => void load());
  const working = sending || chat?.working === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls OpenMausBot while the panel is open; faster while the Chief of Staff is working
  useEffect(() => {
    if (!open || !ready) return;
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === "visible") poll();
      },
      working ? 2500 : 12000,
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [open, ready, working]);

  const lines = (chat?.messages ?? []).filter((line) => !zemIsChatNoise(line));
  const lastKey = `${lines.at(-1)?.id ?? ""}:${pending?.id ?? ""}:${working}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the newest line in view after the DOM updates, unless the reader scrolled up
  useEffect(() => {
    const list = listRef.current;
    if (open && lastKey !== "" && list && stickRef.current)
      list.scrollTo({ top: list.scrollHeight });
  }, [lastKey, open]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- puts the caret in the box when a mouse user opens the panel; a touch user keeps the keyboard down
  useEffect(() => {
    if (open && window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus();
  }, [open]);

  const addFiles = (files: readonly File[]) => {
    if (!base) return;
    for (const file of files.slice(0, 6)) {
      const kind = IMAGE_TYPE.test(file.type) ? "image" : "file";
      const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const preview = kind === "image" ? URL.createObjectURL(file) : null;
      const item: Draft = {
        key,
        name: file.name || "file",
        kind,
        preview,
        uploaded: null,
        failed: false,
      };
      setDrafts((all) => [...all, item]);
      zemOmb
        .upload(base, file, kind)
        .then((uploaded) =>
          setDrafts((all) => all.map((d) => (d.key === key ? { ...d, uploaded } : d))),
        )
        .catch((cause: unknown) => {
          setDrafts((all) => all.map((d) => (d.key === key ? { ...d, failed: true } : d)));
          setError({ message: cause instanceof Error ? cause.message : String(cause), code: null });
        });
    }
  };
  const dropDraft = (key: string) => {
    setDrafts((all) => {
      const gone = all.find((d) => d.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return all.filter((d) => d.key !== key);
    });
  };

  const uploading = drafts.some((d) => d.uploaded === null && !d.failed);
  const sendable = drafts.filter((d) => d.uploaded !== null);
  const canSend = !sending && !uploading && (draft.trim() !== "" || sendable.length > 0);

  const send = async () => {
    if (!base || !canSend) return;
    const words = draft.trim();
    const context =
      shareThread && shell
        ? zemBuildThreadContext({
            title: shell.title,
            project: project?.title ?? null,
            branch: shell.branch,
            state: PULSE_STATE[threadPulseStatus(shell)],
            pullRequest: primaryPullRequest(shell.pullRequests),
          })
        : null;
    const sendId = `oz-lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const going = drafts;
    setSending(true);
    setPending({ id: sendId, text: words, drafts: going });
    stickRef.current = true;
    setDraft("");
    setDrafts([]);
    try {
      await zemOmb.cosSend(base, {
        text: words === "" ? "" : zemComposeQuestion(words, context),
        sendId,
        attachments: going.flatMap((d) => (d.uploaded ? [{ path: d.uploaded.path }] : [])),
      });
      setError(null);
      await load();
      for (const d of going) if (d.preview) URL.revokeObjectURL(d.preview);
    } catch (cause) {
      setDraft(words);
      setDrafts(going);
      const failure = cause as { message?: string; code?: string | null };
      setError({ message: failure.message ?? String(cause), code: failure.code ?? null });
    } finally {
      setPending(null);
      setSending(false);
    }
  };

  const title = shell?.title ?? null;
  const note = !ready ? noteFor(bridge.status, bridge.health, error) : null;
  // The desktop app is on another origin and has no cookie, so it pairs with a one-time code.
  const needsDevice =
    bridge.status === "ready" &&
    bridge.health?.signedIn === false &&
    base !== null &&
    base !== window.location.origin;

  return (
    <>
      <header {...drag} className="flex shrink-0 flex-col [touch-action:none] max-sm:cursor-grab">
        <span
          aria-hidden
          className="mx-auto mt-2 h-1 w-9 rounded-full bg-foreground/15 sm:hidden"
        />
        <div className="flex min-h-14 items-center gap-3 px-5 pt-2 pb-2 sm:pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold leading-tight">{BOT_NAME}</h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span
                aria-hidden
                className={cn(
                  "size-1.5 rounded-full",
                  working || chat?.bot?.state === "working"
                    ? "bg-primary"
                    : chat?.bot?.state === "stuck"
                      ? "bg-destructive"
                      : "bg-muted-foreground/40",
                )}
              />
              {ready ? stateWords(chat?.bot?.state, working) : "Not connected"}
            </p>
          </div>
          <Button
            variant="ghost-muted"
            size="icon"
            aria-label="Open in OpenMausBot"
            disabled={!chat?.openUrl}
            onClick={() => chat?.openUrl && openUrl(chat.openUrl)}
          >
            <ExternalLinkIcon />
          </Button>
          <Button
            variant="ghost-muted"
            size="icon"
            className="max-sm:hidden"
            aria-label="Close"
            onClick={props.onClose}
          >
            <XIcon />
          </Button>
        </div>
      </header>

      {needsDevice ? (
        <PairBox base={base} onPaired={bridge.refresh} />
      ) : note ? (
        <div className="flex min-h-0 flex-1 flex-col items-start justify-center gap-3 px-5 pb-6 text-sm">
          <p className="font-medium text-foreground">{note.title}</p>
          <p className="max-w-[28ch] text-muted-foreground">{note.body}</p>
          <Button size="sm-touch" variant="outline" onClick={bridge.refresh}>
            Check again
          </Button>
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            data-zem="cos-chat-list"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 text-base leading-relaxed"
            onScroll={(event) => {
              const el = event.currentTarget;
              stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {lines.length === 0 && !pending ? (
              <p className="text-muted-foreground">
                Say hello. Your messages land in the same conversation you have in OpenMausBot.
              </p>
            ) : null}
            {lines.map((line) => (
              <Line key={line.id} line={line} base={base ?? ""} />
            ))}
            {pending ? (
              <Line
                faded
                base={base ?? ""}
                line={{
                  id: pending.id,
                  role: "user",
                  text: pending.text,
                  attachments: pending.drafts.map((d) => ({
                    id: d.key,
                    kind: d.kind,
                    name: d.name,
                    image: null,
                  })),
                }}
                previews={Object.fromEntries(
                  pending.drafts.flatMap((d) => (d.preview ? [[d.key, d.preview]] : [])),
                )}
              />
            ) : null}
            {working && !pending ? <p className="text-sm text-muted-foreground">Working…</p> : null}
          </div>
          {error && ready ? (
            <p role="status" className="shrink-0 px-5 pb-2 text-xs text-destructive">
              {error.message}
            </p>
          ) : null}
          <form
            data-zem="cos-chat-form"
            className="shrink-0 px-4 pt-1"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            {title && shareThread ? (
              <button
                type="button"
                data-zem="cos-chat-context"
                className="mb-2 flex max-w-full items-center gap-1.5 rounded-full px-1 py-1 text-xs text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:min-h-8"
                aria-label="Stop sharing this thread"
                onClick={() => setShareThread(false)}
              >
                <span className="shrink-0">Sharing</span>
                <span className="truncate font-medium text-foreground">{title}</span>
                <XIcon className="size-3 shrink-0" aria-hidden />
              </button>
            ) : title ? (
              <button
                type="button"
                className="mb-2 rounded-full px-1 py-1 text-xs text-muted-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:min-h-8"
                onClick={() => setShareThread(true)}
              >
                Share this thread
              </button>
            ) : null}
            {drafts.length > 0 ? (
              <ul className="mb-2 flex flex-wrap gap-2" aria-label="Attached">
                {drafts.map((d) => (
                  <li key={d.key} className="relative">
                    {d.preview ? (
                      <img
                        src={d.preview}
                        alt={d.name}
                        className={cn(
                          "size-14 rounded-xl object-cover",
                          d.uploaded === null && !d.failed && "opacity-50",
                        )}
                      />
                    ) : (
                      <span className="flex h-14 max-w-40 items-center gap-2 rounded-xl bg-secondary px-3 text-xs">
                        <FileIcon className="size-4 shrink-0" aria-hidden />
                        <span className="truncate">{d.name}</span>
                      </span>
                    )}
                    {d.failed ? (
                      <span className="absolute inset-x-0 bottom-0 rounded-b-xl bg-destructive/80 text-center text-3xs text-white">
                        failed
                      </span>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Remove ${d.name}`}
                      className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-foreground text-background max-sm:size-7"
                      onClick={() => dropDraft(d.key)}
                    >
                      <XIcon className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex items-end gap-2 rounded-3xl bg-secondary/70 py-1.5 pr-1.5 pl-1.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/50">
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  addFiles([...(event.target.files ?? [])]);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                aria-label="Attach pictures or files"
                className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:size-9"
                onClick={() => fileRef.current?.click()}
              >
                <PaperclipIcon className="size-[18px]" />
              </button>
              <textarea
                ref={inputRef}
                value={draft}
                rows={1}
                placeholder={`Message ${BOT_NAME}`}
                aria-label={`Message ${BOT_NAME}`}
                className="max-h-36 min-h-10 min-w-0 flex-1 resize-none self-center bg-transparent py-2 text-base outline-none placeholder:text-muted-foreground/70 [field-sizing:content] sm:min-h-9"
                onChange={(event) => setDraft(event.target.value)}
                onPaste={(event) => {
                  const files = [...event.clipboardData.files];
                  if (files.length > 0) {
                    event.preventDefault();
                    addFiles(files);
                  }
                }}
                onKeyDown={(event) => {
                  const touch = window.matchMedia("(pointer: coarse)").matches;
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !touch &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void send();
                  }
                }}
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!canSend}
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[opacity,transform] duration-150 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-30 sm:size-9"
              >
                <ArrowUpIcon className="size-[18px]" />
              </button>
            </div>
          </form>
        </>
      )}
    </>
  );
}

function PairBox(props: { base: string | null; onPaired: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pair = async () => {
    if (!props.base || code.trim() === "") return;
    setBusy(true);
    setMessage(null);
    try {
      await zemOmb.devicePair(props.base, code);
      setCode("");
      props.onPaired();
    } catch (cause) {
      setMessage((cause as { message?: string }).message ?? "Could not pair.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      data-zem="cos-chat-pair"
      className="flex min-h-0 flex-1 flex-col items-start justify-center gap-3 px-5 pb-6 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void pair();
      }}
    >
      <p className="font-medium text-foreground">Enter the code from your Chief of Staff chat</p>
      <input
        value={code}
        onChange={(event) => setCode(event.target.value.toUpperCase())}
        aria-label="Pairing code"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={12}
        className="h-11 w-full rounded-xl border border-border bg-transparent px-3 font-mono text-base tracking-widest outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      {message ? <p className="text-destructive">{message}</p> : null}
      <Button size="sm-touch" type="submit" disabled={busy || code.trim() === ""}>
        Pair this app
      </Button>
    </form>
  );
}

function noteFor(
  status: "looking" | "missing" | "ready",
  health: { paired: boolean; signedIn?: boolean } | null | undefined,
  error: { message: string; code: string | null } | null,
): { title: string; body: string } {
  if (status === "looking")
    return { title: "Looking for your Oz Lab server…", body: "One moment." };
  if (status === "missing") {
    return {
      title: "Can't reach Chief of Staff",
      body: "Open Oz Lab through your private address and sign in there first.",
    };
  }
  if (health?.signedIn === false) {
    return {
      title: "Sign in first",
      body: "Open Oz Lab through your private address and sign in there.",
    };
  }
  if (health?.paired !== true) {
    return {
      title: "One-time pairing needed",
      body: "In OpenMausBot copy a code from Settings → Devices, then paste it in Settings → Labs → Oz Lab.",
    };
  }
  return { title: "Can't load the chat", body: error?.message ?? "Try again in a moment." };
}

// ── Lines ─────────────────────────────────────────────────────────────────────

function Line(props: {
  line: ZemOmbChatLine;
  base: string;
  faded?: boolean;
  previews?: Record<string, string>;
}) {
  const mine = props.line.role === "user";
  const parsed = mine ? zemParseAttachmentTags(zemStripContext(props.line.text)) : null;
  const text = parsed ? parsed.text : props.line.text;
  const attachments = [...(props.line.attachments ?? []), ...(parsed?.attachments ?? [])];
  if (text === "" && attachments.length === 0) return null;
  return (
    <div
      data-zem="cos-chat-line"
      data-mine={mine}
      className={cn(
        "flex flex-col gap-2",
        mine ? "items-end" : "items-start",
        props.faded && "opacity-60",
      )}
    >
      {attachments.length > 0 ? (
        <div className={cn("flex flex-wrap gap-2", mine && "justify-end")}>
          {attachments.map((a) => (
            <AttachmentView
              key={a.id}
              attachment={a}
              base={props.base}
              preview={props.previews?.[a.id]}
            />
          ))}
        </div>
      ) : null}
      {text !== "" ? (
        <p
          className={cn(
            "max-w-[92%] whitespace-pre-wrap break-words",
            mine && "rounded-2xl rounded-br-md bg-secondary px-3.5 py-2",
          )}
        >
          {text}
        </p>
      ) : null}
    </div>
  );
}

/** A picture fetched with the app's token, since an `<img>` cannot send the header. */
function useZemPictureBlob(base: string | null, stored: string | null): string | null {
  const [state, setState] = useState<{ key: string; url: string } | null>(null);
  const key = base && stored ? `${base}\n${stored}` : "";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the picture with the app's own header and frees the blob URL
  useEffect(() => {
    if (!base || !stored) return;
    let cancelled = false;
    let made: string | null = null;
    void zemOmbPictureBlob(base, stored).then(
      (url) => {
        if (cancelled) URL.revokeObjectURL(url);
        else {
          made = url;
          setState({ key, url });
        }
      },
      () => {},
    );
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [base, stored, key]);
  return state && state.key === key ? state.url : null;
}

function AttachmentView(props: {
  attachment: ZemOmbAttachment;
  base: string;
  preview?: string | undefined;
}) {
  const { attachment } = props;
  const [broken, setBroken] = useState(false);
  const viaToken = zemOmbDeviceToken(props.base) !== null;
  const blob = useZemPictureBlob(
    viaToken && attachment.kind === "image" ? props.base : null,
    attachment.image,
  );
  const src =
    props.preview ??
    (viaToken
      ? blob
      : attachment.kind === "image" && attachment.image && props.base
        ? zemOmbPictureUrl(props.base, attachment.image)
        : null);
  if (src && !broken) {
    return (
      <img
        src={src}
        alt={attachment.name}
        loading="lazy"
        className="max-h-56 max-w-full rounded-2xl object-cover"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className="flex h-11 max-w-56 items-center gap-2 rounded-xl bg-secondary px-3 text-sm">
      {attachment.kind === "audio" ? (
        <MicIcon className="size-4 shrink-0" aria-hidden />
      ) : (
        <FileIcon className="size-4 shrink-0" aria-hidden />
      )}
      <span className="truncate">
        {attachment.kind === "audio" ? "Voice note" : attachment.name}
      </span>
    </span>
  );
}
