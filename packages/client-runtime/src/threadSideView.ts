/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * What the side view beside a thread says: the newest picture or preview page, one plain
 * sentence, the one thing to do next, and a quiet line for everything else. Derived only from
 * what the client already holds for the thread; no model call, no new request.
 */
import type { ThreadListStatus } from "./state/threadStatus.ts";

export interface SideViewMessage {
  readonly role: string;
  readonly text: string;
  readonly attachments?:
    | ReadonlyArray<{ readonly type: string; readonly id: string; readonly name: string }>
    | undefined;
}

export interface SideViewTurnItem {
  readonly type: string;
  readonly requestId?: string | undefined;
  readonly prompt?: string | undefined;
  readonly reason?: string | undefined;
  readonly title?: string | null | undefined;
  readonly questions?:
    | ReadonlyArray<{ readonly question: string; readonly header: string }>
    | undefined;
  readonly steps?: ReadonlyArray<{ readonly text: string; readonly status: string }> | undefined;
  readonly fileName?: string | undefined;
  readonly additions?: number | undefined;
  readonly deletions?: number | undefined;
}

export interface SideViewRuntimeRequest {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
}

export type SideViewPicture =
  | { readonly kind: "attachment"; readonly id: string; readonly name: string }
  | { readonly kind: "url"; readonly url: string; readonly name: string };

export type SideViewHero =
  | { readonly kind: "picture"; readonly picture: SideViewPicture }
  | { readonly kind: "preview"; readonly url: string };

const MARKDOWN_IMAGE = /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g;
const URL_PATTERN = /https?:\/\/[^\s<>()"'`\]]+/g;

function lastMarkdownImageUrl(text: string): { url: string; name: string } | null {
  let found: { url: string; name: string } | null = null;
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    const url = match[2] ?? match[3] ?? "";
    if (/^https?:\/\//i.test(url)) found = { url, name: match[1] || "Image" };
  }
  return found;
}

/** A page the agent is serving for the person to look at: a local server or a preview host. */
export function isPreviewUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return true;
  return /(^|[.-])(preview|boat)([.-]|$)/.test(host);
}

function lastPreviewUrl(text: string): string | null {
  let found: string | null = null;
  const withoutImages = text.replace(MARKDOWN_IMAGE, "");
  for (const match of withoutImages.matchAll(URL_PATTERN)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    if (isPreviewUrl(url)) found = url;
  }
  return found;
}

/** The newest thing worth looking at: a picture beats a preview page in the same message. */
export function latestHero(messages: ReadonlyArray<SideViewMessage>): SideViewHero | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined || message.role === "system") continue;
    const images = (message.attachments ?? []).filter((attachment) => attachment.type === "image");
    const image = images.at(-1);
    if (image !== undefined) {
      return { kind: "picture", picture: { kind: "attachment", id: image.id, name: image.name } };
    }
    const markdown = lastMarkdownImageUrl(message.text);
    if (markdown !== null) {
      return {
        kind: "picture",
        picture: { kind: "url", url: markdown.url, name: markdown.name },
      };
    }
    if (message.role === "assistant") {
      const preview = lastPreviewUrl(message.text);
      if (preview !== null) return { kind: "preview", url: preview };
    }
  }
  return null;
}

export interface SideViewDecision {
  readonly id: string;
  readonly kind: "approval" | "question";
  readonly text: string;
}

const firstLine = (text: string): string => text.trim().split("\n", 1)[0]?.trim() ?? "";

/** Open approvals and questions in the thread, oldest first, with the text the agent asked. */
export function pendingDecisions(
  requests: ReadonlyArray<SideViewRuntimeRequest>,
  items: ReadonlyArray<SideViewTurnItem>,
): SideViewDecision[] {
  const byRequest = new Map<string, SideViewTurnItem>();
  for (const item of items) {
    if (
      (item.type === "approval_request" || item.type === "user_input_request") &&
      item.requestId !== undefined
    ) {
      byRequest.set(item.requestId, item);
    }
  }
  const decisions: SideViewDecision[] = [];
  for (const request of requests) {
    if (request.status !== "pending") continue;
    const item = byRequest.get(request.id);
    if (item?.type === "user_input_request" || request.kind === "user_input") {
      const question = item?.questions?.[0];
      decisions.push({
        id: request.id,
        kind: "question",
        text: firstLine(question?.question ?? question?.header ?? "") || "A question for you",
      });
      continue;
    }
    const text = firstLine(item?.prompt ?? item?.title ?? item?.reason ?? "");
    decisions.push({ id: request.id, kind: "approval", text: text || "Approval needed" });
  }
  return decisions;
}

