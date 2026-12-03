import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { OfferStore } from '../../src/services/offer-store.js';
import { OfferStoreError } from '../../src/utils/http-error.js';
import { MemoryRedis } from '../helpers/memory-redis.js';

const offers = [
  { name: 'Holtin', price: 5340, supplier: 'Supplier B' as const, commissionPct: 20 },
  { name: 'Radison', price: 5900, supplier: 'Supplier A' as const, commissionPct: 13 },
  { name: 'Hyatt Regency', price: 7200, supplier: 'Supplier B' as const, commissionPct: 9 },
  { name: 'Taj Palace', price: 11500, supplier: 'Supplier B' as const, commissionPct: 14 },
];

function storeWith(redis: MemoryRedis, ttl = 300): OfferStore {
  return new OfferStore(redis as unknown as Redis, ttl);
}

describe('OfferStore', () => {
  it('filters prices with ZRANGEBYSCORE and does not filter again in process', async () => {
    const redis = new MemoryRedis();
    const store = storeWith(redis);
    const spy = vi
      .spyOn(redis, 'zrangebyscore')
      .mockResolvedValue([JSON.stringify(offers[0]), JSON.stringify(offers[3])]);

    const result = await store.queryByPrice('delhi', { minPrice: 5000, maxPrice: 8000 });

    expect(spy).toHaveBeenCalledWith('hotels:delhi:offers', 5000, 8000);
    expect(result.map((offer) => offer.name)).toEqual(['Holtin', 'Taj Palace']);
  });

  it('uses open bounds when a price limit is omitted', async () => {
    const redis = new MemoryRedis();
    const store = storeWith(redis);
    const spy = vi.spyOn(redis, 'zrangebyscore');
    await store.queryByPrice('Delhi', { maxPrice: 6000 });
    expect(spy).toHaveBeenCalledWith('hotels:delhi:offers', '-inf', 6000);
  });

  it('returns only the inclusive score range from the sorted set', async () => {
    const redis = new MemoryRedis();
    const store = storeWith(redis);
    await store.save({
      city: 'delhi',
      offers,
      failedSuppliers: [],
      workflowId: 'hotel-offers-delhi',
      cache: true,
    });

    const filtered = await store.queryByPrice('delhi', { minPrice: 5340, maxPrice: 7200 });
    expect(filtered.map((offer) => offer.name)).toEqual(['Holtin', 'Radison', 'Hyatt Regency']);
    expect(await store.readCache('delhi')).toMatchObject({
      workflowId: 'hotel-offers-delhi',
      failedSuppliers: [],
    });
  });

  it('does not mark a partial result as cached', async () => {
    const redis = new MemoryRedis();
    const store = storeWith(redis);
    await store.save({
      city: 'delhi',
      offers: offers.slice(0, 1),
      failedSuppliers: ['supplierA'],
      workflowId: 'hotel-offers-delhi',
      cache: false,
    });
    expect(await store.readCache('delhi')).toBeNull();
    expect(await store.queryByPrice('delhi', {})).toHaveLength(1);
  });

  it('replaces the previous city set', async () => {
    const redis = new MemoryRedis();
    const store = storeWith(redis);
    await store.save({
      city: 'delhi',
      offers,
      failedSuppliers: [],
      workflowId: 'first',
      cache: true,
    });
    await store.save({
      city: 'delhi',
      offers: offers.slice(0, 1),
      failedSuppliers: [],
      workflowId: 'second',
      cache: true,
    });
    const result = await store.queryByPrice('delhi', {});
    expect(result).toHaveLength(1);
    expect((await store.readCache('delhi'))?.workflowId).toBe('second');
  });

  it('rejects a corrupt sorted-set member', async () => {
    const redis = new MemoryRedis();
    redis.seed('hotels:delhi:offers', 10, 'not-json');
    const store = storeWith(redis);
    await expect(store.queryByPrice('delhi', {})).rejects.toBeInstanceOf(OfferStoreError);
  });

  it('rejects a member that is JSON but not an offer', async () => {
    const redis = new MemoryRedis();
    redis.seed('hotels:delhi:offers', 10, JSON.stringify({ name: 1 }));
    const store = storeWith(redis);
    await expect(store.queryByPrice('delhi', {})).rejects.toBeInstanceOf(OfferStoreError);
  });

  it('rejects corrupt cache metadata and a failed command in the transaction', async () => {
    const redis = new MemoryRedis();
    redis.seedString('hotels:delhi:meta', '{"nope":true}');
    const store = storeWith(redis);
    await expect(store.readCache('delhi')).rejects.toBeInstanceOf(OfferStoreError);

    redis.execError = new Error('write failed');
    await expect(
      store.save({ city: 'delhi', offers, failedSuppliers: [], workflowId: 'wf', cache: true }),
    ).rejects.toThrow('write failed');
  });

  it('rejects a discarded transaction', async () => {
    const redis = new MemoryRedis();
    redis.failExec = true;
    const store = storeWith(redis);
    await expect(
      store.save({
        city: 'delhi',
        offers,
        failedSuppliers: [],
        workflowId: 'wf',
        cache: true,
      }),
    ).rejects.toBeInstanceOf(OfferStoreError);
  });
});
