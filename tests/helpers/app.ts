import type { Redis } from 'ioredis';
import request from 'supertest';
import type { Agent } from 'supertest';
import { createApp } from '../../src/app.js';
import { mergeSupplierResults } from '../../src/domain/merge.js';
import { HealthService } from '../../src/services/health.service.js';
import { HotelOrchestrator } from '../../src/services/hotel-orchestrator.js';
import { OfferStore } from '../../src/services/offer-store.js';
import { SupplierService } from '../../src/services/supplier.service.js';
import { createActivities } from '../../src/temporal/activities/hotel.activities.js';
import { OrchestrationError } from '../../src/utils/http-error.js';
import { createLogger } from '../../src/utils/logger.js';
import { MemoryRedis } from './memory-redis.js';

export interface TestAppOptions {
  rateLimit?: { windowMs: number; max: number } | null;
  temporalUp?: boolean;
  redisUp?: boolean;
  corsOrigin?: string;
}

export interface TestApp {
  redis: MemoryRedis;
  suppliers: SupplierService;
  workflowCalls: () => number;
  http: Agent;
}

export function buildTestApp(options: TestAppOptions = {}): TestApp {
  const redis = new MemoryRedis();
  const store = new OfferStore(redis as unknown as Redis, 300);
  const suppliers = new SupplierService();
  const logger = createLogger('silent');
  const activities = createActivities({
    suppliers: {
      async fetchHotels(supplier, city) {
        return suppliers.getHotels(supplier, city);
      },
    },
    store,
    logger,
  });
  let calls = 0;
  const orchestrator = new HotelOrchestrator(
    store,
    {
      async run(input) {
        calls += 1;
        const [supplierA, supplierB] = await Promise.allSettled([
          activities.fetchSupplierA(input),
          activities.fetchSupplierB(input),
        ]);
        const merged = mergeSupplierResults(supplierA, supplierB);
        if (merged.failedSuppliers.length === 2) {
          throw new OrchestrationError('Both suppliers are unavailable', 'SUPPLIERS_UNAVAILABLE');
        }
        await activities.saveDedupedOffers({
          city: input.city,
          offers: merged.offers,
          failedSuppliers: merged.failedSuppliers,
          workflowId: `hotel-offers-${input.city}`,
          requestId: input.requestId,
        });
        return { ...merged, workflowId: `hotel-offers-${input.city}` };
      },
    },
    logger,
  );
  const health = new HealthService(
    suppliers,
    {
      async ping() {
        if (options.redisUp === false) {
          throw new Error('Redis is unreachable');
        }
        return redis.ping();
      },
    },
    {
      async check() {
        if (options.temporalUp === false) {
          throw new Error('Temporal is unreachable');
        }
      },
    },
  );
  const app = createApp({
    logger,
    orchestrator,
    suppliers,
    health,
    corsOrigin: options.corsOrigin ?? '*',
    rateLimit: options.rateLimit ?? null,
  });
  return {
    redis,
    suppliers,
    workflowCalls: () => calls,
    http: request(app),
  };
}
