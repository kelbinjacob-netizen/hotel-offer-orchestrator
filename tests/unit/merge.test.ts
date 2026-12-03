import { describe, expect, it } from 'vitest';
import { mergeSupplierResults } from '../../src/domain/merge.js';

const hotel = {
  hotelId: 'a1',
  name: 'Holtin',
  price: 6000,
  city: 'delhi',
  commissionPct: 10,
};

describe('mergeSupplierResults', () => {
  it('records a rejected supplier and still dedupes the other', () => {
    const merged = mergeSupplierResults(
      { status: 'rejected', reason: new Error('down') },
      { status: 'fulfilled', value: [{ ...hotel, hotelId: 'b1', price: 5340, commissionPct: 20 }] },
    );
    expect(merged.failedSuppliers).toEqual(['supplierA']);
    expect(merged.offers).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
    ]);
  });

  it('records both failures and returns no offers', () => {
    const merged = mergeSupplierResults(
      { status: 'rejected', reason: new Error('a') },
      { status: 'rejected', reason: new Error('b') },
    );
    expect(merged.failedSuppliers).toEqual(['supplierA', 'supplierB']);
    expect(merged.offers).toEqual([]);
  });
});
