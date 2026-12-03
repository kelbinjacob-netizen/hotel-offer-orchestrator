import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import {
  ApplicationFailure,
  WorkflowExecutionAlreadyStartedError,
  WorkflowFailedError,
} from '@temporalio/client';
import type { Client } from '@temporalio/client';
import { RetryState } from '@temporalio/common';
import { SUPPLIERS_UNAVAILABLE } from '../../src/config/constants.js';
import { loadEnv } from '../../src/config/env.js';
import { hotelsQuerySchema } from '../../src/schemas/hotel.js';
import { OfferStore } from '../../src/services/offer-store.js';
import { listSupplierHotels } from '../../src/services/catalog.js';
import { SupplierService } from '../../src/services/supplier.service.js';
import { createTemporalGateway, runWithDedupedWorkflow } from '../../src/clients/temporal.js';
import { createActivities } from '../../src/temporal/activities/hotel.activities.js';
import { createSignalHandler, shutdown } from '../../src/utils/shutdown.js';
import { createLogger } from '../../src/utils/logger.js';
import { MemoryRedis } from '../helpers/memory-redis.js';

describe('activities', () => {
  it('does not cache a save when a supplier failed', async () => {
    const redis = new MemoryRedis();
    const store = new OfferStore(redis as unknown as Redis, 60);
    const activities = createActivities({
      suppliers: {
        async fetchHotels() {
          return [];
        },
      },
      store,
      logger: createLogger('silent'),
    });
    await activities.saveDedupedOffers({
      city: 'delhi',
      offers: [{ name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 }],
      failedSuppliers: ['supplierA'],
      workflowId: 'hotel-offers-delhi',
      requestId: 'r',
    });
    expect(await store.readCache('delhi')).toBeNull();
  });

  it('fetches supplier hotels and logs a failure as an activity error', async () => {
    const redis = new MemoryRedis();
    const activities = createActivities({
      suppliers: {
        async fetchHotels(supplier) {
          if (supplier === 'supplierA') {
            throw new Error('socket hang up');
          }
          return listSupplierHotels('supplierB', 'delhi');
        },
      },
      store: new OfferStore(redis as unknown as Redis, 60),
      logger: createLogger('silent'),
    });
    await expect(
      activities.fetchSupplierA({ city: 'delhi', requestId: 'r' }),
    ).rejects.toBeInstanceOf(ApplicationFailure);
    const hotels = await activities.fetchSupplierB({ city: 'delhi', requestId: 'r' });
    expect(hotels[0]?.name).toBe('Holtin');
  });
});

describe('temporal runner', () => {
  it('attaches to a workflow that is already running', async () => {
    const result = await runWithDedupedWorkflow(
      { city: 'Delhi', requestId: 'r' },
      {
        async start() {
          throw new WorkflowExecutionAlreadyStartedError(
            'running',
            'hotel-offers-delhi',
            'hotelOffersWorkflow',
          );
        },
        async awaitExisting() {
          return { offers: [], failedSuppliers: [] };
        },
      },
    );
    expect(result.workflowId).toBe('hotel-offers-delhi');
  });

  it('maps other workflow failures and rethrows transport errors', async () => {
    const input = { city: 'delhi', requestId: 'r' };
    await expect(
      runWithDedupedWorkflow(input, {
        async start() {
          throw new WorkflowFailedError(
            'workflow failed',
            ApplicationFailure.nonRetryable('boom', 'Other'),
            RetryState.NON_RETRYABLE_FAILURE,
          );
        },
        async awaitExisting() {
          return { offers: [], failedSuppliers: [] };
        },
      }),
    ).rejects.toMatchObject({ code: 'ORCHESTRATION_FAILED' });

    await expect(
      runWithDedupedWorkflow(input, {
        async start() {
          throw new Error('connection refused');
        },
        async awaitExisting() {
          return { offers: [], failedSuppliers: [] };
        },
      }),
    ).rejects.toThrow('connection refused');

    await expect(
      runWithDedupedWorkflow(input, {
        async start() {
          throw new WorkflowExecutionAlreadyStartedError(
            'running',
            'hotel-offers-delhi',
            'hotelOffersWorkflow',
          );
        },
        async awaitExisting() {
          throw new WorkflowFailedError(
            'workflow failed',
            ApplicationFailure.nonRetryable('Both suppliers failed', SUPPLIERS_UNAVAILABLE),
            RetryState.NON_RETRYABLE_FAILURE,
          );
        },
      }),
    ).rejects.toMatchObject({ code: 'SUPPLIERS_UNAVAILABLE' });
  });

  it('starts a workflow with a stable id and duplicate reuse', async () => {
    const started: Array<Record<string, unknown>> = [];
    const workflow = {
      async start(_name: string, options: Record<string, unknown>) {
        started.push(options);
        return {
          async result() {
            return { offers: [], failedSuppliers: [] };
          },
        };
      },
      getHandle() {
        return {
          async result() {
            return { offers: [], failedSuppliers: [] };
          },
        };
      },
    };
    const gateway = createTemporalGateway(
      workflow as unknown as Client['workflow'],
      'hotel-offers',
    );
    const result = await gateway.start('hotel-offers-delhi', { city: 'delhi', requestId: 'r' });
    expect(result.failedSuppliers).toEqual([]);
    expect(started[0]).toMatchObject({
      taskQueue: 'hotel-offers',
      workflowId: 'hotel-offers-delhi',
      workflowIdReusePolicy: 'ALLOW_DUPLICATE',
      memo: { city: 'delhi' },
      args: [{ city: 'delhi', requestId: 'r' }],
    });
  });
});

