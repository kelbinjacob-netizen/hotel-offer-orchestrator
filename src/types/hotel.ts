export const SUPPLIER_KEYS = ['supplierA', 'supplierB'] as const;

export type SupplierKey = (typeof SUPPLIER_KEYS)[number];

export const SUPPLIER_LABELS = {
  supplierA: 'Supplier A',
  supplierB: 'Supplier B',
} as const;

export type SupplierLabel = (typeof SUPPLIER_LABELS)[SupplierKey];

export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
  city: string;
  commissionPct: number;
}

export interface HotelOffer {
  name: string;
  price: number;
  supplier: SupplierLabel;
  commissionPct: number;
}

export interface PriceRange {
  minPrice?: number;
  maxPrice?: number;
}

export interface SupplierCall {
  city: string;
  requestId: string;
}

export interface HotelWorkflowInput {
  city: string;
  requestId: string;
}

export interface HotelWorkflowResult {
  offers: HotelOffer[];
  failedSuppliers: SupplierKey[];
}

export interface SaveActivityInput {
  city: string;
  offers: HotelOffer[];
  failedSuppliers: SupplierKey[];
  workflowId: string;
  requestId: string;
}

export interface HotelActivities {
  fetchSupplierA(input: SupplierCall): Promise<SupplierHotel[]>;
  fetchSupplierB(input: SupplierCall): Promise<SupplierHotel[]>;
  saveDedupedOffers(input: SaveActivityInput): Promise<void>;
}

export function normalizeCity(city: string): string {
  return city.trim().toLowerCase();
}
