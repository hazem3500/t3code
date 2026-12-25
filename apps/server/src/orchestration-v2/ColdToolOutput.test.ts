import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { EventId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ColdToolOutput from "./ColdToolOutput.ts";
import * as EventSink from "./EventSink.ts";
import * as EventStore from "./EventStore.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import {
  makeDynamicToolItem,
  makeThread,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";

const database = SqlitePersistence.layerMemory;
const stores = Layer.mergeAll(
  database,
  EventStore.layer.pipe(Layer.provideMerge(database)),
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest), Layer.provideMerge(database)),
);
const layerTest = Layer.mergeAll(
  stores,
  EventSink.layer.pipe(Layer.provide(stores)),
  NodeServices.layer,
);

const log = `${"compiling module\n".repeat(2_000)}error: exited with exit code 2`;

const toolItems = (
  threadId: ThreadId,
  now: DateTime.Utc,
): ReadonlyArray<OrchestrationV2TurnItem> => {
  const command = (
    name: string,
    ordinal: number,
    input: string,
    output: string,
  ): OrchestrationV2TurnItem => {
    const {
      toolName: _toolName,
      input: _input,
      output: _output,
      type: _type,
      ...item
    } = makeDynamicToolItem(threadId, TurnItemId.make(`${threadId}/${name}`), now, { ordinal });
    return { ...item, type: "command_execution", input, output };
  };
  return [
    command("build", 1, `make ${"--flag ".repeat(1_000)}`, log),
    makeDynamicToolItem(threadId, TurnItemId.make(`${threadId}/read`), now, {
      ordinal: 2,
      input: { path: "a.ts" },
      output: { text: log },
    }),
    command("small", 3, "make check", "ok"),
  ];
};

const start = (id: string, now: DateTime.Utc, overrides: Partial<OrchestrationV2AppThread> = {}) =>
  Effect.gen(function* () {
    const threadId = ThreadId.make(`thread:${id}`);
    const thread = makeThread(threadId, now, overrides);
    const items = toolItems(threadId, now);
    const sink = yield* EventSink.EventSinkV2;
    yield* sink.write({
      events: [
        threadCreatedEvent(`event:${id}`, thread),
        ...items.map((item) => turnItemUpdatedEvent(`event:${item.id}`, item)),
      ],
    });
    return { thread, items };
  });

const storedItems = (threadId: ThreadId) =>
  Effect.flatMap(ProjectionStore.ProjectionStoreV2, (projections) =>
    projections.getThreadProjection(threadId),
  ).pipe(Effect.map((projection) => projection.turnItems));

it.effect("cold tool output leaves the database and opens in full again", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "t3-cold-output-" });
    const cold = ColdToolOutput.makeColdToolOutput({
      sql: yield* SqlClient.SqlClient,
      fs,
      path,
      directory,
    });
    const now = yield* DateTime.now;
    const archived = yield* start("archived", now, { archivedAt: now });
    const open = yield* start("open", now);

    yield* TestClock.adjust("2 days");
    const early = yield* cold.moveColdToolOutput(yield* DateTime.now, Effect.void);
    assert.equal(early.movedItemCount, 0);

    yield* TestClock.adjust("2 days");
    const pass = yield* cold.moveColdToolOutput(yield* DateTime.now, Effect.void);
    assert.equal(pass.movedItemCount, 2);
    assert.isAbove(pass.movedBytes, 30_000);
    assert.isBelow(pass.segmentBytes, pass.movedBytes / 10);

    const stored = yield* storedItems(archived.thread.id);
    const [build, read, small] = stored;
    assert.equal(build?.type, "command_execution");
    if (build?.type !== "command_execution") return;
    // The timeline and resume keep the verdict.
    assert.isTrue(build.output?.startsWith("[truncated]\n"));
    assert.isTrue(build.output?.endsWith("exit code 2"));
    assert.isBelow(build.input.length, 4_200);
    assert.equal(read?.type === "dynamic_tool" && read.outputExpired, true);
    assert.deepEqual(small, archived.items[2]);
    // An open thread keeps everything.
    assert.deepEqual(yield* storedItems(open.thread.id), open.items);

    // The verdict read from the full output stays with the call.
    assert.deepEqual(yield* cold.restore(build), {
      ...archived.items[0]!,
      outputIndicatesFailure: true,
    } as OrchestrationV2TurnItem);
    assert.deepEqual(yield* cold.restore(read!), archived.items[1]);
    assert.deepEqual(yield* cold.restore(small!), archived.items[2]);

    // Nothing changed since, so the next pass reads no item.
    yield* TestClock.adjust("6 hours");
    assert.equal(
      (yield* cold.moveColdToolOutput(yield* DateTime.now, Effect.void)).movedItemCount,
      0,
    );

    // Files that left this machine: the call says where its output went.
    const [folder] = yield* fs.readDirectory(directory);
    yield* fs.rename(path.join(directory, folder!), path.join(directory, "away"));
    const missing = yield* cold.restore(build);
    assert.isTrue(
      missing.type === "command_execution" &&
        missing.output?.startsWith(`[Older output of this thread moved to cold-output/${folder}`),
    );
    yield* fs.rename(path.join(directory, "away"), path.join(directory, folder!));

    // A deleted thread takes its moved output with it.
    const sink = yield* EventSink.EventSinkV2;
    const deletedAt = yield* DateTime.now;
    yield* sink.write({
      events: [
        {
          id: EventId.make("event:archived:deleted"),
          type: "thread.deleted",
          threadId: archived.thread.id,
          providerInstanceId: archived.thread.providerInstanceId,
          occurredAt: deletedAt,
          payload: { ...archived.thread, deletedAt, updatedAt: deletedAt },
        },
      ],
    });
    const after = yield* cold.moveColdToolOutput(yield* DateTime.now, Effect.void);
    assert.equal(after.removedThreadCount, 1);
    assert.deepEqual(yield* fs.readDirectory(directory), []);
  }).pipe(Effect.scoped, Effect.provide(layerTest)),
);

it.effect("opening a call reads moved output from the folder beside the database", () =>
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const path = yield* Path.Path;
    const cold = ColdToolOutput.makeColdToolOutput({
      sql: yield* SqlClient.SqlClient,
      fs: yield* FileSystem.FileSystem,
      path,
      directory: path.join(path.dirname(config.dbPath), ColdToolOutput.COLD_TOOL_OUTPUT_DIRECTORY),
    });
    const now = yield* DateTime.now;
    const archived = yield* start("served", now, { archivedAt: now });
    yield* TestClock.adjust("4 days");
    yield* cold.moveColdToolOutput(yield* DateTime.now, Effect.void);
    const [, read] = yield* storedItems(archived.thread.id);
    const restore = yield* ColdToolOutput.ColdToolOutputRestore;
    assert.deepEqual(yield* restore(read!), archived.items[1]);
  }).pipe(
    Effect.provide(
      ColdToolOutput.layerRestore.pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            layerTest,
            ServerConfig.layerTest(process.cwd(), { prefix: "t3-cold-output-config-" }).pipe(
              Layer.provide(NodeServices.layer),
            ),
          ),
        ),
      ),
    ),
  ),
);
