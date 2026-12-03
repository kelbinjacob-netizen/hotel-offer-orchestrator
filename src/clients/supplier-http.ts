import { supplierListSchema } from '../schemas/supplier.js';
import type { SupplierHotel, SupplierKey } from '../types/hotel.js';

export interface SupplierGateway {
  fetchHotels(supplier: SupplierKey, city: string): Promise<SupplierHotel[]>;
}

export class SupplierHttpError extends Error {
  constructor(
    readonly supplier: SupplierKey,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'SupplierHttpError';
  }
}

export class SupplierTimeoutError extends Error {
  constructor(readonly supplier: SupplierKey) {
    super(`Timed out calling ${supplier}`);
    this.name = 'SupplierTimeoutError';
  }
}

export class SupplierHttpClient implements SupplierGateway {
  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async fetchHotels(supplier: SupplierKey, city: string): Promise<SupplierHotel[]> {
    const url = new URL(`/${supplier}/hotels`, this.baseUrl);
    url.searchParams.set('city', city);

    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (error) {
      if (isTimeout(error)) {
        throw new SupplierTimeoutError(supplier);
      }
      throw error;
    }

    if (!response.ok) {
      throw new SupplierHttpError(
        supplier,
        response.status,
        `${supplier} responded with HTTP ${response.status}`,
      );
    }

    let body: unknown;
    try {
      body = (await response.json()) as unknown;
    } catch {
      throw new SupplierHttpError(supplier, response.status, `${supplier} returned invalid JSON`);
    }

    return supplierListSchema.parse(body);
  }
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}
