import { z } from 'zod';
import { citySchema } from './common.js';

export const supplierHotelSchema = z.object({
  hotelId: z.string().trim().min(1),
  name: z.string().trim().min(1),
  price: z.number().int().nonnegative(),
  city: z.string().trim().min(1),
  commissionPct: z.number().int().nonnegative().max(100),
});

export const supplierListSchema = z.array(supplierHotelSchema);

export const supplierQuerySchema = z.object({
  city: citySchema,
});

export const supplierParamsSchema = z.object({
  supplier: z.enum(['supplierA', 'supplierB']),
});

export const outageBodySchema = z.object({
  down: z.boolean(),
});

export type SupplierQuery = z.infer<typeof supplierQuerySchema>;
export type SupplierParams = z.infer<typeof supplierParamsSchema>;
export type OutageBody = z.infer<typeof outageBodySchema>;
