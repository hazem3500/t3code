/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: "Ask Chief of Staff", a right-panel tab that chats with the OpenMausBot Chief of Staff
 * about the thread on screen. It goes through the bridge zem-web serves at /zem/omb, which keeps
 * the pairing token; one OpenMausBot conversation per T3 thread.
 */
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  CloudOffIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  MessagesSquareIcon,
  SendIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { Switch } from "../components/ui/switch";
import { cn } from "../lib/utils";
import { useRightPanelStore } from "../rightPanelStore";
import { useThreadProjection, useThreadShell } from "../state/entities";
import { useEnvironmentHttpBaseUrl } from "../state/environments";
import {
  type ZemFleetBot,
  type ZemOmbChat,
  type ZemOmbHealth,
  zemBuildThreadContext,
  zemComposeQuestion,
  zemIsChatNoise,
  zemOmb,
  zemOmbCandidates,
  zemOmbFind,
  zemStripContext,
} from "./omb";
import { useZemFlag, useZemStore } from "./store";
import { openUrl } from "./ZemThreadChrome";

export const ZEM_COS_LABEL = "Chief of Staff";
export const ZEM_COS_DESCRIPTION = "Ask your OpenMausBot Chief of Staff about this thread.";
export const ZemCosIcon = MessagesSquareIcon;

/** The "+" menu action; undefined while the Chief of Staff flag is off. */
export function useZemCosOpener(ref: ScopedThreadRef | null): (() => void) | undefined {
  const enabled = useZemFlag("chiefOfStaff");
  if (!enabled || !ref) return undefined;
  return () => useRightPanelStore.getState().open(ref, "zem-cos");
}

// ── Finding the bridge ────────────────────────────────────────────────────────

export interface ZemOmbBridgeState {
  readonly status: "looking" | "missing" | "ready";
  readonly base: string | null;
  readonly health: ZemOmbHealth | null;
  /** True when a saved address overrides the automatic search. */
  readonly overridden: boolean;
  readonly refresh: () => void;
  /** Looks everywhere, ignoring a saved address; clears a saved one that no longer answers. */
  readonly fix: () => Promise<boolean>;
}

const found = new Map<string, Promise<{ base: string; health: ZemOmbHealth } | null>>();

function pageOrigin(): string | null {
  return typeof window === "undefined" ? null : window.location.origin;
}

/** Finds the Oz Lab server with the OpenMausBot bridge: the saved address, or one nearby. */
export function useZemOmbBridge(
  environmentUrls: readonly (string | null | undefined)[],
): ZemOmbBridgeState {
  const saved = useZemStore((state) => state.ombBridgeUrl);
  const candidates = zemOmbCandidates({ saved, pageOrigin: pageOrigin(), environmentUrls });
  const key = candidates.join(" ");
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    value: { base: string; health: ZemOmbHealth } | null;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- probes the bridge over the network when the candidates change
  useEffect(() => {
    let cancelled = false;
    if (nonce > 0) found.delete(key);
    let probe = found.get(key);
    if (!probe) {
      probe = zemOmbFind(key === "" ? [] : key.split(" "));
      found.set(key, probe);
    }
    void probe.then((value) => {
      if (value === null) found.delete(key);
      if (!cancelled) setResult({ key, value });
    });
    return () => {
      cancelled = true;
    };
  }, [key, nonce]);
  const refresh = () => setNonce((value) => value + 1);
  const overridden = saved.trim() !== "";
  const fix = async () => {
    const everywhere = zemOmbCandidates({
      saved,
      pageOrigin: pageOrigin(),
      environmentUrls,
      ignoreSaved: true,
    });
    const hit = await zemOmbFind(everywhere);
    if (!hit) return false;
    // The automatic search finds it from now on, so a stale override only gets in the way.
    if (overridden) useZemStore.getState().update({ ombBridgeUrl: "" });
    refresh();
    return true;
  };
  const base = { overridden, refresh, fix };
  if (!result || result.key !== key)
    return { ...base, status: "looking", base: null, health: null };
  if (!result.value) return { ...base, status: "missing", base: null, health: null };
  return { ...base, status: "ready", base: result.value.base, health: result.value.health };
}

// ── Fleet strip ───────────────────────────────────────────────────────────────

/** Each bot's state in words, so no colour has to be decoded. */
const STATE_WORD: Record<ZemFleetBot["state"], string> = {
  working: "working",
  waiting: "waiting on you",
  stuck: "stuck",
  done: "done",
  idle: "idle",
};

