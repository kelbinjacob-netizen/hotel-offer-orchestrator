import { dedupeOffers } from './dedupe.js';
import type { SupplierBatch } from './dedupe.js';
import { SUPPLIER_LABELS, type SupplierHotel, type SupplierKey } from '../types/hotel.js';
import type { HotelWorkflowResult } from '../types/hotel.js';

export function mergeSupplierResults(
  supplierA: PromiseSettledResult<SupplierHotel[]>,
  supplierB: PromiseSettledResult<SupplierHotel[]>,
): HotelWorkflowResult {
  const failedSuppliers: SupplierKey[] = [];
  const batches: SupplierBatch[] = [];

  collect('supplierA', supplierA, batches, failedSuppliers);
  collect('supplierB', supplierB, batches, failedSuppliers);

  return {
    offers: dedupeOffers(batches),
    failedSuppliers,
  };
}

function collect(
  supplier: SupplierKey,
  result: PromiseSettledResult<SupplierHotel[]>,
  batches: SupplierBatch[],
  failedSuppliers: SupplierKey[],
): void {
  if (result.status === 'fulfilled') {
    batches.push({ supplier: SUPPLIER_LABELS[supplier], hotels: result.value });
    return;
  }
  failedSuppliers.push(supplier);
}
