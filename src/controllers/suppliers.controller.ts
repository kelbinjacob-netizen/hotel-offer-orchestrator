import type { Request, Response } from 'express';
import type { SupplierKey } from '../types/hotel.js';
import type { SupplierService } from '../services/supplier.service.js';
import { HttpError } from '../utils/http-error.js';

export function createSuppliersController(suppliers: SupplierService) {
  return {
    async list(_req: Request, res: Response, supplier: SupplierKey): Promise<void> {
      const query = res.locals.supplierQuery;
      if (!query) {
        throw new HttpError(500, 'INTERNAL', 'Query was not validated');
      }
      res.status(200).json(suppliers.getHotels(supplier, query.city));
    },
  };
}
