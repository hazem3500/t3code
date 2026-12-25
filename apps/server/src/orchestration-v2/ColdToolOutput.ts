// @effect-diagnostics nodeBuiltinImport:off -- gzip and a stable file name need node:zlib and node:crypto.
import { OrchestrationV2TurnItemJson } from "@t3tools/contracts/orchestrationV2";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as NodeCrypto from "node:crypto";
import * as NodeZlib from "node:zlib";

import * as ServerConfig from "../config.ts";
import { ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION } from "./ProjectionStore.ts";
import { shownThreads } from "./StepRetention.ts";
import { expireToolItemOutput } from "./toolItemStorage.ts";

/**
 * Cold tool output: the full input and output of finished tool calls in archived or long idle
 * threads move from the database to one gzip file per pass under `cold-output/<thread>/`. The
 * row keeps what an expired tool call keeps (the call, its verdict, the last lines), so the
 * timeline, search, handoffs and resume read it as before; opening the call loads the rest back.
 */
export const COLD_TOOL_OUTPUT_DIRECTORY = "cold-output";
/** Opt-in until it has run on a real install: set to `1` to move cold tool output. */
export const COLD_TOOL_OUTPUT_ENV = "T3_COLD_TOOL_OUTPUT";

const ARCHIVED_DAYS = 3;
const IDLE_DAYS = 14;
// Smaller rows save less than the write costs; matches StepRetention.
const MIN_ITEM_BYTES = 4 * 1024;
const THREAD_PAGE_SIZE = 500;
const ITEM_PAGE_SIZE = 20;
const SEGMENT_FORMAT = 1;

const markName = (threadId: string) => `cold-output:${threadId}`;
const threadFolder = (threadId: string) =>
  NodeCrypto.createHash("sha256").update(threadId).digest("hex").slice(0, 32);

const decodeItem = Schema.decodeUnknownOption(Schema.fromJsonString(OrchestrationV2TurnItemJson));
const encodeItem = Schema.encodeSync(Schema.fromJsonString(OrchestrationV2TurnItemJson));

interface Segment {
  readonly format: number;
  readonly threadId: string;
  /** Raw stored `input` and `output` of each moved item, by turn item id. */
  readonly items: Record<string, { readonly input: unknown; readonly output: unknown }>;
}

export interface ColdToolOutputPass {
  readonly movedItemCount: number;
  readonly movedBytes: number;
  readonly segmentBytes: number;
  readonly removedThreadCount: number;
}

// What `expireToolItemOutput` leaves behind; only such a call can have moved output.
const looksMoved = (item: OrchestrationV2TurnItem) =>
  item.type === "dynamic_tool"
    ? item.outputExpired === true
    : item.type === "command_execution" &&
      (item.output?.startsWith("[truncated]\n") === true ||
        /\n\[\d+ characters removed\]\n/u.test(item.input));

