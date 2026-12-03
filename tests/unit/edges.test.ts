import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { toActivityError } from '../../src/temporal/activities/errors.js';
import { dedupeOffers } from '../../src/domain/dedupe.js';
import { createHotelsController } from '../../src/controllers/hotels.controller.js';
import { createSuppliersController } from '../../src/controllers/suppliers.controller.js';
import { createAdminController } from '../../src/controllers/admin.controller.js';
import { HealthService } from '../../src/services/health.service.js';
import { OfferStore } from '../../src/services/offer-store.js';
import { SupplierService } from '../../src/services/supplier.service.js';
import { runWithDedupedWorkflow } from '../../src/clients/temporal.js';
import { getEnv } from '../../src/config/env.js';
import { notFound } from '../../src/middlewares/not-found.js';
import { createRateLimiter } from '../../src/middlewares/rate-limit.js';
import { formatZodError } from '../../src/utils/validation.js';
import { SupplierHttpError } from '../../src/clients/supplier-http.js';
import type { HotelOrchestrator } from '../../src/services/hotel-orchestrator.js';
import { MemoryRedis } from '../helpers/memory-redis.js';
import { buildTestApp } from '../helpers/app.js';
import type { Redis } from 'ioredis';
import type { Request, Response } from 'express';
import { z } from 'zod';

describe('branch gaps', () => {
  it('sorts equal prices by name and ignores a worse duplicate', () => {
    const offers = dedupeOffers([
      {
        supplier: 'Supplier A',
        hotels: [
          { hotelId: '1', name: 'Beta', price: 100, city: 'delhi', commissionPct: 5 },
          { hotelId: '2', name: 'Alpha', price: 100, city: 'delhi', commissionPct: 5 },
          { hotelId: '3', name: 'Alpha', price: 100, city: 'delhi', commissionPct: 9 },
        ],
      },
    ]);
    expect(offers.map((offer) => offer.name)).toEqual(['Alpha', 'Beta']);
    expect(offers[0]?.commissionPct).toBe(5);
  });

  it('maps a non-error activity failure and a 429', () => {
    expect(toActivityError('supplierA', 'down').type).toBe('SupplierUnavailable');
    expect(toActivityError('supplierA', new SyntaxError('bad')).nonRetryable).toBe(true);
    expect(
      toActivityError('supplierA', new SupplierHttpError('supplierA', 429, 'slow')).nonRetryable,
    ).toBe(false);
    expect(
      toActivityError('supplierA', new SupplierHttpError('supplierA', 408, 'slow')).nonRetryable,
    ).toBe(false);
  });

  it('uses request as the path when a zod issue has none', () => {
    const parsed = z.string().safeParse(1);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(formatZodError(parsed.error)[0]?.path).toBe('request');
    }
  });

  it('reports a non-error health failure', async () => {
    const service = new HealthService(
      new SupplierService(),
      {
        async ping() {
          throw 'nope';
        },
      },
      { async check() {} },
    );
    const report = await service.live();
    expect(report.checks.redis.error).toBe('Check failed');
  });

  it('does not cache an empty partial save', async () => {
    const redis = new MemoryRedis();
    const store = new OfferStore(redis as unknown as Redis, 30);
    await store.save({
      city: 'goa',
      offers: [],
      failedSuppliers: ['supplierA'],
      workflowId: 'wf',
      cache: false,
    });
    expect(await store.readCache('goa')).toBeNull();
    expect(await store.queryByPrice('goa', {})).toEqual([]);
  });

  it('returns a workflow id when the start succeeds and wraps a non-error', async () => {
    const ok = await runWithDedupedWorkflow(
      { city: 'delhi', requestId: 'r' },
      {
        async start() {
          return { offers: [], failedSuppliers: [] };
        },
        async awaitExisting() {
          return { offers: [], failedSuppliers: [] };
        },
      },
    );
    expect(ok.workflowId).toBe('hotel-offers-delhi');

    await expect(
      runWithDedupedWorkflow(
        { city: 'delhi', requestId: 'r' },
        {
          async start() {
            throw 'nope';
          },
          async awaitExisting() {
            return { offers: [], failedSuppliers: [] };
          },
        },
      ),
    ).rejects.toThrow('Workflow failed');
  });

  it('caches parsed environment', () => {
    const env = getEnv();
    expect(getEnv()).toBe(env);
    expect(env.PORT).toBeGreaterThan(0);
  });

  it('refuses to serve hotels when validation was skipped', async () => {
    const hotels = createHotelsController({
      async getHotels() {
        throw new Error('should not run');
      },
    } as unknown as HotelOrchestrator);
    const suppliers = createSuppliersController(new SupplierService());
    const admin = createAdminController(new SupplierService());
    await expect(hotels.list({} as Request, { locals: {} } as Response)).rejects.toMatchObject({
      status: 500,
    });
    await expect(
      suppliers.list({} as Request, { locals: {} } as Response, 'supplierA'),
    ).rejects.toMatchObject({ status: 500 });
    expect(() => admin.setOutage({} as Request, { locals: {} } as Response)).toThrow(/validated/);
  });

  it('omits the request id when the 404 and 429 handlers have none', async () => {
    const missing = express();
    missing.use(notFound);
    const notFoundResponse = await request(missing).get('/nope');
    expect(notFoundResponse.status).toBe(404);
    expect(notFoundResponse.body.error.requestId).toBeUndefined();

    const limited = express();
    limited.use(createRateLimiter({ windowMs: 60_000, max: 1 }));
    limited.get('/x', (_req, res) => {
      res.status(200).send('ok');
    });
    await request(limited).get('/x');
    const blocked = await request(limited).get('/x');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.requestId).toBeUndefined();
    const health = await request(limited).get('/health');
    expect(health.status).toBe(404);
  });

  it('keeps a valid request id and replaces a bad one', async () => {
    const { http } = buildTestApp();
    const valid = await http.get('/health').set('x-request-id', 'trace-1');
    expect(valid.headers['x-request-id']).toBe('trace-1');
    const invalid = await http.get('/health').set('x-request-id', 'not valid');
    expect(invalid.headers['x-request-id']).not.toBe('not valid');
  });

  it('echoes an allowed origin from a list', async () => {
    const { http } = buildTestApp({ corsOrigin: 'https://a.example, https://b.example' });
    const response = await http.get('/health').set('Origin', 'https://b.example');
    expect(response.headers['access-control-allow-origin']).toBe('https://b.example');
  });
});