export interface SideViewProgress {
  readonly current: string | null;
  readonly next: string | null;
}

/** Where the latest todo list stands: the step in progress and the one after it. */
export function todoProgress(items: ReadonlyArray<SideViewTurnItem>): SideViewProgress | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item?.type !== "todo_list" || item.steps === undefined) continue;
    const steps = item.steps;
    if (steps.length === 0) return null;
    const running = steps.findIndex((step) => step.status === "running");
    const first = running >= 0 ? running : steps.findIndex((step) => step.status === "pending");
    if (first < 0) return { current: null, next: null };
    const upcoming = steps.slice(first + 1).find((step) => step.status === "pending");
    return {
      current: running >= 0 ? (steps[running]?.text ?? null) : null,
      next: (running >= 0 ? upcoming : steps[first])?.text ?? null,
    };
  }
  return null;
}

export interface SideViewChanges {
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
  /** Short file names, most recently changed first. */
  readonly names: ReadonlyArray<string>;
}

const baseName = (path: string): string => path.split(/[\\/]/).at(-1) || path;

/** Files the agent edited in this thread, counted once each, with summed line counts. */
export function changeSummary(items: ReadonlyArray<SideViewTurnItem>): SideViewChanges {
  const files = new Map<string, number>();
  let additions = 0;
  let deletions = 0;
  items.forEach((item, index) => {
    if (item.type !== "file_change" || item.fileName === undefined) return;
    files.set(item.fileName, index);
    additions += item.additions ?? 0;
    deletions += item.deletions ?? 0;
  });
  const names = [...files.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => baseName(name));
  return { files: files.size, additions, deletions, names };
}

/** "Changed Tabs.tsx, store.ts and 2 more", for work with nothing to look at. */
export function changeWords(changes: SideViewChanges): string {
  if (changes.files === 0) return "";
  const shown = changes.names.slice(0, 2);
  const rest = changes.files - shown.length;
  if (rest <= 0) return `Changed ${shown.join(" and ")}`;
  return `Changed ${shown.join(", ")} and ${rest} more`;
}

export interface SideViewPullRequest {
  readonly key: string;
  readonly number: number;
  readonly title: string | null;
  readonly state: "open" | "closed" | "merged";
  readonly isDraft: boolean;
  readonly checks: "passing" | "failing" | "pending" | null;
  readonly review: "approved" | "changes-requested" | "review-required" | null;
  readonly mergeability: "mergeable" | "conflicting" | "unknown" | null;
  readonly updatedAt: string;
}

export type PullRequestStanding =
  | "ready"
  | "failing"
  | "conflicts"
  | "changes"
  | "review"
  | "draft"
  | "running"
  | "open";

export function pullRequestStanding(
  pr: Pick<SideViewPullRequest, "isDraft" | "checks" | "review" | "mergeability">,
): PullRequestStanding {
  if (pr.checks === "failing") return "failing";
  if (pr.mergeability === "conflicting") return "conflicts";
  if (pr.review === "changes-requested") return "changes";
  if (pr.isDraft) return "draft";
  if (pr.checks === "pending") return "running";
  if (pr.review === "approved" && pr.mergeability !== "unknown") return "ready";
  if (pr.review === "review-required") return "review";
  return "open";
}

const STANDING_RANK: Record<PullRequestStanding, number> = {
  failing: 0,
  conflicts: 0,
  changes: 1,
  ready: 2,
  review: 3,
  running: 4,
  open: 5,
  draft: 6,
};

