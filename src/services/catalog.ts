import type { SupplierHotel, SupplierKey } from '../types/hotel.js';
import { normalizeCity } from '../types/hotel.js';

/**
 * Static supplier catalogs. Names overlap on purpose so dedupe has a real choice.
 * Prices are integer currency units, matching the brief.
 */
const CATALOG: Record<SupplierKey, readonly SupplierHotel[]> = {
  supplierA: [
    { hotelId: 'a1', name: 'Holtin', price: 6000, city: 'delhi', commissionPct: 10 },
    { hotelId: 'a2', name: 'Radison', price: 5900, city: 'delhi', commissionPct: 13 },
    { hotelId: 'a3', name: 'Taj Palace', price: 12000, city: 'delhi', commissionPct: 15 },
    { hotelId: 'a4', name: 'The Oberoi', price: 15000, city: 'delhi', commissionPct: 12 },
    { hotelId: 'a5', name: 'ITC Maurya', price: 9800, city: 'delhi', commissionPct: 11 },
    { hotelId: 'a6', name: 'Trident', price: 8200, city: 'mumbai', commissionPct: 10 },
    { hotelId: 'a7', name: 'Taj Lands End', price: 11000, city: 'mumbai', commissionPct: 12 },
    { hotelId: 'a8', name: 'The Oberoi Mumbai', price: 16000, city: 'mumbai', commissionPct: 11 },
  ],
  supplierB: [
    { hotelId: 'b1', name: 'Holtin', price: 5340, city: 'delhi', commissionPct: 20 },
    { hotelId: 'b2', name: 'Radison', price: 6400, city: 'delhi', commissionPct: 8 },
    { hotelId: 'b3', name: 'Taj Palace', price: 11500, city: 'delhi', commissionPct: 14 },
    { hotelId: 'b4', name: 'Leela Palace', price: 14000, city: 'delhi', commissionPct: 18 },
    { hotelId: 'b5', name: 'Hyatt Regency', price: 7200, city: 'delhi', commissionPct: 9 },
    { hotelId: 'b6', name: 'Trident', price: 7600, city: 'mumbai', commissionPct: 18 },
    { hotelId: 'b7', name: 'Taj Lands End', price: 12500, city: 'mumbai', commissionPct: 9 },
    { hotelId: 'b8', name: 'St Regis', price: 20000, city: 'mumbai', commissionPct: 15 },
  ],
};

export function listSupplierHotels(supplier: SupplierKey, city: string): SupplierHotel[] {
  const normalized = normalizeCity(city);
  return CATALOG[supplier]
    .filter((hotel) => hotel.city === normalized)
    .map((hotel) => ({ ...hotel }));
}
