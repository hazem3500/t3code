import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";

import { makeSharedSessionPlacement } from "./SharedSessionPlacement.ts";

const instanceId = ProviderInstanceId.make("codex");
const otherInstanceId = ProviderInstanceId.make("codex_work");
const thread = (n: number) => ThreadId.make(`thread-${n}`);

const makePlacement = (input: { readonly live?: (shard: number) => boolean } = {}) => {
  let now = 0;
  const placement = makeSharedSessionPlacement({
    threadsPerShard: 3,
    now: Effect.sync(() => now),
    isLive: ({ shard }) => Effect.succeed(input.live?.(shard) ?? true),
  });
  return { placement, advance: (ms: number) => void (now += ms) };
};

const placeAll = (placement: ReturnType<typeof makePlacement>["placement"], count: number) =>
  Effect.forEach(
    Array.from({ length: count }, (_, index) => thread(index)),
    (threadId) => placement.place({ instanceId, threadId }),
  );

it.effect("splits new threads across app-servers, a new one for every full shard", () =>
  Effect.gen(function* () {
    const { placement } = makePlacement();
    assert.deepEqual(yield* placeAll(placement, 8), [0, 0, 0, 1, 1, 1, 2, 2]);
  }),
);

it.effect("keeps a thread on the shard it was first given", () =>
  Effect.gen(function* () {
    const { placement } = makePlacement();
    yield* placeAll(placement, 4);
    assert.equal(yield* placement.place({ instanceId, threadId: thread(0) }), 0);
    assert.equal(yield* placement.place({ instanceId, threadId: thread(3) }), 1);
  }),
);

it.effect("pools each provider instance separately", () =>
  Effect.gen(function* () {
    const { placement } = makePlacement();
    yield* placeAll(placement, 3);
    assert.equal(yield* placement.place({ instanceId: otherInstanceId, threadId: thread(9) }), 0);
  }),
);

it.effect("hands out room on a shard whose session was released", () =>
  Effect.gen(function* () {
    let live = true;
    const { placement, advance } = makePlacement({ live: (shard) => shard !== 0 || live });
    yield* placeAll(placement, 4);
    live = false;
    // A session that has not opened yet is not released.
    assert.equal(yield* placement.place({ instanceId, threadId: thread(10) }), 1);
    advance(120_000);
    assert.equal(yield* placement.place({ instanceId, threadId: thread(11) }), 0);
  }),
);
