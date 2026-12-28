/* oxlint-disable t3code/no-untranslated-copy -- Oz Lab is a personal, English-only fork layer */
/**
 * Oz Lab: talks to the OpenMausBot bridge that zem-web serves at /zem/omb. The pairing token stays
 * on that server; this side only ever sees chat lines, fleet states and links.
 */

export const ZEM_OMB_PATH = "/zem/omb";

export interface ZemOmbAttachment {
  readonly id: string;
  readonly kind: "image" | "file" | "audio";
  readonly name: string;
  /** Stored file name of a picture, for the bridge's /attachment route. */
  readonly image: string | null;
}

export interface ZemOmbChatLine {
  readonly id: string;
  readonly role: "user" | "bot";
  readonly text: string;
  readonly at?: number | string | undefined;
  readonly attachments?: readonly ZemOmbAttachment[] | undefined;
}

/** OpenMausBot's own bookkeeping lines (activity digests), not something a person said. */
export function zemIsChatNoise(line: ZemOmbChatLine): boolean {
  return /^\s*\[digest\]/i.test(line.text);
}

export interface ZemOmbChat {
  readonly bot: Pick<ZemFleetBot, "id" | "name" | "color" | "body"> | null;
  readonly threadId: string | null;
  readonly messages: readonly ZemOmbChatLine[];
  readonly working: boolean;
  readonly waiting: boolean;
  readonly openUrl: string | null;
}

/** The Chief of Staff's own OpenMausBot conversation, as the bridge's /cos route returns it. */
export interface ZemCosConversation extends ZemOmbChat {
  readonly bot: {
    readonly id: string;
    readonly name: string;
    readonly state: ZemFleetState;
  } | null;
}

export interface ZemUploaded {
  readonly path: string;
  readonly kind: "image" | "file";
  readonly name: string;
  readonly size: number;
}

export type ZemFleetState = "working" | "waiting" | "stuck" | "done" | "idle";

export interface ZemFleetBot {
  readonly id: string;
  readonly name: string;
  readonly title?: string | undefined;
  readonly color?: string | undefined;
  /** The OpenMausBot character the bot wears ("obj-cat"…); none means the default body. */
  readonly body?: string | null | undefined;
  readonly chiefOfStaff?: boolean | undefined;
  readonly state: ZemFleetState;
}

export interface ZemOmbError extends Error {
  readonly code: string | null;
  readonly status: number;
}

function ombError(message: string, code: string | null, status: number): ZemOmbError {
  return Object.assign(new Error(message), { code, status });
}

function originOf(raw: string | null | undefined): string | null {
  if (!raw || raw === "null") return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
    // Environments often hand out their websocket URL; the bridge lives on the same host over http(s).
    if (url.protocol === "ws:") url.protocol = "http:";
    if (url.protocol === "wss:") url.protocol = "https:";
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

/** Where zem-web serves the bridge on Hazem's tailnet; tried last so no setup is needed. */
export const ZEM_OMB_DEFAULT_BRIDGE = "https://oz-box.camel-hake.ts.net:8448";

/**
 * Origins to try, in order: the saved one alone (an override), or this page, each connected
 * environment and its :8448 sibling, then the default bridge.
 */
export function zemOmbCandidates(input: {
  readonly saved: string;
  readonly pageOrigin: string | null;
  readonly environmentUrls: readonly (string | null | undefined)[];
  readonly ignoreSaved?: boolean;
}): string[] {
  const saved = originOf(input.saved.trim());
  if (!input.ignoreSaved && input.saved.trim() !== "") return saved ? [saved] : [];
  const out: string[] = [];
  const add = (origin: string | null) => {
    if (origin && !out.includes(origin)) out.push(origin);
  };
  add(originOf(input.pageOrigin));
  for (const raw of input.environmentUrls) {
    const origin = originOf(raw);
    add(origin);
    // zem-web usually sits on :8448 of the same machine.
    if (origin?.startsWith("https://")) add(`https://${new URL(origin).hostname}:8448`);
  }
  add(ZEM_OMB_DEFAULT_BRIDGE);
  return out;
}

const DEVICE_KEY = "zem-lab:omb-device";

/**
 * The desktop app's own bridge token, from pairing with a one-time code. It lives in this origin's
 * storage only, apart from the Oz Lab settings, and is sent to the bridge it was issued for.
 */
export function zemOmbDeviceToken(base: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "{}") as Record<string, unknown>;
    const token = saved[base];
    return typeof token === "string" && token.startsWith("zemd_") ? token : null;
  } catch {
    return null;
  }
}

