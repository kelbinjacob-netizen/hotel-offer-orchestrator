import { ApplicationFailure } from '@temporalio/common';
import { ZodError } from 'zod';
import { SupplierHttpError, SupplierTimeoutError } from '../../clients/supplier-http.js';
import type { SupplierKey } from '../../types/hotel.js';

export function toActivityError(supplier: SupplierKey, error: unknown): ApplicationFailure {
  if (error instanceof SupplierTimeoutError) {
    return ApplicationFailure.create({
      message: error.message,
      type: 'SupplierUnavailable',
      nonRetryable: false,
    });
  }

  if (error instanceof SupplierHttpError) {
    const retryable = error.status >= 500 || error.status === 429 || error.status === 408;
    return ApplicationFailure.create({
      message: error.message,
      type: retryable ? 'SupplierUnavailable' : 'SupplierBadRequest',
      nonRetryable: !retryable,
    });
  }

  if (error instanceof ZodError || error instanceof SyntaxError) {
    return ApplicationFailure.create({
      message: `Invalid payload from ${supplier}`,
      type: 'SupplierPayloadInvalid',
      nonRetryable: true,
    });
  }

  const message = error instanceof Error ? error.message : `Failed to call ${supplier}`;
  return ApplicationFailure.create({
    message,
    type: 'SupplierUnavailable',
    nonRetryable: false,
  });
}
