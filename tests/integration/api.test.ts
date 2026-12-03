import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { notFound } from '../../src/middlewares/not-found.js';
import { requestContext } from '../../src/middlewares/request-context.js';
import { resolveWorkflowsPath } from '../../src/temporal/workflows-path.js';
import { createLogger } from '../../src/utils/logger.js';
import { buildTestApp } from '../helpers/app.js';

describe('HTTP API', () => {
  it('returns the deduped Delhi list and then serves a price filter from cache', async () => {
    const { http, workflowCalls } = buildTestApp();
    const first = await http.get('/api/hotels?city=delhi').expect(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.body).toEqual(
      expect.arrayContaining([
        { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
        { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      ]),
    );
    expect(new Set(first.body.map((offer: { name: string }) => offer.name)).size).toBe(
      first.body.length,
    );
    const prices = first.body.map((offer: { price: number }) => offer.price);
    expect(prices).toEqual([...prices].sort((left, right) => left - right));

    const filtered = await http
      .get('/api/hotels?city=delhi&minPrice=5000&maxPrice=8000')
      .expect(200);
    expect(filtered.headers['x-cache']).toBe('HIT');
    expect(filtered.body.map((offer: { name: string }) => offer.name)).toEqual([
      'Holtin',
      'Radison',
      'Hyatt Regency',
    ]);
    expect(workflowCalls()).toBe(1);
    expect(filtered.headers['x-request-id']).toBeTruthy();
  });

  it('treats city case as the same catalog and the same cache key', async () => {
    const { http, workflowCalls } = buildTestApp();
    const lower = await http.get('/api/hotels?city=delhi').expect(200);
    const upper = await http.get('/api/hotels?city=Delhi').expect(200);
    expect(upper.body).toEqual(lower.body);
    expect(upper.headers['x-cache']).toBe('HIT');
    expect(workflowCalls()).toBe(1);
  });

  it('toggles a supplier from the supplier outage route', async () => {
    const { http } = buildTestApp();
    await http.post('/supplierA/outage').send({ down: true }).expect(200);
    const down = await http.get('/supplierA/hotels?city=delhi').expect(503);
    expect(down.body.error.code).toBe('SUPPLIER_UNAVAILABLE');
    await http.post('/supplierA/outage').send({ down: false }).expect(200);
    await http.get('/supplierA/hotels?city=delhi').expect(200);
  });

  it('returns an empty list for a city with no hotels', async () => {
    const { http } = buildTestApp();
    const response = await http.get('/api/hotels?city=paris').expect(200);
    expect(response.body).toEqual([]);
    const again = await http.get('/api/hotels?city=paris').expect(200);
    expect(again.headers['x-cache']).toBe('HIT');
  });

  it('returns partial results when one supplier is down and does not cache them', async () => {
    const { http, suppliers, workflowCalls } = buildTestApp();
    await http.post('/supplierA/outage').send({ down: true }).expect(200);
    const partial = await http.get('/api/hotels?city=delhi').expect(200);
    expect(partial.headers['x-failed-suppliers']).toBe('supplierA');
    expect(partial.headers['x-cache']).toBe('MISS');
    expect(
      partial.body.every((offer: { supplier: string }) => offer.supplier === 'Supplier B'),
    ).toBe(true);
    expect(partial.body).toEqual(
      expect.arrayContaining([
        { name: 'Holtin', price: 5340, supplier: 'Supplier B', commissionPct: 20 },
      ]),
    );

    suppliers.setOutage('supplierA', false);
    const restored = await http.get('/api/hotels?city=delhi').expect(200);
    expect(restored.headers['x-cache']).toBe('MISS');
    expect(restored.body).toEqual(
      expect.arrayContaining([
        { name: 'Radison', price: 5900, supplier: 'Supplier A', commissionPct: 13 },
      ]),
    );
    expect(workflowCalls()).toBe(2);
  });

  it('returns 503 when both suppliers are down', async () => {
    const { http } = buildTestApp();
    await http.post('/supplierA/outage').send({ down: true });
    await http.post('/supplierB/outage').send({ down: true });
    const response = await http.get('/api/hotels?city=delhi').expect(503);
    expect(response.body.error.code).toBe('SUPPLIERS_UNAVAILABLE');
  });

  it('validates hotel queries', async () => {
    const { http } = buildTestApp();
    const missing = await http.get('/api/hotels').expect(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');
    const range = await http.get('/api/hotels?city=delhi&minPrice=20&maxPrice=10').expect(400);
    expect(range.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('serves supplier catalogs and a supplier outage', async () => {
    const { http } = buildTestApp();
    const supplierA = await http.get('/supplierA/hotels?city=delhi').expect(200);
    expect(supplierA.body[0]).toMatchObject({
      hotelId: 'a1',
      name: 'Holtin',
      price: 6000,
      city: 'delhi',
    });
    await http.get('/supplierB/hotels').expect(400);
    await http.post('/supplierA/outage').send({ down: 'yes' }).expect(400);
    await http.post('/supplierA/outage').send({ down: true }).expect(200);
    const down = await http.get('/supplierA/hotels?city=delhi').expect(503);
    expect(down.body.error.code).toBe('SUPPLIER_UNAVAILABLE');
    const flags = await http.get('/api/admin/suppliers').expect(200);
    expect(flags.body.supplierA.down).toBe(true);
  });

  it('reports health, readiness, docs, and unknown routes', async () => {
    const { http } = buildTestApp();
    const health = await http.get('/health').expect(200);
    expect(health.body.checks.supplierA.status).toBe('up');
    expect(health.body.checks.redis.status).toBe('up');
    await http.get('/ready').expect(200);
    const docs = await http.get('/docs/').expect(200);
    expect(docs.text).toContain('swagger');
    const spec = await http.get('/openapi.json').expect(200);
    expect(spec.body.paths['/api/hotels']).toBeTruthy();
    expect(spec.body.paths['/supplierA/hotels']).toBeTruthy();
    expect(spec.body.paths['/supplierA/outage']).toBeTruthy();
    const missing = await http.get('/missing').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    const metrics = await http.get('/metrics').expect(200);
    expect(metrics.text).toContain('hotel_cache_results_total');
    expect(metrics.text).toContain('http_request_duration_seconds');
    const root = await http.get('/').expect(200);
    expect(root.body.hotels).toContain('/api/hotels');
  });

  it('returns 503 from health when a supplier is down without failing readiness', async () => {
    const { http } = buildTestApp();
    await http.post('/supplierB/outage').send({ down: true });
    const down = await http.get('/health');
    const ready = await http.get('/ready');
    expect(down.status).toBe(503);
    expect(ready.status).toBe(200);
  });

  it('returns 503 when a core dependency is down', async () => {
    const { http } = buildTestApp({ redisUp: false, temporalUp: false });
    const health = await http.get('/health');
    const ready = await http.get('/ready');
    expect(health.status).toBe(503);
    expect(ready.status).toBe(503);
  });

  it('rejects invalid JSON and rate limits repeated calls', async () => {
    const { http } = buildTestApp();
    const invalid = await http
      .post('/supplierA/outage')
      .set('Content-Type', 'application/json')
      .send('{');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_JSON');

    const limited = buildTestApp({ rateLimit: { windowMs: 60_000, max: 2 } });
    await limited.http.get('/supplierA/hotels?city=delhi').expect(200);
    await limited.http.get('/supplierA/hotels?city=delhi').expect(200);
    const blocked = await limited.http.get('/supplierA/hotels?city=delhi').expect(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    await limited.http.get('/health').expect(200);
  });

  it('sends a security header', async () => {
    const { http } = buildTestApp();
    const response = await http.get('/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('error middleware', () => {
  it('hides unexpected error details', async () => {
    const app = express();
    app.use(requestContext(createLogger('silent')));
    app.get('/boom', () => {
      throw new Error('database password leaked');
    });
    app.use(notFound);
    app.use(errorHandler);
    const response = await request(app).get('/boom').expect(500);
    expect(response.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(response.body)).not.toContain('password');
  });
});

describe('resolveWorkflowsPath', () => {
  it('points at the workflow entry next to the worker', () => {
    const workerUrl = new URL('../../src/temporal/worker.ts', import.meta.url).href;
    expect(resolveWorkflowsPath(workerUrl)).toMatch(/src\/temporal\/workflows\/index\.ts$/);
  });

  it('prefers the compiled workflow bundle when it exists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'workflows-'));
    mkdirSync(join(dir, 'workflows'));
    const compiled = join(dir, 'workflows', 'index.js');
    writeFileSync(compiled, 'export {};\n');
    const moduleUrl = pathToFileURL(join(dir, 'worker.js')).href;
    expect(resolveWorkflowsPath(moduleUrl)).toBe(compiled);
  });
});
