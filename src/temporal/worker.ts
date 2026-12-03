import { createServer, type Server } from 'node:http';
import { NativeConnection, Worker } from '@temporalio/worker';
import { createRedisClient } from '../clients/redis.js';
import { SupplierHttpClient } from '../clients/supplier-http.js';
import { getEnv } from '../config/env.js';
import { OfferStore } from '../services/offer-store.js';
import { createLogger } from '../utils/logger.js';
import { shutdown } from '../utils/shutdown.js';
import { createActivities } from './activities/hotel.activities.js';
import { installTemporalLogger } from './runtime-logger.js';
import { resolveWorkflowsPath } from './workflows-path.js';

async function main(): Promise<void> {
  const env = getEnv();
  const logger = createLogger(env.LOG_LEVEL);
  installTemporalLogger(logger);

  const redis = createRedisClient(env.REDIS_URL, logger);
  await redis.connect();
  const connection = await NativeConnection.connect({ address: env.TEMPORAL_ADDRESS });
  const activities = createActivities({
    suppliers: new SupplierHttpClient(env.SUPPLIER_BASE_URL, env.SUPPLIER_TIMEOUT_MS),
    store: new OfferStore(redis, env.CACHE_TTL_SECONDS),
    logger,
  });

  const worker = await Worker.create({
    connection,
    namespace: env.TEMPORAL_NAMESPACE,
    taskQueue: env.TEMPORAL_TASK_QUEUE,
    workflowsPath: resolveWorkflowsPath(import.meta.url),
    activities,
  });

  const healthServer = startHealthServer(env.WORKER_HEALTH_PORT);
  logger.info({ taskQueue: env.TEMPORAL_TASK_QUEUE }, 'Temporal worker started');

  let stopping = false;
  const stop = (): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    logger.info('Worker shutting down');
    worker.shutdown();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  try {
    await worker.run();
  } finally {
    await closeHealthServer(healthServer);
    await shutdown(
      [
        { name: 'temporal-connection', close: () => connection.close() },
        {
          name: 'redis',
          close: async () => {
            await redis.quit();
          },
        },
      ],
      logger,
    );
  }
}

function startHealthServer(port: number): Server {
  return createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    res.writeHead(404);
    res.end();
  }).listen(port, '0.0.0.0');
}

function closeHealthServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown error';
  process.stderr.write(`Worker failed to start: ${message}\n`);
  process.exit(1);
});