const STANDING_PLAIN: Record<PullRequestStanding, { now: string; next: string }> = {
  ready: { now: "Checks pass.", next: "merge it." },
  failing: { now: "Some checks are failing.", next: "fix the checks." },
  conflicts: { now: "It clashes with newer changes.", next: "sort out the clash." },
  changes: { now: "Reviewers asked for changes.", next: "make those changes." },
  review: { now: "It is waiting for a review.", next: "get it reviewed." },
  draft: { now: "It is still a draft.", next: "finish it and mark it ready." },
  running: { now: "Checks are running.", next: "wait for them." },
  open: { now: "", next: "take a look." },
};

/** Open pull requests, the one that needs him most first. */
export function openPullRequests(
  prs: ReadonlyArray<SideViewPullRequest>,
): ReadonlyArray<SideViewPullRequest> {
  return prs
    .filter((pr) => pr.state === "open")
    .sort(
      (a, b) =>
        STANDING_RANK[pullRequestStanding(a)] - STANDING_RANK[pullRequestStanding(b)] ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
}

const SHORT_WORDS: Record<PullRequestStanding, string> = {
  ready: "Ready to merge",
  failing: "Checks failing",
  conflicts: "Has conflicts",
  changes: "Changes requested",
  review: "Needs a review",
  draft: "Draft",
  running: "Checks running",
  open: "Open",
};

/** The state of one pull request in plain words ("Merged", "Ready to merge"). */
export function pullRequestWords(pr: SideViewPullRequest): string {
  if (pr.state === "merged") return "Merged";
  if (pr.state === "closed") return "Closed";
  return SHORT_WORDS[pullRequestStanding(pr)];
}

export type SideViewActionKind =
  | "answer"
  | "approve"
  | "merge"
  | "openPullRequest"
  | "open"
  | "continue";

export interface SideViewAction {
  readonly kind: SideViewActionKind;
  readonly label: string;
}

export interface SideViewInput {
  readonly status: ThreadListStatus;
  readonly blockedOnThread: boolean;
  readonly decisions: ReadonlyArray<SideViewDecision>;
  readonly progress: SideViewProgress | null;
  readonly goal: string | null;
  readonly title?: string | null;
  readonly error: string | null;
  readonly latestAssistantText: string | null;
  readonly pullRequests: ReadonlyArray<SideViewPullRequest>;
  readonly changes: SideViewChanges;
  readonly hero: SideViewHero | null;
  readonly workers: number;
}

export interface SideViewModel {
  readonly sentence: string;
  readonly action: SideViewAction | null;
  readonly hero: SideViewHero | null;
  readonly changeWords: string;
  /** The count line under the sentence ("2 pull requests · 3 helpers · 5 files"), or empty. */
  readonly folded: string;
}

const MAX_SENTENCE = 170;

function clip(text: string, max = MAX_SENTENCE): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 60 ? cut.lastIndexOf(" ") : cut.length)}…`;
}

const stripMarkdown = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>\-*\s]+/gm, "")
    .replace(/[*_`]/g, "");

/** The first sentence of the agent's last message, in plain text. */
export function firstSentence(text: string | null): string | null {
  if (text === null) return null;
  const plain = stripMarkdown(text).replace(/\s+/g, " ").trim();
  if (plain === "") return null;
  const end = plain.search(/[.!?](\s|$)/);
  return clip(end >= 0 ? plain.slice(0, end + 1) : plain);
}

const withStop = (text: string): string => (/[.!?…]$/.test(text) ? text : `${text}.`);
const lower = (text: string): string => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

