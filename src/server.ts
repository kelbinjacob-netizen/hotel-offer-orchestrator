import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Client, Connection } from '@temporalio/client';
import { createApp } from './app.js';
import { createRedisClient } from './clients/redis.js';
import { createTemporalGateway, TemporalHotelRunner } from './clients/temporal.js';
import { getEnv } from './config/env.js';
import { HealthService } from './services/health.service.js';
import { HotelOrchestrator } from './services/hotel-orchestrator.js';
import { OfferStore } from './services/offer-store.js';
import { SupplierService } from './services/supplier.service.js';
import { createLogger } from './utils/logger.js';
import { collectProcessMetrics } from './utils/metrics.js';
import { createSignalHandler, shutdown } from './utils/shutdown.js';

export async function start(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env.LOG_LEVEL);
  const redis = createRedisClient(env.REDIS_URL, logger);
  await redis.connect();

  const connection = await Connection.connect({ address: env.TEMPORAL_ADDRESS });
  const client = new Client({ connection, namespace: env.TEMPORAL_NAMESPACE });
  const suppliers = new SupplierService();
  const orchestrator = new HotelOrchestrator(
    new OfferStore(redis, env.CACHE_TTL_SECONDS),
    new TemporalHotelRunner(createTemporalGateway(client.workflow, env.TEMPORAL_TASK_QUEUE)),
    logger,
  );
  const health = new HealthService(suppliers, redis, {
    async check() {
      await client.workflowService.getSystemInfo({});
    },
  });

  collectProcessMetrics();
  const app = createApp({
    logger,
    orchestrator,
    suppliers,
    health,
    corsOrigin: env.CORS_ORIGIN,
    rateLimit: { windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX },
  });

  const server = createServer(app);
  await listen(server, env.PORT, env.HOST);
  logger.info({ port: env.PORT, host: env.HOST }, 'API listening');

  const stop = createSignalHandler(
    async () => {
      await shutdown(
        [
          { name: 'http', close: () => closeServer(server) },
          { name: 'temporal', close: () => connection.close() },
          {
            name: 'redis',
            close: async () => {
              await redis.quit();
            },
          },
        ],
        logger,
      );
    },
    (code) => process.exit(code),
    logger,
  );
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  start().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'unknown error';
    process.stderr.write(`API failed to start: ${message}\n`);
    process.exit(1);
  });
}
