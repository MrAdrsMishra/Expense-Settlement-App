import { createClient } from 'redis';
import { env } from './env.js';

let redisClient = null;
let redisReady = false;

/**
 * Connects to Redis if REDIS_URL is configured.
 * Fails gracefully so MongoDB remains the authoritative store when Redis is absent/down.
 */
export async function connectRedis() {
  if (!env.redisUrl || env.nodeEnv === 'test') {
    return null;
  }

  try {
    redisClient = createClient({
      url: env.redisUrl,
      socket: {
        reconnectStrategy: (retries) => (retries > 5 ? false : Math.min(retries * 200, 2000)),
      },
    });

    redisClient.on('ready', () => {
      redisReady = true;
    });
    redisClient.on('end', () => {
      redisReady = false;
    });
    redisClient.on('error', (err) => {
      redisReady = false;
      if (env.nodeEnv !== 'test') {
        console.warn('[Redis warning]', err.message);
      }
    });

    await redisClient.connect();
    redisReady = true;
    return redisClient;
  } catch (err) {
    redisReady = false;
    redisClient = null;
    if (env.nodeEnv !== 'test') {
      console.warn('[Redis] Unavailable, continuing without cache:', err.message);
    }
    return null;
  }
}

export function getRedisClient() {
  return redisClient && redisReady ? redisClient : null;
}

export function isRedisReady() {
  return Boolean(redisClient && redisReady);
}

export async function disconnectRedis() {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      // ignore quit errors on shutdown
    } finally {
      redisClient = null;
      redisReady = false;
    }
  }
}
