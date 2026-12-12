import { getRedisClient } from '../config/redis.js';
import { env } from '../config/env.js';
import { GroupMember } from '../models/GroupMember.js';

let testClientOverride = null;

export function setCacheClientForTest(client) {
  testClientOverride = client;
}

function activeClient() {
  return testClientOverride || getRedisClient();
}

export const cacheKeys = {
  groupState: (groupId) => `group:state:${groupId}`,
  groupSummary: (groupId) => `group:summary:${groupId}`,
  userGroupsSummary: (userId) => `user:groups_summary:${userId}`,
  userBalances: (userId) => `user:balances:${userId}`,
};

export async function getCached(key) {
  const client = activeClient();
  if (!client) return null;
  try {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function getManyCached(keys) {
  const client = activeClient();
  if (!client || keys.length === 0) return keys.map(() => null);
  try {
    const values = typeof client.mGet === 'function'
      ? await client.mGet(keys)
      : await Promise.all(keys.map((k) => client.get(k)));
    return values.map((raw) => (raw ? JSON.parse(raw) : null));
  } catch {
    return keys.map(() => null);
  }
}

export async function setCached(key, value, ttlSeconds = env.cacheTtlSeconds) {
  const client = activeClient();
  if (!client) return;
  try {
    await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch {
    // non-fatal cache write failure
  }
}

export async function delCached(...keys) {
  const client = activeClient();
  const flat = keys.flat().filter(Boolean);
  if (!client || flat.length === 0) return;
  try {
    await client.del(flat);
  } catch {
    // non-fatal cache invalidation failure
  }
}

/**
 * Invalidates group financial caches and per-user dashboard/balance caches
 * for all active members of the group (plus any extra userIds specified).
 */
export async function invalidateGroupCaches(groupId, extraUserIds = []) {
  const client = activeClient();
  if (!client) return;

  const gid = groupId.toString();
  const keysToDelete = [cacheKeys.groupState(gid), cacheKeys.groupSummary(gid)];

  try {
    const members = await GroupMember.find({ groupId: gid }).select('userId').lean();
    const userIdSet = new Set([
      ...members.map((m) => m.userId.toString()),
      ...extraUserIds.map((id) => id.toString()),
    ]);
    for (const uid of userIdSet) {
      keysToDelete.push(cacheKeys.userGroupsSummary(uid), cacheKeys.userBalances(uid));
    }
    await delCached(keysToDelete);
  } catch {
    await delCached(keysToDelete);
  }
}