function setDeviceToken(base: string, token: string | null): void {
  try {
    const saved = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? "{}") as Record<string, string>;
    if (token) saved[base] = token;
    else delete saved[base];
    localStorage.setItem(DEVICE_KEY, JSON.stringify(saved));
  } catch {
    // storage is unavailable: the app asks to pair again next time
  }
}

/** Every bridge call goes through here, so credentials are attached in one place. */
export function zemOmbHeaders(base: string, withToken = true): Record<string, string> {
  const token = withToken ? zemOmbDeviceToken(base) : null;
  return { "X-Zem-Omb": "1", ...(token ? { "X-Zem-Omb-Token": token } : {}) };
}

async function call<T>(
  base: string,
  path: string,
  init?: RequestInit,
  withToken = true,
): Promise<T> {
  const headers = zemOmbHeaders(base, withToken);
  if (typeof init?.body === "string") headers["Content-Type"] = "application/json";
  else if (init?.body instanceof Blob && init.body.type) headers["Content-Type"] = init.body.type;
  const response = await fetch(`${base}${ZEM_OMB_PATH}${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as { error?: string; code?: string } & T;
  if (!response.ok) {
    if (body.code === "bad_device") setDeviceToken(base, null);
    throw ombError(
      body.error ?? `The Oz Lab server answered ${response.status}.`,
      body.code ?? null,
      response.status,
    );
  }
  return body;
}

export interface ZemOmbHealth {
  readonly service: "zem-omb";
  readonly paired: boolean;
  /** False when the bridge answered but wants a sign-in or a paired device first. */
  readonly signedIn?: boolean;
}

/** The first candidate whose /zem/omb/health answers; null when none does. */
export async function zemOmbFind(
  candidates: readonly string[],
): Promise<{ base: string; health: ZemOmbHealth } | null> {
  for (const base of candidates) {
    try {
      const health = await call<ZemOmbHealth>(base, "/health", {
        signal: AbortSignal.timeout(4000),
      });
      if (health.service === "zem-omb") return { base, health };
    } catch (cause) {
      // A bridge that asks for a sign-in is still the bridge; the panel says what to do.
      const code = (cause as { code?: string | null }).code;
      if (code === "no_session" || code === "bad_device") {
        return { base, health: { service: "zem-omb", paired: false, signedIn: false } };
      }
    }
  }
  return null;
}

export const zemOmb = {
  pair: (base: string, code: string) =>
    call<{ paired: boolean }>(base, "/pair", { method: "POST", body: JSON.stringify({ code }) }),
  /** Trades a one-time code for this app's own bridge token and keeps it. */
  devicePair: async (base: string, code: string) => {
    const result = await call<{ token: string }>(
      base,
      "/device/pair",
      { method: "POST", body: JSON.stringify({ code, label: "T3 Code desktop" }) },
      false,
    );
    setDeviceToken(base, result.token);
  },
  unpair: (base: string) => call<{ paired: boolean }>(base, "/pair", { method: "DELETE" }),
  fleet: (base: string) => call<{ bots: ZemFleetBot[] }>(base, "/fleet"),
  chat: (base: string, threadKey: string) =>
    call<ZemOmbChat>(base, `/chat?thread=${encodeURIComponent(threadKey)}`),
  cos: (base: string) => call<ZemCosConversation>(base, "/cos"),
  cosSend: (
    base: string,
    input: { text: string; sendId: string; attachments: readonly { path: string }[] },
  ) =>
    call<{ threadId: string; queued: boolean }>(base, "/cos", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  /** Puts a picture or file on the OpenMausBot server; the reply names it for the next send. */
  upload: (base: string, file: File, kind: "image" | "file") =>
    call<ZemUploaded>(base, `/upload?kind=${kind}&name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      body: file,
    }),
  send: (base: string, input: { thread: string; title: string; text: string; sendId: string }) =>
    call<{ threadId: string; queued: boolean; openUrl: string | null }>(base, "/chat", {
      method: "POST",
      body: JSON.stringify(input),
    }),
};

