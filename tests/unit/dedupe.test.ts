import { describe, expect, it } from 'vitest';
import { dedupeOffers } from '../../src/domain/dedupe.js';
import { listSupplierHotels } from '../../src/services/catalog.js';

const holtinA = {
  hotelId: 'a1',
  name: 'Holtin',
  price: 6000,
  city: 'delhi',
  commissionPct: 10,
};
const holtinB = {
  hotelId: 'b1',
  name: 'Holtin',
  price: 5340,
  city: 'delhi',
  commissionPct: 20,
};

describe('dedupeOffers', () => {
  it('keeps the cheaper overlapping hotel and the supplier it came from', () => {
    const offers = dedupeOffers([
      { supplier: 'Supplier A', hotels: [holtinA] },
      { supplier: 'Supplier B', hotels: [holtinB] },
    ]);
    expect(offers).toEqual([
      { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
    ]);
  });

  it('keeps a hotel that only one supplier returned', () => {
    const offers = dedupeOffers([
      {
        supplier: 'Supplier A',
        hotels: [
          {
            hotelId: 'a4',
            name: 'The Oberoi',
            price: 15000,
            city: 'delhi',
            commissionPct: 12,
          },
        ],
      },
      { supplier: 'Supplier B', hotels: [] },
    ]);
    expect(offers).toEqual([
      { name: 'The Oberoi', price: 15000, supplier: 'Supplier A', commissionPct: 12 },
    ]);
  });

  it('matches the brief sample inside the Delhi catalog', () => {
    const offers = dedupeOffers([
      { supplier: 'Supplier A', hotels: listSupplierHotels('supplierA', 'delhi') },
      { supplier: 'Supplier B', hotels: listSupplierHotels('supplierB', 'delhi') },
    ]);
    expect(offers).toEqual(
      expect.arrayContaining([
        { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
        { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      ]),
    );
    expect(new Set(offers.map((offer) => offer.name)).size).toBe(offers.length);
    expect(offers.map((offer) => offer.price)).toEqual(
      [...offers.map((offer) => offer.price)].sort((a, b) => a - b),
    );
  });

  it('breaks an equal price toward the lower commission, then Supplier A', () => {
    const shared = { hotelId: 'x', name: 'Nova', price: 1000, city: 'delhi', commissionPct: 10 };
    const lowerCommission = dedupeOffers([
      { supplier: 'Supplier A', hotels: [{ ...shared, commissionPct: 12 }] },
      { supplier: 'Supplier B', hotels: [{ ...shared, hotelId: 'y', commissionPct: 5 }] },
    ]);
    expect(lowerCommission[0]?.supplier).toBe('Supplier B');

    const sameCommission = dedupeOffers([
      { supplier: 'Supplier B', hotels: [{ ...shared, hotelId: 'y' }] },
      { supplier: 'Supplier A', hotels: [shared] },
    ]);
    expect(sameCommission[0]?.supplier).toBe('Supplier A');
  });

  it('treats names as the same hotel regardless of case and surrounding space', () => {
    const offers = dedupeOffers([
      { supplier: 'Supplier A', hotels: [{ ...holtinA, name: ' holtin ' }] },
      { supplier: 'Supplier B', hotels: [holtinB] },
    ]);
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ name: 'Holtin', price: 5340, supplier: 'Supplier B' });
  });

  it('skips a blank hotel name', () => {
    const offers = dedupeOffers([
      {
        supplier: 'Supplier A',
        hotels: [{ hotelId: 'a', name: '   ', price: 10, city: 'delhi', commissionPct: 1 }],
      },
    ]);
    expect(offers).toEqual([]);
  });

  it('returns an empty list when both batches are empty', () => {
    expect(
      dedupeOffers([
        { supplier: 'Supplier A', hotels: [] },
        { supplier: 'Supplier B', hotels: [] },
      ]),
    ).toEqual([]);
  });
});
