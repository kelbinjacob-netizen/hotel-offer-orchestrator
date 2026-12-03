import { describe, expect, it } from 'vitest';
import {
  HealthService,
  summarizeLive,
  type CheckResult,
} from '../../src/services/health.service.js';
import { SupplierService } from '../../src/services/supplier.service.js';

const up: CheckResult = { status: 'up', latencyMs: 1 };

describe('HealthService', () => {
  it('reports every dependency when they are up', async () => {
    const service = new HealthService(
      new SupplierService(),
      {
        async ping() {
          return 'PONG';
        },
      },
      { async check() {} },
    );
    const report = await service.live();
    expect(report.status).toBe('ok');
    expect(report.httpStatus).toBe(200);
    expect(report.checks.supplierA.status).toBe('up');
    expect(report.checks.supplierB.status).toBe('up');
    expect(report.checks.redis.status).toBe('up');
    expect(report.checks.temporal.status).toBe('up');
  });

  it('degrades when a supplier is down and stays ready if Redis and Temporal are up', async () => {
    const suppliers = new SupplierService();
    suppliers.setOutage('supplierA', true);
    const service = new HealthService(
      suppliers,
      {
        async ping() {
          return 'PONG';
        },
      },
      { async check() {} },
    );
    const live = await service.live();
    const ready = await service.ready();
    expect(live.status).toBe('degraded');
    expect(live.httpStatus).toBe(503);
    expect(live.checks.supplierA.status).toBe('down');
    expect(ready.status).toBe('ready');
    expect(ready.httpStatus).toBe(200);
  });

  it('is down when Redis or Temporal is down', async () => {
    const service = new HealthService(
      new SupplierService(),
      {
        async ping() {
          throw new Error('Redis is unreachable');
        },
      },
      {
        async check() {
          throw new Error('Temporal is unreachable');
        },
      },
    );
    const live = await service.live();
    const ready = await service.ready();
    expect(live.status).toBe('down');
    expect(live.checks.redis.error).toBe('Redis is unreachable');
    expect(ready.status).toBe('not_ready');
    expect(ready.httpStatus).toBe(503);
  });

  it('rejects a ping that is not PONG', async () => {
    const service = new HealthService(
      new SupplierService(),
      {
        async ping() {
          return 'NO';
        },
      },
      { async check() {} },
    );
    const report = await service.live();
    expect(report.checks.redis.status).toBe('down');
  });
});

describe('summarizeLive', () => {
  it('prefers a core outage over a supplier outage', () => {
    expect(
      summarizeLive({
        supplierA: { status: 'down', latencyMs: 1 },
        supplierB: up,
        redis: { status: 'down', latencyMs: 1 },
        temporal: up,
      }).status,
    ).toBe('down');
  });
});
