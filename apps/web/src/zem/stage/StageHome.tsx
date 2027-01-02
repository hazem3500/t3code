/* oxlint-disable t3code/no-untranslated-copy, shadcn/no-unknown-classes -- Oz Lab is an English-only fork layer; Stage's classes live in stage.css */
/**
 * Oz Lab Stage: Home. One plain line about what is going on, one box to start anything, the thread
 * being worked on with the next few beside it, and the team. Only real data: a part with nothing
 * behind it yet is left out, never filled with an example.
 */
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { useRouter } from "@tanstack/react-router";
import { ArrowUpIcon, GitBranchIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SharedTooltipTrigger } from "../../components/ui/shared-tooltip";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import { useNowMinute } from "../../hooks/useNowMinute";
import { readNewThreadProjectRef } from "../../lib/newThreadProject";
import { useProjects, useQuietThreadShells } from "../../state/entities";
import { useZemListedShells } from "../listedShells";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import type { ZemFleetBot } from "../omb";
import { useZemFlag, useZemStore } from "../store";
import { useZemTabs, zemSpaceIds, zemTabsVisible } from "../tabs";
import { BotFace, moodOf } from "./BotFace";
import { buildStageList, stageProjectKey, stageWord } from "./stageList";
import { StageLimits, StageMachines } from "./StageHomePanels";
import { StageLivePicture } from "./StageLivePicture";
import { StageSpaceTabs, useStageSpace } from "./StageSpaces";
import { useStageCrew } from "./useStageCrew";
import { closeStageView } from "./view";

const BOT_STATE: Record<ZemFleetBot["state"], string> = {
  working: "working",
  waiting: "waiting on you",
  stuck: "stuck",
  done: "done",
  idle: "here",
};

const activityAt = (thread: EnvironmentThreadShell) =>
  resolveThreadActivityTimestamp(thread) ?? thread.updatedAt;

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