export const makeColdToolOutput = (input: {
  readonly sql: SqlClient.SqlClient;
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  /** The folder beside the database that holds the segments. */
  readonly directory: string;
}) => {
  const { sql, fs, path, directory } = input;
  const folderOf = (threadId: string) => path.join(directory, threadFolder(threadId));

  // Same guards as StepRetention: nothing a live fork shows, a side chat, or a thread at work.
  const protectedThread = sql`(
    json_extract(thread.payload_json, '$.lineage.sideChat') IS 1
    OR thread.thread_id IN (
      WITH RECURSIVE ${shownThreads(sql)}
      SELECT thread_id FROM shown WHERE thread_id IS NOT NULL
    )
  )`;
  const working = sql`(
    EXISTS (
      SELECT 1 FROM orchestration_v2_projection_runs AS run
      WHERE run.thread_id = thread.thread_id
        AND run.status IN ('preparing', 'queued', 'starting', 'running', 'waiting')
    )
    OR EXISTS (
      SELECT 1 FROM orchestration_v2_projection_nodes AS root
        INDEXED BY orchestration_v2_projection_nodes_live_idx
      WHERE root.thread_id = thread.thread_id AND root.kind = 'root_turn' AND root.run_id IS NULL
        AND root.status IN ('pending', 'starting', 'running', 'waiting')
    )
  )`;
  const cold = (now: DateTime.Utc) => {
    const before = (days: number) => DateTime.formatIso(DateTime.subtract(now, { days }));
    return sql`(
      thread.deleted_at IS NULL
      AND (
        (thread.archived_at IS NOT NULL AND thread.archived_at <= ${before(ARCHIVED_DAYS)})
        OR thread.updated_at <= ${before(IDLE_DAYS)}
      )
      AND NOT ${protectedThread} AND NOT ${working}
    )`;
  };

  const writeSegment = Effect.fnUntraced(function* (now: DateTime.Utc, segment: Segment) {
    const folder = folderOf(segment.threadId);
    yield* fs.makeDirectory(folder, { recursive: true });
    // Sorting by name sorts by pass; the random part keeps one pass's files apart.
    const stamp = String(DateTime.toEpochMillis(now)).padStart(15, "0");
    const name = `${stamp}-${NodeCrypto.randomBytes(4).toString("hex")}.json.gz`;
    const bytes = NodeZlib.gzipSync(JSON.stringify(segment));
    // Written whole before any row points at it, so a crash leaves at most an unused file.
    const staging = path.join(folder, `${name}.tmp`);
    yield* fs.writeFile(staging, bytes);
    yield* fs.rename(staging, path.join(folder, name));
    return bytes.length;
  });

  /** Moves the output of finished tool calls in cold threads to segment files. */
  const moveColdToolOutput = Effect.fnUntraced(function* (
    now: DateTime.Utc,
    betweenPages: Effect.Effect<void>,
  ) {
    let movedItemCount = 0;
    let movedBytes = 0;
    let segmentBytes = 0;
    for (let cursor = 0; ;) {
      // A thread whose mark is newer than its last update has nothing new to move.
      const threads = yield* sql<{
        readonly row_id: number;
        readonly thread_id: string;
        readonly updated_at: string;
        readonly due: number;
      }>`
        SELECT thread.rowid AS row_id, thread.thread_id, thread.updated_at,
          ${cold(now)} AND COALESCE((
            SELECT mark.updated_at FROM orchestration_v2_projection_metadata AS mark
            WHERE mark.projection_name = ${markName("")} || thread.thread_id
          ), '') < thread.updated_at AS due
        FROM orchestration_v2_projection_threads AS thread
        WHERE thread.rowid > ${cursor}
        ORDER BY thread.rowid LIMIT ${THREAD_PAGE_SIZE}
      `.pipe(NodeSqliteClient.readOnly);
      yield* betweenPages;
      for (const thread of threads) {
        if (thread.due !== 1) continue;
        let moved = 0;
        for (let ordinal = -1; ;) {
          const rows = yield* sql<{
            readonly row_id: number;
            readonly ordinal: number;
            readonly payload_json: string;
          }>`
            SELECT rowid AS row_id, ordinal, payload_json
            FROM orchestration_v2_projection_turn_items AS item
              INDEXED BY orchestration_v2_projection_turn_items_window_ordinal_idx
            WHERE thread_id = ${thread.thread_id} AND ordinal > ${ordinal}
              AND inline_work_output >= 0
              AND type IN ('command_execution', 'dynamic_tool')
              AND status IN ('completed', 'failed', 'interrupted', 'cancelled')
              AND inline_work_output = 0
              AND octet_length(payload_json) > ${MIN_ITEM_BYTES}
            ORDER BY ordinal LIMIT ${ITEM_PAGE_SIZE}
          `.pipe(NodeSqliteClient.readOnly);
          const changes = rows.flatMap((row) => {
            const item = decodeItem(row.payload_json);
            if (item._tag === "None") return [];
            if (item.value.type !== "command_execution" && item.value.type !== "dynamic_tool")
              return [];
            const payload = encodeItem(expireToolItemOutput(item.value));
            // Already moved, or too little would go.
            if (row.payload_json.length - payload.length < MIN_ITEM_BYTES / 2) return [];
            const raw = JSON.parse(row.payload_json) as { input?: unknown; output?: unknown };
            return [{ row, id: item.value.id, payload, input: raw.input, output: raw.output }];
          });
          if (changes.length > 0) {
            segmentBytes += yield* writeSegment(now, {
              format: SEGMENT_FORMAT,
              threadId: thread.thread_id,
              items: Object.fromEntries(
                changes.map((change) => [
                  change.id,
                  { input: change.input, output: change.output },
                ]),
              ),
            });
            const updated = yield* Effect.forEach(changes, (change) =>
              sql<{ readonly moved: number }>`
                UPDATE orchestration_v2_projection_turn_items AS item
                SET payload_json = ${change.payload}
                WHERE item.rowid = ${change.row.row_id}
                  AND item.payload_json = ${change.row.payload_json}
                  -- The thread may have woken, been forked or deleted since it was read.
                  AND EXISTS (
                    SELECT 1 FROM orchestration_v2_projection_threads AS thread
                    WHERE thread.thread_id = ${thread.thread_id} AND ${cold(now)}
                  )
                RETURNING 1 AS moved
              `.pipe(
                Effect.map((done) =>
                  done.length === 0
                    ? 0
                    : Buffer.byteLength(change.row.payload_json) -
                      Buffer.byteLength(change.payload),
                ),
              ),
            ).pipe(sql.withTransaction);
            for (const saved of updated) {
              if (saved === 0) continue;
              moved += 1;
              movedBytes += saved;
            }
          }
          yield* Effect.yieldNow;
          yield* betweenPages;
          const last = rows.at(-1);
          if (last === undefined || rows.length < ITEM_PAGE_SIZE) break;
          ordinal = last.ordinal;
        }
        movedItemCount += moved;
        yield* sql`
          INSERT INTO orchestration_v2_projection_metadata (
            projection_name, schema_version, last_sequence, updated_at
          ) VALUES (
            ${markName(thread.thread_id)}, ${ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION},
            ${moved}, ${DateTime.formatIso(now)}
          )
          ON CONFLICT (projection_name) DO UPDATE SET
            last_sequence = last_sequence + excluded.last_sequence,
            updated_at = excluded.updated_at
        `;
      }
      const last = threads.at(-1);
      if (last === undefined || threads.length < THREAD_PAGE_SIZE) break;
      cursor = last.row_id;
    }
    const removedThreadCount = yield* removeDeletedThreads();
    const pass: ColdToolOutputPass = {
      movedItemCount,
      movedBytes,
      segmentBytes,
      removedThreadCount,
    };
    return pass;
  });

  /** A deleted thread's content is purged, so its moved output goes too. */
  const removeDeletedThreads = Effect.fnUntraced(function* () {
    const gone = yield* sql<{ readonly thread_id: string }>`
      SELECT substr(mark.projection_name, ${markName("").length + 1}) AS thread_id
      FROM orchestration_v2_projection_metadata AS mark
      WHERE mark.projection_name LIKE ${`${markName("")}%`}
        AND NOT EXISTS (
          SELECT 1 FROM orchestration_v2_projection_threads AS thread
          WHERE thread.thread_id = substr(mark.projection_name, ${markName("").length + 1})
            AND thread.deleted_at IS NULL
        )
    `.pipe(NodeSqliteClient.readOnly);
    for (const { thread_id: threadId } of gone) {
      yield* fs.remove(folderOf(threadId), { recursive: true, force: true });
      yield* sql`
        DELETE FROM orchestration_v2_projection_metadata
        WHERE projection_name = ${markName(threadId)}
      `;
    }
    return gone.length;
  });

  const segmentCache = new Map<string, Segment>();
  const readSegment = Effect.fnUntraced(function* (file: string) {
    const cached = segmentCache.get(file);
    if (cached !== undefined) return cached;
    const bytes = yield* fs.readFile(file);
    const segment = yield* Effect.try(
      () => JSON.parse(NodeZlib.gunzipSync(bytes).toString("utf8")) as Segment,
    );
    // Opening one call usually opens its neighbours next.
    if (segmentCache.size >= 8) segmentCache.delete(segmentCache.keys().next().value!);
    segmentCache.set(file, segment);
    return segment;
  });

  /**
   * Puts a moved tool call's full input and output back. A call that was never moved comes back
   * unchanged; one whose files left this machine says where its output went.
   */
  const restore = Effect.fnUntraced(function* (item: OrchestrationV2TurnItem) {
    if (!looksMoved(item)) return item;
    const threadId = item.threadId;
    const folder = folderOf(threadId);
    const files = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => null));
    if (files === null) {
      const mark = yield* sql<{ readonly moved: number }>`
        SELECT last_sequence AS moved FROM orchestration_v2_projection_metadata
        WHERE projection_name = ${markName(threadId)}
      `.pipe(NodeSqliteClient.readOnly);
      if ((mark[0]?.moved ?? 0) === 0 || item.type !== "command_execution") return item;
      const note = `[Older output of this thread moved to ${path.join(COLD_TOOL_OUTPUT_DIRECTORY, threadFolder(threadId))}, which is not on this machine. Copy that folder back to load it.]`;
      return { ...item, output: item.output === undefined ? note : `${note}\n${item.output}` };
    }
    // Oldest first: the first move of a call saw its full output.
    for (const file of files.filter((name) => name.endsWith(".json.gz")).toSorted()) {
      const segment = yield* readSegment(path.join(folder, file)).pipe(
        Effect.orElseSucceed(() => null),
      );
      const moved = segment?.items[item.id];
      if (moved === undefined) continue;
      if (item.type === "command_execution") {
        return {
          ...item,
          input: typeof moved.input === "string" ? moved.input : item.input,
          ...(typeof moved.output === "string" ? { output: moved.output } : {}),
        };
      }
      if (item.type !== "dynamic_tool") return item;
      const { outputExpired: _expired, ...call } = item;
      return { ...call, input: moved.input, output: moved.output };
    }
    return item;
  });

  return { moveColdToolOutput, restore };
};

export const coldToolOutputEnabled = () => process.env[COLD_TOOL_OUTPUT_ENV] === "1";

type RestoreItem = (item: OrchestrationV2TurnItem) => Effect.Effect<OrchestrationV2TurnItem>;

/** Loads moved tool output back when a call is opened. Without `layerRestore`, calls open as stored. */
export const ColdToolOutputRestore = Context.Reference<RestoreItem>(
  "t3/orchestration-v2/ColdToolOutput/Restore",
  { defaultValue: () => (item) => Effect.succeed(item) },
);

export const layerRestore = Layer.effect(
  ColdToolOutputRestore,
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const cold = makeColdToolOutput({
      sql: yield* SqlClient.SqlClient,
      fs: yield* FileSystem.FileSystem,
      path,
      directory: path.join(path.dirname(config.dbPath), COLD_TOOL_OUTPUT_DIRECTORY),
    });
    const restore: RestoreItem = (item) =>
      cold
        .restore(item)
        .pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Loading moved tool output failed", { cause }).pipe(Effect.as(item)),
          ),
        );
    return restore;
  }),
);
