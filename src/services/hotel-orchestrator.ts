import type { Logger } from '../utils/logger.js';
import { OrchestrationError } from '../utils/http-error.js';
import type { OfferStore } from './offer-store.js';
import type {
  HotelOffer,
  HotelWorkflowInput,
  HotelWorkflowResult,
  PriceRange,
  SupplierKey,
} from '../types/hotel.js';
import { normalizeCity } from '../types/hotel.js';

export interface HotelWorkflowRunner {
  run(input: HotelWorkflowInput): Promise<HotelWorkflowResult & { workflowId: string }>;
}

export interface HotelQuery {
  city: string;
  minPrice?: number;
  maxPrice?: number;
  requestId: string;
}

export interface HotelQueryResult {
  offers: HotelOffer[];
  cache: 'HIT' | 'MISS';
  failedSuppliers: SupplierKey[];
  workflowId?: string;
}

export class HotelOrchestrator {
  constructor(
    private readonly store: OfferStore,
    private readonly workflows: HotelWorkflowRunner,
    private readonly logger: Logger,
  ) {}

  async getHotels(query: HotelQuery): Promise<HotelQueryResult> {
    const city = normalizeCity(query.city);
    const range: PriceRange = { minPrice: query.minPrice, maxPrice: query.maxPrice };
    const log = this.logger.child({ requestId: query.requestId, city });
    const cached = await this.store.readCache(city);

    if (cached) {
      const offers = await this.store.queryByPrice(city, range);
      log.info({ cache: 'HIT', count: offers.length }, 'Served hotel offers from Redis');
      return {
        offers,
        cache: 'HIT',
        failedSuppliers: cached.failedSuppliers,
        workflowId: cached.workflowId,
      };
    }

    try {
      const result = await this.workflows.run({ city, requestId: query.requestId });
      const offers = await this.store.queryByPrice(city, range);
      log.info(
        { cache: 'MISS', count: offers.length, failedSuppliers: result.failedSuppliers },
        'Served hotel offers from workflow',
      );
      return {
        offers,
        cache: 'MISS',
        failedSuppliers: result.failedSuppliers,
        workflowId: result.workflowId,
      };
    } catch (error) {
      if (error instanceof OrchestrationError) {
        throw error;
      }
      log.error({ err: error }, 'Hotel orchestration failed');
      throw new OrchestrationError('Failed to aggregate hotel offers', 'ORCHESTRATION_FAILED');
    }
  }
}