export function ZemFleetStrip({ bots }: { bots: readonly ZemFleetBot[] }) {
  const busy = bots.filter((bot) => bot.state !== "idle");
  if (busy.length === 0) {
    return <span className="text-xs text-muted-foreground">No bots busy right now</span>;
  }
  return (
    <div
      data-zem="fleet-strip"
      aria-label="Bots"
      role="group"
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      {busy.map((bot) => (
        <span
          key={bot.id}
          data-zem-fleet-state={bot.state}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-xs"
        >
          <span className="max-w-28 truncate text-foreground">{bot.name}</span>
          <span className={bot.state === "stuck" ? "text-destructive" : "text-muted-foreground"}>
            {STATE_WORD[bot.state]}
          </span>
        </span>
      ))}
    </div>
  );
}

// ── Panel ─────────────────────────────────────────────────────────────────────

interface PendingLine {
  readonly id: string;
  readonly text: string;
}

export function ZemCosPanel(props: {
  readonly threadRef: ScopedThreadRef;
  readonly visible: boolean;
  readonly pullRequest: { readonly number: number; readonly url: string } | null;
}) {
  const { threadRef, visible } = props;
  const threadKey = `${threadRef.environmentId}:${threadRef.threadId}`;
  const shell = useThreadShell(threadRef);
  const projection = useThreadProjection(threadRef)?.projection ?? null;
  const environmentUrl = useEnvironmentHttpBaseUrl(threadRef.environmentId);
  const bridge = useZemOmbBridge([environmentUrl]);
  const base = bridge.base;

  const [saved, setChat] = useState<(ZemOmbChat & { key: string }) | null>(null);
  const chat = saved?.key === threadKey ? saved : null;
  const [fleet, setFleet] = useState<readonly ZemFleetBot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [withContext, setWithContext] = useState(true);
  const [pending, setPending] = useState<PendingLine | null>(null);
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const scrollToEnd = () =>
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));

  const load = async () => {
    if (!base) return;
    try {
      const [nextChat, nextFleet] = await Promise.all([
        zemOmb.chat(base, threadKey),
        zemOmb.fleet(base).catch(() => ({ bots: [] as ZemFleetBot[] })),
      ]);
      if (nextChat.messages.length !== (chat?.messages.length ?? 0)) scrollToEnd();
      setChat({ ...nextChat, key: threadKey });
      setFleet(nextFleet.bots);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const poll = useEffectEvent(() => void load());

  const working = sending || chat?.working === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls OpenMausBot while the tab is visible; fast while Chief of Staff is working
  useEffect(() => {
    if (!visible || !base || bridge.health?.paired !== true) return;
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, working ? 2500 : 15000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [visible, base, bridge.health?.paired, working]);

  const send = async () => {
    const question = draft.trim();
    if (!base || question === "" || sending) return;
    const context = withContext
      ? zemBuildThreadContext({
          title: shell?.title,
          branch: shell?.branch,
          pullRequest: props.pullRequest,
          messages: projection?.messages ?? [],
        })
      : null;
    const sendId = `oz-lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    setSending(true);
    setPending({ id: sendId, text: question });
    scrollToEnd();
    setDraft("");
    try {
      await zemOmb.send(base, {
        thread: threadKey,
        title: shell?.title ?? "Untitled thread",
        text: zemComposeQuestion(question, context),
        sendId,
      });
      setError(null);
      await load();
    } catch (cause) {
      setDraft(question);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(null);
      setSending(false);
    }
  };

  if (bridge.status === "looking") {
    return <PanelNote>Looking for the Oz Lab server…</PanelNote>;
  }
  if (bridge.status === "missing") {
    return <ZemCosMissing bridge={bridge} />;
  }
  if (bridge.health?.paired !== true) {
    return (
      <PanelNote>
        <p className="font-medium text-foreground">Chief of Staff needs a one-time pairing</p>
        <p className="mt-1">
          In OpenMausBot open Settings → Devices → Add a phone and copy the code. Paste it in
          Settings → Labs → Oz Lab → Chief of Staff.
        </p>
      </PanelNote>
    );
  }

  const messages = (chat?.messages ?? []).filter((line) => !zemIsChatNoise(line));
  return (
    <div data-zem="cos-panel" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 shrink-0 items-center gap-2 border-b border-border px-2 py-1 text-xs">
        <div className="min-w-0 flex-1">
          <ZemFleetStrip bots={fleet} />
        </div>
        <SharedTooltipTrigger
          label="Open in OpenMausBot"
          render={
            <Button
              variant="ghost-muted"
              size="icon-sm"
              disabled={!chat?.openUrl}
              aria-label="Open in OpenMausBot"
              onClick={() => chat?.openUrl && openUrl(chat.openUrl)}
            />
          }
        >
          <ExternalLinkIcon />
        </SharedTooltipTrigger>
      </div>
      <div ref={listRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {messages.length === 0 && !pending ? (
          <p className="text-muted-foreground">
            Ask {chat?.bot?.name ?? "Chief of Staff"} about this thread. The title, branch, PR and
            the last few messages go along while Include this thread is on.
          </p>
        ) : null}
        {messages.map((line) => (
          <ChatBubble
            key={line.id}
            mine={line.role === "user"}
            text={line.role === "user" ? zemStripContext(line.text) : line.text}
          />
        ))}
        {pending ? <ChatBubble mine text={pending.text} faded /> : null}
        {working ? (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <LoaderCircleIcon className="size-3 animate-spin" />
            {chat?.bot?.name ?? "Chief of Staff"} is working…
          </p>
        ) : chat?.waiting ? (
          <p className="text-xs text-muted-foreground">Waiting on teammates…</p>
        ) : null}
      </div>
      {error ? (
        <p className="shrink-0 border-t border-border px-3 py-1.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <form
        className="shrink-0 space-y-1.5 border-t border-border p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          value={draft}
          rows={3}
          placeholder="Ask Chief of Staff…"
          aria-label="Question for Chief of Staff"
          className="w-full resize-none rounded-md border border-border bg-background px-2 py-1.5 text-sm outline-none focus:border-ring"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex items-center gap-2 text-xs">
          <label className="inline-flex flex-1 cursor-pointer items-center gap-2 text-muted-foreground">
            <Switch
              data-zem="cos-context"
              checked={withContext}
              onCheckedChange={(checked) => setWithContext(Boolean(checked))}
            />
            Include this thread
          </label>
          <Button type="submit" size="sm" disabled={sending || draft.trim() === ""}>
            <SendIcon /> Ask
          </Button>
        </div>
      </form>
    </div>
  );
}

/** The bridge didn't answer: say so plainly and offer to sort it out. */
function ZemCosMissing({ bridge }: { bridge: ZemOmbBridgeState }) {
  const [fixing, setFixing] = useState(false);
  const [failed, setFailed] = useState(false);
  const runFix = async () => {
    setFixing(true);
    setFailed(false);
    const ok = await bridge.fix();
    setFixing(false);
    setFailed(!ok);
  };
  return (
    <div data-zem="cos-panel" className="flex flex-col items-center px-6 pt-10 pb-6 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <CloudOffIcon className="size-5" aria-hidden />
      </span>
      <h3 className="mt-3 text-base font-semibold text-foreground">
        Can't reach Chief of Staff right now
      </h3>
      <p className="mt-1 max-w-xs text-sm text-muted-foreground">
        {bridge.overridden
          ? "The bridge address saved in Settings isn't answering."
          : "The OpenMausBot bridge on oz-box isn't answering."}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button size="sm-touch" disabled={fixing} onClick={() => void runFix()}>
          {fixing ? <LoaderCircleIcon className="animate-spin" aria-hidden /> : null}
          {fixing ? "Fixing…" : "Fix automatically"}
        </Button>
        <Button size="sm-touch" variant="ghost" disabled={fixing} onClick={bridge.refresh}>
          Check again
        </Button>
      </div>
      {failed ? (
        <p role="status" className="mt-4 max-w-xs text-sm font-medium text-foreground">
          Still no answer. Check that oz-box is online and Tailscale is connected on this device.
        </p>
      ) : null}
    </div>
  );
}

function PanelNote({ children }: { children: React.ReactNode }) {
  return (
    <div data-zem="cos-panel" className="p-4 text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function ChatBubble(props: { mine: boolean; text: string; faded?: boolean }) {
  return (
    <div className={cn("flex", props.mine ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[90%] whitespace-pre-wrap break-words rounded-lg px-2.5 py-1.5",
          props.mine ? "bg-primary/10" : "bg-muted",
          props.faded && "opacity-60",
        )}
      >
        {props.text}
      </div>
    </div>
  );
}
