import type { Request, Response } from 'express';
import type { SupplierService } from '../services/supplier.service.js';
import { HttpError } from '../utils/http-error.js';

export function createAdminController(suppliers: SupplierService) {
  return {
    list(_req: Request, res: Response): void {
      res.status(200).json(suppliers.snapshot());
    },
    setOutage(_req: Request, res: Response): void {
      const params = res.locals.supplierParams;
      const body = res.locals.outageBody;
      if (!params || !body) {
        throw new HttpError(500, 'INTERNAL', 'Request was not validated');
      }
      suppliers.setOutage(params.supplier, body.down);
      res.status(200).json({ supplier: params.supplier, down: body.down });
    },
  };
}
