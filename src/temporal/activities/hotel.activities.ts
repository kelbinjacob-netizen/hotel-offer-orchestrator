import type { Logger } from '../../utils/logger.js';
import type { SupplierGateway } from '../../clients/supplier-http.js';
import type { OfferStore } from '../../services/offer-store.js';
import type { HotelActivities, SupplierCall, SupplierKey } from '../../types/hotel.js';
import { toActivityError } from './errors.js';

export function createActivities(deps: {
  suppliers: SupplierGateway;
  store: OfferStore;
  logger: Logger;
}): HotelActivities {
  return {
    fetchSupplierA: (input) => fetchSupplier('supplierA', input, deps),
    fetchSupplierB: (input) => fetchSupplier('supplierB', input, deps),
    saveDedupedOffers: async (input) => {
      const cache = input.failedSuppliers.length === 0;
      deps.logger.info(
        {
          requestId: input.requestId,
          city: input.city,
          count: input.offers.length,
          failedSuppliers: input.failedSuppliers,
          cache,
        },
        'Saving deduped hotel offers',
      );
      await deps.store.save({
        city: input.city,
        offers: input.offers,
        failedSuppliers: input.failedSuppliers,
        workflowId: input.workflowId,
        cache,
      });
    },
  };
}

async function fetchSupplier(
  supplier: SupplierKey,
  input: SupplierCall,
  deps: { suppliers: SupplierGateway; logger: Logger },
): Promise<Awaited<ReturnType<SupplierGateway['fetchHotels']>>> {
  deps.logger.info({ requestId: input.requestId, supplier, city: input.city }, 'Calling supplier');
  try {
    const hotels = await deps.suppliers.fetchHotels(supplier, input.city);
    deps.logger.info(
      { requestId: input.requestId, supplier, city: input.city, count: hotels.length },
      'Supplier responded',
    );
    return hotels;
  } catch (error) {
    deps.logger.warn(
      { requestId: input.requestId, supplier, city: input.city, err: error },
      'Supplier call failed',
    );
    throw toActivityError(supplier, error);
  }
}
