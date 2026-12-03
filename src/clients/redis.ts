import { Redis } from 'ioredis';
import type { Logger } from '../utils/logger.js';

export function createRedisClient(url: string, logger: Logger): Redis {
  const redis = new Redis(url, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5_000,
    lazyConnect: true,
    enableReadyCheck: true,
  });
  redis.on('error', (error: Error) => {
    logger.error({ err: error }, 'Redis client error');
  });
  return redis;
}
