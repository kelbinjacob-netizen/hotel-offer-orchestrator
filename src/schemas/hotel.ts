import { z } from 'zod';
import { citySchema, optionalPriceSchema } from './common.js';

export const hotelOfferSchema = z.object({
  name: z.string().trim().min(1),
  price: z.number().int().nonnegative(),
  supplier: z.enum(['Supplier A', 'Supplier B']),
  commissionPct: z.number().int().nonnegative().max(100),
});

export const hotelsQuerySchema = z
  .object({
    city: citySchema,
    minPrice: optionalPriceSchema,
    maxPrice: optionalPriceSchema,
  })
  .refine(
    (query) =>
      query.minPrice === undefined ||
      query.maxPrice === undefined ||
      query.minPrice <= query.maxPrice,
    {
      message: 'minPrice must be less than or equal to maxPrice',
      path: ['minPrice'],
    },
  );

export type HotelsQuery = z.infer<typeof hotelsQuerySchema>;
