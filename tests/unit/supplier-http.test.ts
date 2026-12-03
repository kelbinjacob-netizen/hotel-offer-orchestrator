import { describe, expect, it, vi } from 'vitest';
import {
  SupplierHttpClient,
  SupplierHttpError,
  SupplierTimeoutError,
} from '../../src/clients/supplier-http.js';
import { toActivityError } from '../../src/temporal/activities/errors.js';
import { ZodError } from 'zod';

const hotel = {
  hotelId: 'a1',
  name: 'Holtin',
  price: 6000,
  city: 'delhi',
  commissionPct: 10,
};

function client(fetchImpl: typeof fetch): SupplierHttpClient {
  return new SupplierHttpClient('https://suppliers.test', 1000, fetchImpl);
}

describe('SupplierHttpClient', () => {
  it('parses a supplier payload', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json([hotel]));
    const hotels = await client(fetchImpl).fetchHotels('supplierA', 'delhi');
    expect(hotels).toEqual([hotel]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://suppliers.test/supplierA/hotels?city=delhi',
    );
  });

  it('raises a supplier HTTP error for a non-2xx response', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('nope', { status: 503 }));
    await expect(client(fetchImpl).fetchHotels('supplierB', 'delhi')).rejects.toBeInstanceOf(
      SupplierHttpError,
    );
  });

  it('maps an abort to a timeout', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      const error = new Error('timed out');
      error.name = 'TimeoutError';
      throw error;
    });
    await expect(client(fetchImpl).fetchHotels('supplierA', 'delhi')).rejects.toBeInstanceOf(
      SupplierTimeoutError,
    );
  });

  it('rejects a response that is not JSON and rethrows transport errors', async () => {
    const invalid = vi.fn<typeof fetch>(async () => new Response('not-json', { status: 200 }));
    await expect(client(invalid).fetchHotels('supplierA', 'delhi')).rejects.toBeInstanceOf(
      SupplierHttpError,
    );

    const transport = vi.fn<typeof fetch>(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(client(transport).fetchHotels('supplierA', 'delhi')).rejects.toThrow(
      'ECONNREFUSED',
    );
  });

  it('rejects an invalid payload', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json([{ hotelId: 'a1' }]));
    await expect(client(fetchImpl).fetchHotels('supplierA', 'delhi')).rejects.toBeInstanceOf(
      ZodError,
    );
  });
});

describe('toActivityError', () => {
  it('retries server errors and does not retry bad payloads', () => {
    const unavailable = toActivityError(
      'supplierA',
      new SupplierHttpError('supplierA', 503, 'down'),
    );
    const badRequest = toActivityError('supplierA', new SupplierHttpError('supplierA', 400, 'bad'));
    const timeout = toActivityError('supplierB', new SupplierTimeoutError('supplierB'));
    const payload = toActivityError('supplierA', new ZodError([]));
    expect(unavailable.nonRetryable).toBe(false);
    expect(unavailable.type).toBe('SupplierUnavailable');
    expect(badRequest.nonRetryable).toBe(true);
    expect(badRequest.type).toBe('SupplierBadRequest');
    expect(timeout.nonRetryable).toBe(false);
    expect(payload.nonRetryable).toBe(true);
    expect(payload.type).toBe('SupplierPayloadInvalid');
  });
});