describe('supplier catalog', () => {
  it('overlaps Delhi hotels and returns the brief supplier A sample', () => {
    const suppliers = new SupplierService();
    const left = suppliers.getHotels('supplierA', 'delhi');
    const right = new Set(suppliers.getHotels('supplierB', 'delhi').map((hotel) => hotel.name));
    expect(left.find((hotel) => hotel.name === 'Holtin')).toMatchObject({
      price: 6000,
      commissionPct: 10,
    });
    expect(left.some((hotel) => right.has(hotel.name))).toBe(true);
    expect(suppliers.getHotels('supplierA', 'paris')).toEqual([]);
  });

  it('fails a supplier call while the outage flag is set', () => {
    const suppliers = new SupplierService();
    suppliers.setOutage('supplierB', true);
    expect(() => suppliers.getHotels('supplierB', 'delhi')).toThrow(/Supplier B/);
    suppliers.setOutage('supplierB', false);
    expect(suppliers.getHotels('supplierB', 'delhi').length).toBeGreaterThan(0);
    expect(suppliers.snapshot().supplierB.down).toBe(false);
  });
});

describe('config and validation', () => {
  it('applies defaults and rejects an invalid port', () => {
    const env = loadEnv({ REDIS_URL: 'redis://localhost:6379' });
    expect(env.PORT).toBe(4317);
    expect(env.CACHE_TTL_SECONDS).toBe(300);
    expect(() => loadEnv({ PORT: '0' })).toThrow(/Invalid environment/);
  });

  it('requires a city and a coherent price range', () => {
    expect(
      hotelsQuerySchema.parse({ city: 'delhi', minPrice: '5000', maxPrice: '8000' }),
    ).toMatchObject({
      city: 'delhi',
      minPrice: 5000,
      maxPrice: 8000,
    });
    expect(
      hotelsQuerySchema.safeParse({ city: 'delhi', minPrice: '9', maxPrice: '1' }).success,
    ).toBe(false);
    expect(hotelsQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe('shutdown', () => {
  it('closes every hook and continues after a failure', async () => {
    const closed: string[] = [];
    await shutdown(
      [
        {
          name: 'ok',
          close: async () => {
            closed.push('ok');
          },
        },
        {
          name: 'bad',
          close: async () => {
            throw new Error('nope');
          },
        },
      ],
      createLogger('silent'),
    );
    expect(closed).toEqual(['ok']);
  });

  it('exits with a failure code when shutdown throws', async () => {
    const exitCodes: number[] = [];
    const handle = createSignalHandler(
      async () => {
        throw new Error('fail');
      },
      (code) => {
        exitCodes.push(code);
      },
      createLogger('silent'),
    );
    handle('SIGTERM');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(exitCodes).toEqual([1]);
  });

  it('runs the signal handler once', async () => {
    let runs = 0;
    const exitCodes: number[] = [];
    const handle = createSignalHandler(
      async () => {
        runs += 1;
      },
      (code) => {
        exitCodes.push(code);
      },
      createLogger('silent'),
    );
    handle('SIGTERM');
    handle('SIGINT');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(runs).toBe(1);
    expect(exitCodes).toEqual([0]);
  });
});
