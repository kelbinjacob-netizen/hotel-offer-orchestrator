import type { HotelOffer, SupplierHotel, SupplierLabel } from '../types/hotel.js';

export interface SupplierBatch {
  supplier: SupplierLabel;
  hotels: readonly SupplierHotel[];
}

/**
 * Keeps the cheaper offer for each hotel name.
 * Ties break to the lower commission, then to Supplier A.
 * Names are compared case-insensitively; the winning offer keeps its original name.
 */
export function dedupeOffers(batches: readonly SupplierBatch[]): HotelOffer[] {
  const best = new Map<string, HotelOffer>();

  for (const batch of batches) {
    for (const hotel of batch.hotels) {
      const name = hotel.name.trim();
      if (name.length === 0) {
        continue;
      }
      const candidate: HotelOffer = {
        name,
        price: hotel.price,
        supplier: batch.supplier,
        commissionPct: hotel.commissionPct,
      };
      const current = best.get(hotelKey(name));
      if (!current || isBetterOffer(candidate, current)) {
        best.set(hotelKey(name), candidate);
      }
    }
  }

  return [...best.values()].sort(compareOffers);
}

export function hotelKey(name: string): string {
  return name.trim().toLowerCase();
}

function isBetterOffer(candidate: HotelOffer, current: HotelOffer): boolean {
  if (candidate.price !== current.price) {
    return candidate.price < current.price;
  }
  if (candidate.commissionPct !== current.commissionPct) {
    return candidate.commissionPct < current.commissionPct;
  }
  return candidate.supplier === 'Supplier A' && current.supplier !== 'Supplier A';
}

function compareOffers(left: HotelOffer, right: HotelOffer): number {
  return left.price - right.price || left.name.localeCompare(right.name);
}
