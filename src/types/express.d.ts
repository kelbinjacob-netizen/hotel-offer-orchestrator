import type { Logger } from 'pino';
import type { HotelsQuery } from '../schemas/hotel.js';
import type { SupplierKey } from './hotel.js';
import type { OutageBody, SupplierQuery } from '../schemas/supplier.js';

declare global {
  namespace Express {
    interface Locals {
      requestId?: string;
      logger?: Logger;
      hotelsQuery?: HotelsQuery;
      supplierQuery?: SupplierQuery;
      supplierParams?: { supplier: SupplierKey };
      outageBody?: OutageBody;
    }
  }
}

export {};
