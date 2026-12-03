import { z } from 'zod';
import { MAX_PRICE } from '../config/constants.js';

export const citySchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[A-Za-z][A-Za-z -]*$/, 'City must contain only letters, spaces, and hyphens');

export const optionalPriceSchema = z.preprocess((value) => {
  if (value === undefined || value === '') {
    return undefined;
  }
  return value;
}, z.coerce.number().int().nonnegative().max(MAX_PRICE).optional());