function sentenceFor(input: SideViewInput, open: ReadonlyArray<SideViewPullRequest>): string {
  const decision = input.decisions[0];
  if (decision !== undefined) {
    return clip(
      decision.kind === "question"
        ? `It is asking you: ${withStop(decision.text)}`
        : `It needs your OK: ${withStop(decision.text)}`,
    );
  }
  if (input.status === "approval" || input.status === "input")
    return "It is waiting for your answer.";
  if (input.status === "request") return "A guest message is waiting for you.";
  if (input.status === "limited") return "It stopped at a usage limit. Continue once it resets.";
  if (input.status === "failed") {
    const reason = firstSentence(input.error);
    return reason === null ? "It stopped with an error." : `It stopped: ${lower(withStop(reason))}`;
  }
  if (input.status === "working" || input.status === "preparing") {
    const now = input.progress?.current ?? input.goal ?? firstSentence(input.latestAssistantText);
    const lead = now === null ? "Working on it." : `Working on ${lower(withStop(clip(now)))}`;
    const next = input.progress?.next;
    return next ? clip(`${lead} Next: ${lower(withStop(next))}`) : lead;
  }
  const what = whatIsDone(input);
  const top = open[0];
  if (top !== undefined) {
    const plain = STANDING_PLAIN[pullRequestStanding(top)];
    return [what, plain.now, `Next: ${plain.next}`].filter((part) => part !== "").join(" ");
  }
  if (input.pullRequests.length > 0 && input.pullRequests.every((pr) => pr.state === "merged")) {
    return [what, "It is merged. Nothing is left to do."].filter((part) => part !== "").join(" ");
  }
  if (input.blockedOnThread) return "Waiting on another thread to finish.";
  if (input.changes.files > 0 && what !== "") return `${what} Next: look over the changes.`;
  return what;
}

/** What the thread did, from its own last message, else its goal or title. */
function whatIsDone(input: SideViewInput): string {
  const said = firstSentence(input.latestAssistantText);
  if (said !== null) return withStop(clip(said, 100));
  const topic = input.title?.trim() || input.goal?.trim();
  return topic ? withStop(clip(topic, 100)) : "";
}

function actionFor(
  input: SideViewInput,
  open: ReadonlyArray<SideViewPullRequest>,
): SideViewAction | null {
  const decision = input.decisions[0];
  if (decision !== undefined) {
    return decision.kind === "question"
      ? { kind: "answer", label: "Answer" }
      : { kind: "approve", label: "Review" };
  }
  if (input.status === "approval" || input.status === "input" || input.status === "request") {
    return { kind: "answer", label: "Answer" };
  }
  if (input.status === "failed" || input.status === "limited") {
    return { kind: "continue", label: "Continue" };
  }
  if (input.status === "working" || input.status === "preparing") {
    return input.hero === null ? null : { kind: "open", label: "Open" };
  }
  const top = open[0];
  if (top !== undefined) {
    return pullRequestStanding(top) === "ready"
      ? { kind: "merge", label: "Merge" }
      : { kind: "openPullRequest", label: "Open pull request" };
  }
  if (input.hero !== null || input.changes.files > 0)
    return { kind: "continue", label: "Continue" };
  return null;
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/** "2 pull requests · 3 helpers · 5 files", skipping what is zero. */
export function foldedLine(input: {
  readonly pullRequests: number;
  readonly workers: number;
  readonly files: number;
}): string {
  const parts: string[] = [];
  if (input.pullRequests > 0)
    parts.push(plural(input.pullRequests, "pull request", "pull requests"));
  if (input.workers > 0) parts.push(plural(input.workers, "helper", "helpers"));
  if (input.files > 0) parts.push(plural(input.files, "file", "files"));
  return parts.join(" · ");
}

/**
 * The side view's content, or null when it has nothing worth a pane: no picture, no preview, no
 * question, no pull request, no change and no error. Plain chat threads stay clean.
 */
export function deriveSideView(input: SideViewInput): SideViewModel | null {
  const open = openPullRequests(input.pullRequests);
  const stopped = input.status === "failed" || input.status === "limited";
  const decisions =
    input.decisions.length > 0 || input.status === "approval" || input.status === "input";
  const worthIt =
    input.hero !== null ||
    decisions ||
    stopped ||
    input.pullRequests.length > 0 ||
    input.changes.files > 0;
  if (!worthIt) return null;
  const sentence = sentenceFor(input, open);
  return {
    sentence,
    action: actionFor(input, open),
    hero: input.hero,
    changeWords: changeWords(input.changes),
    folded: foldedLine({
      pullRequests: input.pullRequests.length,
      workers: input.workers,
      files: input.changes.files,
    }),
  };
}