export default function StageHome() {
  const router = useRouter();
  const excluded = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const shells = useQuietThreadShells();
  const listedShells = useZemListedShells();
  const projects = useProjects();
  const nowMinute = useNowMinute();
  const crew = useStageCrew();
  const newThread = useHandleNewThread();
  const [ask, setAsk] = useState("");
  const tabsOn = useZemFlag("threadTabs");
  const routeRef = useThreadRouteRef();
  const buckets = useZemTabs((state) => state.buckets);
  const spaces = useZemStore((state) => state.spaces);
  const activeSpace = useZemStore((state) => state.activeSpace);

  const { active: activeSpaceId, space, inSpace } = useStageSpace();
  const excludedIds = new Set(excluded);
  const threads = shells.filter(
    (thread) => !excludedIds.has(thread.environmentId) && inSpace(thread),
  );
  const nowMs = Date.parse(nowMinute);
  const projectByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  // Threads a captain or parent runs are answered in that thread, so Home counts the sidebar's rows.
  const listed = listedShells.filter(
    (thread) => !excludedIds.has(thread.environmentId) && inSpace(thread),
  );
  const list = buildStageList(listed, nowMinute);
  const words = listed.map((thread) => ({ thread, word: stageWord(thread, nowMs) }));
  const waiting = words.filter(({ word }) => word.text === "needs you");
  const failed = words.filter(({ word }) => word.text === "failed" || word.text === "at limit");
  const running = words.filter(({ word }) => word.text === "working");
  const [current, ...rest] = list.now;
  const others = rest.slice(0, 3);
  const midnight = new Date(nowMs).setHours(0, 0, 0, 0);
  const onScreen = new Set([current, ...others].map((thread) => thread?.id));
  const doneToday = words
    .filter(
      ({ thread, word }) =>
        !onScreen.has(thread.id) &&
        word.tone !== "you" &&
        word.text !== "working" &&
        word.text !== "failed" &&
        word.text !== "at limit" &&
        Date.parse(activityAt(thread)) >= midnight,
    )
    .toSorted((a, b) => Date.parse(activityAt(b.thread)) - Date.parse(activityAt(a.thread)))
    .slice(0, 4);
  const shipped = listed
    .flatMap((thread) =>
      thread.pullRequests.flatMap((link) =>
        link.snapshot?.state === "merged" &&
        link.snapshot.mergedAt &&
        Date.parse(link.snapshot.mergedAt) >= midnight
          ? [{ thread, link, at: link.snapshot.mergedAt }]
          : [],
      ),
    )
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 4);
  const needsYou = [...waiting, ...failed].slice(0, 4);
  const team = crew.chief ? [crew.chief, ...crew.others] : crew.others;
  const defaultProject = newThread.defaultProjectRef
    ? projectByKey.get(
        `${newThread.defaultProjectRef.environmentId}:${newThread.defaultProjectRef.projectId}`,
      )
    : undefined;

  const byKey = new Map(
    threads.map((thread) => [
      scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
      thread,
    ]),
  );
  // Home covers the thread view and its tab strip, so the open tabs come along to lead back.
  const openTabs = tabsOn
    ? zemTabsVisible(buckets, zemSpaceIds(spaces, buckets), activeSpace).order.flatMap((key) => {
        const thread = byKey.get(key);
        return thread ? [thread] : [];
      })
    : [];

  const openThread = (thread: EnvironmentThreadShell) => {
    closeStageView();
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };
  const start = () => {
    const prompt = ask.trim();
    const projectRef = newThread.defaultProjectRef;
    if (!projectRef) {
      openCommandPalette({ open: "new-thread-in" });
      return;
    }
    closeStageView();
    setAsk("");
    void newThread.handleNewThread(
      readNewThreadProjectRef(projectRef),
      prompt ? { prompt } : undefined,
    );
  };

  const clock = (iso: string) =>
    new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const headline = current
    ? `You're on ${current.title || "an untitled thread"}.`
    : "Nothing is running right now.";
  const named = (thread: EnvironmentThreadShell) => thread.title || "An untitled thread";
  const alsoRunning = rest.map((thread) => ({ thread }));
  const firstWaiting = waiting.find(({ thread }) => thread.id !== current?.id)?.thread;
  const alongside = [
    alsoRunning.length === 1
      ? `${named(alsoRunning[0]!.thread)} is running too`
      : alsoRunning.length > 1
        ? `${named(alsoRunning[0]!.thread)} and ${alsoRunning.length - 1} more are running`
        : null,
    firstWaiting ? `${named(firstWaiting)} waits on you` : null,
  ].filter((part) => part !== null);
  const alongsideLine =
    alongside.length > 0
      ? `${alongside.join(", and ")}.`.replace(/^./, (c) => c.toUpperCase())
      : null;
  const at = new Date(nowMs);
  const date = `${space ? `${space.name} · ` : ""}${at.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })} · ${clock(at.toISOString())}`;

  const quiet = [
    waiting.length > 0
      ? {
          key: "waiting",
          tone: "you",
          text: `${waiting.length} ${plural(waiting.length, "waits", "wait")} on you`,
          thread: waiting[0]!.thread,
        }
      : null,
    failed.length > 0
      ? { key: "failed", tone: "bad", text: `${failed.length} failed`, thread: failed[0]!.thread }
      : null,
    running.length > 0
      ? {
          key: "running",
          tone: "quiet",
          text: `${running.length} running`,
          thread: running[0]!.thread,
        }
      : null,
  ].filter((item) => item !== null);
  const nothingWaiting = waiting.length === 0 && failed.length === 0;

  const workCard = (thread: EnvironmentThreadShell, big: boolean) => {
    const project = projectByKey.get(stageProjectKey(thread));
    const word = stageWord(thread, nowMs);
    const about = thread.goal?.objective ?? project?.title ?? null;
    const caption = (
      <>
        <span className="zs-home-cap">
          <span className="zs-home-title">{thread.title || "Untitled thread"}</span>
          {big && about ? <span className="zs-home-about">{about}</span> : null}
          {big ? (
            <span className="zs-home-word" data-tone={word.tone}>
              {word.text}
            </span>
          ) : null}
        </span>
        {big ? null : (
          <span className="zs-home-meta">
            {about ? <span className="zs-home-about">{about}</span> : null}
            <span className="zs-home-word" data-tone={word.tone}>
              {word.text}
            </span>
          </span>
        )}
        {big && thread.branch ? (
          <span className="zs-home-branch">
            <GitBranchIcon className="size-3.5" aria-hidden />
            <span>{thread.branch}</span>
          </span>
        ) : null}
      </>
    );
    // The live picture holds buttons of its own, so it sits beside the card's button, not in it.
    return (
      <div key={thread.id} className={big ? "zs-home-current" : "zs-home-tile"}>
        <StageLivePicture thread={thread} small={!big} />
        <button type="button" className="zs-home-open" onClick={() => openThread(thread)}>
          {caption}
        </button>
      </div>
    );
  };

  return (
    <main data-zem="stage-home" className="zs-home">
      {openTabs.length > 0 ? (
        <nav className="zs-home-tabs" aria-label="Open tabs">
          {openTabs.map((thread) => (
            <button
              key={thread.id}
              type="button"
              data-tone={stageWord(thread, nowMs).tone}
              aria-current={thread.id === routeRef?.threadId ? "true" : undefined}
              onClick={() => openThread(thread)}
            >
              <i aria-hidden />
              <span>{thread.title || "Untitled thread"}</span>
            </button>
          ))}
        </nav>
      ) : null}
      <StageSpaceTabs />
      {/* Keyed by space, so a switch plays the arrival again instead of swapping in place. */}
      <div className="zs-home-grid" key={activeSpaceId ?? "all"}>
        <header className="zs-hello">
          {crew.chief ? (
            <BotFace
              body={crew.chief.body}
              color={crew.chief.color}
              mood={moodOf(crew.chief.state)}
              size={44}
              label={crew.chief.name}
              follow
              className="zs-hello-face"
            />
          ) : null}
          <div className="zs-hello-text">
            <p className="zs-hello-date">{date}</p>
            <h1 className="zs-hello-line">
              {headline}
              {alongsideLine ? <span className="zs-hello-more"> {alongsideLine}</span> : null}
            </h1>
            <p className="zs-quietline">
              {quiet.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  data-tone={item.tone}
                  onClick={() => openThread(item.thread)}
                >
                  {item.tone === "quiet" ? null : <i aria-hidden />}
                  {item.text}
                </button>
              ))}
              {nothingWaiting ? <span>Nothing waiting on you</span> : null}
              {doneToday.length > 0 ? <span>{doneToday.length} done today</span> : null}
            </p>
          </div>
          {team.length > 0 ? (
            <ul className="zs-home-team" aria-label="Team">
              {team.map((bot) => (
                <li key={bot.id}>
                  <SharedTooltipTrigger
                    label={`${bot.name} · ${BOT_STATE[bot.state]}`}
                    render={<span className="zs-home-face" />}
                  >
                    <BotFace
                      body={bot.body}
                      color={bot.color}
                      mood={moodOf(bot.state)}
                      size={40}
                      label={bot.name}
                    />
                    <span className="zs-home-face-name">{bot.name}</span>
                  </SharedTooltipTrigger>
                </li>
              ))}
            </ul>
          ) : null}
        </header>

        <form
          className="zs-ask"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <PlusIcon className="zs-ask-plus size-[18px]" aria-hidden />
          <input
            value={ask}
            onChange={(event) => setAsk(event.target.value)}
            placeholder="Start anything"
            aria-label="Start a new thread"
          />
          {defaultProject ? (
            <button
              type="button"
              className="zs-ask-project"
              onClick={() => openCommandPalette({ open: "new-thread-in" })}
            >
              <ProjectFavicon project={defaultProject} className="size-4" />
              <span>{defaultProject.title}</span>
            </button>
          ) : null}
          <button type="submit" className="zs-send" aria-label="Start">
            <ArrowUpIcon className="size-4" aria-hidden />
          </button>
        </form>

        {current ? (
          <section className="zs-home-work" aria-label="Your work">
            <h2 className="zs-home-head">Your work</h2>
            {workCard(current, true)}
            {others.length > 0 ? (
              <div className="zs-home-tiles">{others.map((thread) => workCard(thread, false))}</div>
            ) : null}
          </section>
        ) : null}
        <aside className="zs-home-side">
          {needsYou.length > 0 ? (
            <section aria-label="Waiting on you">
              <h2 className="zs-home-head">
                <i className="zs-home-dot" data-tone="you" aria-hidden />
                Waiting on you
              </h2>
              <ul className="zs-home-done">
                {needsYou.map(({ thread, word }) => (
                  <li key={thread.id}>
                    <button type="button" onClick={() => openThread(thread)}>
                      <span className="zs-home-title">{thread.title || "Untitled thread"}</span>
                      <span className="zs-home-time" data-tone={word.tone}>
                        {word.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {shipped.length > 0 ? (
            <section aria-label="Shipped today">
              <h2 className="zs-home-head">
                <i className="zs-home-dot" aria-hidden />
                Shipped today
              </h2>
              <ul className="zs-home-done">
                {shipped.map(({ thread, link, at }) => (
                  <li key={link.url}>
                    <button type="button" onClick={() => openThread(thread)}>
                      <span className="zs-home-title">
                        {link.snapshot?.title || thread.title || `#${link.number}`}
                      </span>
                      <span className="zs-home-time">{clock(at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {doneToday.length > 0 ? (
            <section aria-label="Done today">
              <h2 className="zs-home-head">
                <i className="zs-home-dot" aria-hidden />
                Done today
              </h2>
              <ul className="zs-home-done">
                {doneToday.map(({ thread }) => (
                  <li key={thread.id}>
                    <button type="button" onClick={() => openThread(thread)}>
                      <span className="zs-home-title">{thread.title || "Untitled thread"}</span>
                      <span className="zs-home-time">{clock(activityAt(thread))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <StageMachines />
          <StageLimits now={nowMs} />
        </aside>
      </div>
    </main>
  );
}
