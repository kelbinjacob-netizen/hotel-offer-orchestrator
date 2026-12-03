import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import {
  HotelOrchestrator,
  type HotelWorkflowRunner,
} from '../../src/services/hotel-orchestrator.js';
import { OfferStore } from '../../src/services/offer-store.js';
import { OrchestrationError } from '../../src/utils/http-error.js';
import { createLogger } from '../../src/utils/logger.js';
import { MemoryRedis } from '../helpers/memory-redis.js';

const offer = { name: 'Holtin', price: 5340, supplier: 'Supplier B' as const, commissionPct: 20 };

function harness(runner: HotelWorkflowRunner): {
  orchestrator: HotelOrchestrator;
  redis: MemoryRedis;
} {
  const redis = new MemoryRedis();
  const orchestrator = new HotelOrchestrator(
    new OfferStore(redis as unknown as Redis, 120),
    runner,
    createLogger('silent'),
  );
  return { orchestrator, redis };
}

describe('HotelOrchestrator', () => {
  it('runs the workflow on a cache miss and reads the filtered list from Redis', async () => {
    const redis = new MemoryRedis();
    const store = new OfferStore(redis as unknown as Redis, 120);
    const run = vi.fn<HotelWorkflowRunner['run']>(async () => {
      await store.save({
        city: 'delhi',
        offers: [
          offer,
          { name: 'Taj Palace', price: 11500, supplier: 'Supplier B', commissionPct: 14 },
        ],
        failedSuppliers: [],
        workflowId: 'hotel-offers-delhi',
        cache: true,
      });
      return { offers: [], failedSuppliers: [], workflowId: 'hotel-offers-delhi' };
    });
    const orchestrator = new HotelOrchestrator(store, { run }, createLogger('silent'));
    const result = await orchestrator.getHotels({
      city: ' Delhi ',
      minPrice: 5000,
      maxPrice: 6000,
      requestId: 'r1',
    });
    expect(run).toHaveBeenCalledOnce();
    expect(result.cache).toBe('MISS');
    expect(result.offers).toEqual([offer]);
  });

  it('does not run the workflow when the city is cached', async () => {
    const run = vi.fn<HotelWorkflowRunner['run']>();
    const { orchestrator, redis } = harness({ run });
    const store = new OfferStore(redis as unknown as Redis, 120);
    await store.save({
      city: 'delhi',
      offers: [offer],
      failedSuppliers: [],
      workflowId: 'hotel-offers-delhi',
      cache: true,
    });
    const result = await orchestrator.getHotels({ city: 'delhi', requestId: 'r2' });
    expect(run).not.toHaveBeenCalled();
    expect(result.cache).toBe('HIT');
    expect(result.offers).toEqual([offer]);
    expect(result.workflowId).toBe('hotel-offers-delhi');
  });

  it('wraps unexpected workflow errors', async () => {
    const { orchestrator } = harness({
      async run() {
        throw new Error('temporal down');
      },
    });
    await expect(orchestrator.getHotels({ city: 'delhi', requestId: 'r3' })).rejects.toMatchObject({
      code: 'ORCHESTRATION_FAILED',
    });
  });

  it('rethrows a known orchestration error', async () => {
    const { orchestrator } = harness({
      async run() {
        throw new OrchestrationError('Both suppliers are unavailable', 'SUPPLIERS_UNAVAILABLE');
      },
    });
    await expect(orchestrator.getHotels({ city: 'delhi', requestId: 'r4' })).rejects.toBeInstanceOf(
      OrchestrationError,
    );
  });
});
