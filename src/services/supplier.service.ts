import { listSupplierHotels } from './catalog.js';
import { SUPPLIER_LABELS, type SupplierHotel, type SupplierKey } from '../types/hotel.js';
import { HttpError } from '../utils/http-error.js';

export class SupplierService {
  private readonly down = new Set<SupplierKey>();

  getHotels(supplier: SupplierKey, city: string): SupplierHotel[] {
    this.assertHealthy(supplier);
    return listSupplierHotels(supplier, city);
  }

  assertHealthy(supplier: SupplierKey): void {
    if (this.down.has(supplier)) {
      throw new HttpError(
        503,
        'SUPPLIER_UNAVAILABLE',
        `${SUPPLIER_LABELS[supplier]} is unavailable`,
      );
    }
  }

  setOutage(supplier: SupplierKey, down: boolean): void {
    if (down) {
      this.down.add(supplier);
      return;
    }
    this.down.delete(supplier);
  }

  isDown(supplier: SupplierKey): boolean {
    return this.down.has(supplier);
  }

  snapshot(): Record<SupplierKey, { down: boolean }> {
    return {
      supplierA: { down: this.down.has('supplierA') },
      supplierB: { down: this.down.has('supplierB') },
    };
  }
}
