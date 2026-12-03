import type { SupplierKey } from '../types/hotel.js';
import { SUPPLIER_KEYS } from '../types/hotel.js';
import type { SupplierService } from './supplier.service.js';

export interface CheckResult {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export interface LiveReport {
  status: 'ok' | 'degraded' | 'down';
  httpStatus: 200 | 503;
  checks: {
    supplierA: CheckResult;
    supplierB: CheckResult;
    redis: CheckResult;
    temporal: CheckResult;
  };
}

export interface ReadyReport {
  status: 'ready' | 'not_ready';
  httpStatus: 200 | 503;
  checks: {
    redis: CheckResult;
    temporal: CheckResult;
  };
}

export interface RedisPing {
  ping(): Promise<string>;
}

export interface TemporalProbe {
  check(): Promise<void>;
}

export class HealthService {
  constructor(
    private readonly suppliers: SupplierService,
    private readonly redis: RedisPing,
    private readonly temporal: TemporalProbe,
  ) {}

  async live(): Promise<LiveReport> {
    const [supplierA, supplierB, redis, temporal] = await Promise.all([
      this.probe(() => {
        this.suppliers.assertHealthy('supplierA');
      }),
      this.probe(() => {
        this.suppliers.assertHealthy('supplierB');
      }),
      this.probe(() => this.pingRedis()),
      this.probe(() => this.temporal.check()),
    ]);
    const checks = { supplierA, supplierB, redis, temporal };
    return { ...summarizeLive(checks), checks };
  }

  async ready(): Promise<ReadyReport> {
    const [redis, temporal] = await Promise.all([
      this.probe(() => this.pingRedis()),
      this.probe(() => this.temporal.check()),
    ]);
    const checks = { redis, temporal };
    const ready = redis.status === 'up' && temporal.status === 'up';
    return {
      status: ready ? 'ready' : 'not_ready',
      httpStatus: ready ? 200 : 503,
      checks,
    };
  }

  private async pingRedis(): Promise<void> {
    const reply = await this.redis.ping();
    if (reply !== 'PONG') {
      throw new Error('Redis ping failed');
    }
  }

  private async probe(check: () => Promise<void> | void): Promise<CheckResult> {
    const started = process.hrtime.bigint();
    try {
      await check();
      return { status: 'up', latencyMs: elapsedMs(started) };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: elapsedMs(started),
        error: error instanceof Error ? error.message : 'Check failed',
      };
    }
  }
}

export function summarizeLive(
  checks: LiveReport['checks'],
): Pick<LiveReport, 'status' | 'httpStatus'> {
  const coreDown = checks.redis.status === 'down' || checks.temporal.status === 'down';
  if (coreDown) {
    return { status: 'down', httpStatus: 503 };
  }
  const supplierDown = SUPPLIER_KEYS.some((key: SupplierKey) => checks[key].status === 'down');
  if (supplierDown) {
    return { status: 'degraded', httpStatus: 503 };
  }
  return { status: 'ok', httpStatus: 200 };
}

function elapsedMs(started: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - started) / 1_000_000);
}
