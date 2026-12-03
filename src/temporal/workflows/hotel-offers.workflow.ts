import {
  ApplicationFailure,
  log,
  proxyActivities,
  upsertMemo,
  workflowInfo,
  type ActivityOptions,
} from '@temporalio/workflow';
import { SUPPLIERS_UNAVAILABLE } from '../../config/constants.js';
import { mergeSupplierResults } from '../../domain/merge.js';
import type {
  HotelActivities,
  HotelWorkflowInput,
  HotelWorkflowResult,
} from '../../types/hotel.js';

const supplierActivityOptions: ActivityOptions = {
  startToCloseTimeout: '8 seconds',
  scheduleToCloseTimeout: '25 seconds',
  retry: {
    maximumAttempts: 3,
    initialInterval: '200 milliseconds',
    backoffCoefficient: 2,
    maximumInterval: '2 seconds',
    nonRetryableErrorTypes: ['SupplierBadRequest', 'SupplierPayloadInvalid'],
  },
};

const { fetchSupplierA, fetchSupplierB } =
  proxyActivities<HotelActivities>(supplierActivityOptions);

const { saveDedupedOffers } = proxyActivities<HotelActivities>({
  startToCloseTimeout: '8 seconds',
  scheduleToCloseTimeout: '20 seconds',
  retry: {
    maximumAttempts: 3,
    initialInterval: '200 milliseconds',
    backoffCoefficient: 2,
  },
});

export async function hotelOffersWorkflow(input: HotelWorkflowInput): Promise<HotelWorkflowResult> {
  upsertMemo({ city: input.city });
  log.info('Aggregating hotel offers', { city: input.city, requestId: input.requestId });

  const [supplierA, supplierB] = await Promise.allSettled([
    fetchSupplierA(input),
    fetchSupplierB(input),
  ]);

  logRejection('supplierA', supplierA, input);
  logRejection('supplierB', supplierB, input);

  const merged = mergeSupplierResults(supplierA, supplierB);

  if (merged.failedSuppliers.length === 2) {
    log.error('Both suppliers failed', { city: input.city, requestId: input.requestId });
    throw ApplicationFailure.nonRetryable('Both suppliers failed', SUPPLIERS_UNAVAILABLE);
  }

  if (merged.failedSuppliers.length === 1) {
    log.warn('Continuing with partial supplier results', {
      city: input.city,
      failedSuppliers: merged.failedSuppliers,
      requestId: input.requestId,
    });
  }

  await saveDedupedOffers({
    city: input.city,
    offers: merged.offers,
    failedSuppliers: merged.failedSuppliers,
    workflowId: workflowInfo().workflowId,
    requestId: input.requestId,
  });

  log.info('Aggregated hotel offers', {
    city: input.city,
    count: merged.offers.length,
    requestId: input.requestId,
  });

  return merged;
}

function logRejection(
  supplier: 'supplierA' | 'supplierB',
  result: PromiseSettledResult<unknown>,
  input: HotelWorkflowInput,
): void {
  if (result.status === 'fulfilled') {
    return;
  }
  const message =
    result.reason instanceof Error ? result.reason.message : 'Supplier activity failed';
  log.warn('Supplier activity failed', {
    supplier,
    city: input.city,
    requestId: input.requestId,
    message,
  });
}