/** A picture fetched with this app's token, as a blob URL; an `<img>` cannot send the header. */
export async function zemOmbPictureBlob(base: string, stored: string): Promise<string> {
  const response = await fetch(zemOmbPictureUrl(base, stored), {
    headers: zemOmbHeaders(base),
  });
  if (!response.ok) throw ombError("No such picture.", null, response.status);
  return URL.createObjectURL(await response.blob());
}

/** Where a picture from the Chief of Staff's chat is served (same origin, behind the session). */
export function zemOmbPictureUrl(base: string, stored: string): string {
  return `${base}${ZEM_OMB_PATH}/attachment/${encodeURIComponent(stored)}`;
}

// ── Thread context ────────────────────────────────────────────────────────────

export interface ZemThreadContextInput {
  readonly title: string | null | undefined;
  readonly project?: string | null | undefined;
  readonly branch: string | null | undefined;
  /** Where the thread stands in words, such as "Waiting on you". */
  readonly state?: string | null | undefined;
  readonly pullRequest?: { readonly number: number; readonly url: string } | null | undefined;
  readonly messages?: ReadonlyArray<{ readonly role: string; readonly text: string }>;
}

const CONTEXT_MESSAGES = 6;
const CONTEXT_CHARS = 600;

function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** A short plain-text block about the T3 thread, put above the question. */
export function zemBuildThreadContext(input: ZemThreadContextInput): string {
  const lines = ["[Context from Oz Lab (T3 Code)]"];
  if (input.title) lines.push(`Thread: ${clip(input.title, 200)}`);
  if (input.project) lines.push(`Project: ${clip(input.project, 200)}`);
  if (input.branch) lines.push(`Branch: ${input.branch}`);
  if (input.state) lines.push(`State: ${clip(input.state, 80)}`);
  if (input.pullRequest) lines.push(`PR: #${input.pullRequest.number} ${input.pullRequest.url}`);
  const recent = (input.messages ?? [])
    .filter(
      (message) =>
        (message.role === "user" || message.role === "assistant") && message.text.trim() !== "",
    )
    .slice(-CONTEXT_MESSAGES);
  if (recent.length > 0) {
    lines.push("Recent messages:");
    for (const message of recent) {
      const who = message.role === "user" ? "User" : "Agent";
      lines.push(`- ${who}: ${clip(message.text, CONTEXT_CHARS)}`);
    }
  }
  return lines.join("\n");
}

export function zemComposeQuestion(question: string, context: string | null): string {
  return context ? `${context}\n\n[Question]\n${question.trim()}` : question.trim();
}

/** What the person typed, without the context block Oz Lab put above it. */
export function zemStripContext(text: string): string {
  if (!text.startsWith("[Context from Oz Lab")) return text;
  const marker = "\n\n[Question]\n";
  const at = text.indexOf(marker);
  return at === -1 ? text : text.slice(at + marker.length);
}

// ── Attachment tags ───────────────────────────────────────────────────────────

const ATTACHMENT_TAG = /<attached-(image|file) path="([^"]*)" name="([^"]*)" \/>/g;

/** Splits the attachment tags OpenMausBot keeps in a message from the words around them. */
export function zemParseAttachmentTags(text: string): {
  readonly text: string;
  readonly attachments: readonly ZemOmbAttachment[];
} {
  const attachments: ZemOmbAttachment[] = [];
  const rest = text.replace(ATTACHMENT_TAG, (_tag, kind: string, path: string, name: string) => {
    const stored = path.split(/[\\/]/).at(-1) ?? "";
    attachments.push({
      id: `tag-${attachments.length}`,
      kind: kind === "image" ? "image" : "file",
      name: name || stored || "file",
      image: kind === "image" && stored ? stored : null,
    });
    return "";
  });
  return { text: rest.trim(), attachments };
}
