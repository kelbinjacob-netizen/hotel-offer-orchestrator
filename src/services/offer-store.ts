import type { Redis } from 'ioredis';
import { PARTIAL_RESULT_TTL_SECONDS } from '../config/constants.js';
import { hotelOfferSchema } from '../schemas/hotel.js';
import type { HotelOffer, PriceRange, SupplierKey } from '../types/hotel.js';
import { normalizeCity } from '../types/hotel.js';
import { OfferStoreError } from '../utils/http-error.js';
import { z } from 'zod';

const cacheMetaSchema = z.object({
  failedSuppliers: z.array(z.enum(['supplierA', 'supplierB'])),
  workflowId: z.string().min(1),
  cachedAt: z.string().min(1),
});

export interface CacheMeta {
  failedSuppliers: SupplierKey[];
  workflowId: string;
  cachedAt: string;
}

export interface SaveOffersInput {
  city: string;
  offers: readonly HotelOffer[];
  failedSuppliers: readonly SupplierKey[];
  workflowId: string;
  cache: boolean;
}

/**
 * Deduped offers live in a Redis sorted set scored by price.
 * Price bounds are applied with ZRANGEBYSCORE, not in process.
 */
export class OfferStore {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  async readCache(city: string): Promise<CacheMeta | null> {
    const raw = await this.redis.get(this.metaKey(city));
    if (raw === null) {
      return null;
    }
    return this.parseMeta(raw);
  }

  async queryByPrice(city: string, range: PriceRange): Promise<HotelOffer[]> {
    const min = range.minPrice === undefined ? '-inf' : range.minPrice;
    const max = range.maxPrice === undefined ? '+inf' : range.maxPrice;
    const members = await this.redis.zrangebyscore(this.offersKey(city), min, max);
    return members.map((member) => this.parseOffer(member));
  }

  async save(input: SaveOffersInput): Promise<void> {
    const offersKey = this.offersKey(input.city);
    const metaKey = this.metaKey(input.city);
    const transaction = this.redis.multi();
    transaction.del(offersKey);
    transaction.del(metaKey);

    if (input.offers.length > 0) {
      const scoreMembers: Array<string | number> = [];
      for (const offer of input.offers) {
        scoreMembers.push(offer.price, JSON.stringify(offer));
      }
      transaction.zadd(offersKey, ...scoreMembers);
    }

    if (input.cache) {
      const meta: CacheMeta = {
        failedSuppliers: [...input.failedSuppliers],
        workflowId: input.workflowId,
        cachedAt: new Date().toISOString(),
      };
      transaction.set(metaKey, JSON.stringify(meta), 'EX', this.ttlSeconds);
      transaction.expire(offersKey, this.ttlSeconds);
    } else if (input.offers.length > 0) {
      transaction.expire(offersKey, PARTIAL_RESULT_TTL_SECONDS);
    }

    const results = await transaction.exec();
    if (results === null) {
      throw new OfferStoreError('Redis transaction was discarded');
    }
    for (const entry of results) {
      const failure = entry?.[0];
      if (failure) {
        throw failure;
      }
    }
  }

  private offersKey(city: string): string {
    return `hotels:${encodeURIComponent(normalizeCity(city))}:offers`;
  }

  private metaKey(city: string): string {
    return `hotels:${encodeURIComponent(normalizeCity(city))}:meta`;
  }

  private parseOffer(member: string): HotelOffer {
    const parsed: unknown = parseJson(member, 'Stored hotel offer is not valid JSON');
    const result = hotelOfferSchema.safeParse(parsed);
    if (!result.success) {
      throw new OfferStoreError('Stored hotel offer failed validation');
    }
    return {
      name: result.data.name,
      price: result.data.price,
      supplier: result.data.supplier,
      commissionPct: result.data.commissionPct,
    };
  }

  private parseMeta(raw: string): CacheMeta {
    const parsed: unknown = parseJson(raw, 'Stored cache metadata is not valid JSON');
    const result = cacheMetaSchema.safeParse(parsed);
    if (!result.success) {
      throw new OfferStoreError('Stored cache metadata failed validation');
    }
    return result.data;
  }
}

function parseJson(raw: string, message: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new OfferStoreError(message);
  }
}
