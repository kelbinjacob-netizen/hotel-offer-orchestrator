import type { RequestHandler } from 'express';
import { hotelsQuerySchema } from '../schemas/hotel.js';
import {
  outageBodySchema,
  supplierParamsSchema,
  supplierQuerySchema,
} from '../schemas/supplier.js';
import { HttpError } from '../utils/http-error.js';
import { formatZodError } from '../utils/validation.js';

export const validateHotelsQuery: RequestHandler = (req, res, next) => {
  const parsed = hotelsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    next(validationError(parsed.error));
    return;
  }
  res.locals.hotelsQuery = parsed.data;
  next();
};

export const validateSupplierQuery: RequestHandler = (req, res, next) => {
  const parsed = supplierQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    next(validationError(parsed.error));
    return;
  }
  res.locals.supplierQuery = parsed.data;
  next();
};

export const validateSupplierParams: RequestHandler = (req, res, next) => {
  const parsed = supplierParamsSchema.safeParse(req.params);
  if (!parsed.success) {
    next(validationError(parsed.error));
    return;
  }
  res.locals.supplierParams = parsed.data;
  next();
};

export const validateOutageBody: RequestHandler = (req, res, next) => {
  const parsed = outageBodySchema.safeParse(req.body);
  if (!parsed.success) {
    next(validationError(parsed.error));
    return;
  }
  res.locals.outageBody = parsed.data;
  next();
};

function validationError(error: Parameters<typeof formatZodError>[0]): HttpError {
  return new HttpError(400, 'VALIDATION_ERROR', 'Request validation failed', formatZodError(error));
}
