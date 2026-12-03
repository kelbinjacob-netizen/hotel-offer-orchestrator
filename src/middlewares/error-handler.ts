import type { ErrorRequestHandler } from 'express';
import { HttpError, OrchestrationError } from '../utils/http-error.js';
import { supplierFailures } from '../utils/metrics.js';

interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const requestId = res.locals.requestId;
  const logger = res.locals.logger;
  recordSupplierOutage(error);
  const body = toErrorBody(error, requestId);

  logger?.error({ err: error, code: body.error.code, status: statusOf(error) }, 'Request failed');
  res.status(statusOf(error)).json(body);
};

function recordSupplierOutage(error: unknown): void {
  if (error instanceof OrchestrationError && error.code === 'SUPPLIERS_UNAVAILABLE') {
    supplierFailures.inc({ supplier: 'supplierA' });
    supplierFailures.inc({ supplier: 'supplierB' });
  }
}

function statusOf(error: unknown): number {
  if (error instanceof HttpError) {
    return error.status;
  }
  if (isJsonParseError(error)) {
    return 400;
  }
  if (error instanceof OrchestrationError) {
    return error.code === 'SUPPLIERS_UNAVAILABLE' ? 503 : 502;
  }
  return 500;
}

function toErrorBody(error: unknown, requestId: string | undefined): ErrorBody {
  if (error instanceof HttpError) {
    return envelope(error.code, error.message, requestId, error.details);
  }
  if (isJsonParseError(error)) {
    return envelope('INVALID_JSON', 'Request body must be valid JSON', requestId);
  }
  if (error instanceof OrchestrationError) {
    return envelope(error.code, error.message, requestId);
  }
  return envelope('INTERNAL', 'Internal server error', requestId);
}

function envelope(
  code: string,
  message: string,
  requestId: string | undefined,
  details?: unknown,
): ErrorBody {
  return {
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      ...(requestId === undefined ? {} : { requestId }),
    },
  };
}

function isJsonParseError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    'type' in error &&
    (error as { type?: string }).type === 'entity.parse.failed'
  );
}
