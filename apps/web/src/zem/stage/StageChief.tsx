/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: the Chief of Staff's chat, filling the main area. One running conversation; each
 * message carries the thread that was open, so it always knows what you are looking at.
 */
import { ArrowUpIcon, XIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useShownThreadRouteTarget } from "../../hooks/useShownThreadRouteTarget";
import { useThreadProjection, useThreadShell } from "../../state/entities";
import { useEnvironmentHttpBaseUrl, usePrimaryEnvironmentId } from "../../state/environments";
import {
  type ZemOmbChat,
  zemBuildThreadContext,
  zemComposeQuestion,
  zemIsChatNoise,
  zemOmb,
  zemStripContext,
} from "../omb";
import { useZemOmbBridge } from "../ZemCos";
import { BotFace } from "./BotFace";
import { closeStageChief } from "./chief";

const CHIEF_KEY = "oz-lab:chief";
const NAME = "Chief of Staff";

export default function StageChief() {
  const environmentUrl = useEnvironmentHttpBaseUrl(usePrimaryEnvironmentId());
  const bridge = useZemOmbBridge([environmentUrl]);
  const base = bridge.health?.paired === true ? bridge.base : null;
  const shown = useShownThreadRouteTarget().shownTarget;
  const lookingAt = shown?.kind === "server" ? shown.threadRef : null;
  const shell = useThreadShell(lookingAt);
  const projection = useThreadProjection(lookingAt)?.projection ?? null;

  const [chat, setChat] = useState<ZemOmbChat | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const toEnd = () =>
    requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));
  const load = async () => {
    if (!base) return;
    try {
      const next = await zemOmb.chat(base, CHIEF_KEY);
      if (next.messages.length !== (chat?.messages.length ?? 0)) toEnd();
      setChat(next);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };
  const poll = useEffectEvent(() => {
    if (document.visibilityState === "visible") void load();
  });
  const working = pending !== null || chat?.working === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls OpenMausBot while the chat is open; fast while it works
  useEffect(() => {
    if (!base) return;
    const first = window.setTimeout(poll, 0);
    const timer = window.setInterval(poll, working ? 2500 : 15000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [base, working]);

  const send = async () => {
    const question = draft.trim();
    if (!base || question === "" || pending !== null) return;
    const context = shell
      ? zemBuildThreadContext({
          title: shell.title,
          branch: shell.branch,
          messages: projection?.messages ?? [],
        })
      : null;
    setPending(question);
    setDraft("");
    toEnd();
    try {
      await zemOmb.send(base, {
        thread: CHIEF_KEY,
        title: "Oz Lab",
        text: zemComposeQuestion(question, context),
        sendId: `oz-lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      });
      await load();
    } catch (cause) {
      setDraft(question);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(null);
    }
  };

  const bot = chat?.bot ?? null;
  const name = bot?.name ?? NAME;
  const face = (size: number) => (
    <BotFace
      body={bot?.body}
      color={bot?.color}
      mood={working ? "working" : "idle"}
      size={size}
      label={name}
    />
  );
  const lines = (chat?.messages ?? []).filter((line) => !zemIsChatNoise(line));

  return (
    <main data-zem="stage-chief" className="zs-chief-view">
      <header className="zs-chief-head">
        {face(32)}
        <div className="min-w-0">
          <h1 className="zs-chief-title">{name}</h1>
          <p className="zs-chief-sub">
            {shell ? `Looking at ${shell.title || "Untitled thread"}` : "Runs the team"}
          </p>
        </div>
        <button
          type="button"
          className="zs-icon-button"
          aria-label="Close"
          onClick={closeStageChief}
        >
          <XIcon className="size-4" aria-hidden />
        </button>
      </header>
      <div ref={listRef} className="zs-chief-lines">
        <div className="zs-chief-column">
          {!base ? (
            <p className="zs-chief-note">
              {bridge.status === "looking"
                ? "Finding Chief of Staff…"
                : "Chief of Staff isn't connected on this device yet."}
            </p>
          ) : lines.length === 0 && pending === null ? (
            <p className="zs-chief-note">Ask anything. It sees the thread you have open.</p>
          ) : null}
          {lines.map((line) =>
            line.role === "user" ? (
              <p key={line.id} className="zs-msg-mine">
                {zemStripContext(line.text)}
              </p>
            ) : (
              <div key={line.id} className="zs-msg-bot">
                {face(28)}
                <div className="min-w-0">
                  <p className="zs-msg-name">{name}</p>
                  <p className="zs-msg-text">{line.text}</p>
                </div>
              </div>
            ),
          )}
          {pending !== null ? <p className="zs-msg-mine opacity-60">{pending}</p> : null}
          {working ? <p className="zs-chief-note">{name} is working…</p> : null}
          {error ? <p className="zs-chief-note">{error}</p> : null}
        </div>
      </div>
      <form
        className="zs-chief-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          value={draft}
          rows={2}
          disabled={!base}
          placeholder={`Message ${name}. It sees the thread you have open.`}
          aria-label={`Message ${name}`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <button
          type="submit"
          className="zs-send"
          aria-label="Send"
          disabled={!base || draft.trim() === "" || pending !== null}
        >
          <ArrowUpIcon className="size-4" aria-hidden />
        </button>
      </form>
    </main>
  );
}
