import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";

/**
 * Codex runs every thread of a provider instance in one app-server. One that stops answering
 * ends all of them, so new threads fill a server up to this many and then open the next one.
 */
export const CODEX_THREADS_PER_APP_SERVER = 8;

// A placed thread opens its session within seconds; give it this long before a session that is
// not live yet counts as released.
const PLACEMENT_GRACE_MS = 60_000;

interface Shard {
  readonly threads: Set<ThreadId>;
  lastPlacedAt: number;
}

export interface SharedSessionPlacement {
  /**
   * The shard for a thread that has no session yet: the first with room, so the pool grows only
   * when every open shard is full. Asking again for the same thread gives the same shard.
   */
  readonly place: (input: {
    readonly instanceId: ProviderInstanceId;
    readonly threadId: ThreadId;
  }) => Effect.Effect<number>;
}

/**
 * Tracks, in memory, which shard each new thread went to. A shard whose session is no longer
 * live has released its threads, so it is empty again; those threads keep the shard recorded on
 * their provider thread and reopen it when they next run.
 */
export const makeSharedSessionPlacement = (options: {
  readonly threadsPerShard: number;
  readonly isLive: (input: {
    readonly instanceId: ProviderInstanceId;
    readonly shard: number;
  }) => Effect.Effect<boolean>;
  readonly now: Effect.Effect<number>;
}): SharedSessionPlacement => {
  const instances = new Map<ProviderInstanceId, Array<Shard>>();
  return {
    place: Effect.fn("SharedSessionPlacement.place")(function* ({ instanceId, threadId }) {
      const shards = instances.get(instanceId) ?? [];
      instances.set(instanceId, shards);
      const placed = shards.findIndex((shard) => shard.threads.has(threadId));
      if (placed >= 0) return placed;
      const now = yield* options.now;
      for (const [shard, entry] of shards.entries()) {
        if (entry.threads.size === 0 || now - entry.lastPlacedAt < PLACEMENT_GRACE_MS) continue;
        if (!(yield* options.isLive({ instanceId, shard }))) entry.threads.clear();
      }
      // Nothing suspends from here, so concurrent placements cannot pick the same last slot.
      const open = shards.findIndex((shard) => shard.threads.size < options.threadsPerShard);
      const chosen = open >= 0 ? open : shards.length;
      const entry = shards[chosen] ?? { threads: new Set<ThreadId>(), lastPlacedAt: now };
      shards[chosen] = entry;
      entry.threads.add(threadId);
      entry.lastPlacedAt = now;
      return chosen;
    }),
  };
};
