import {
  Counter,
  Histogram,
  Registry,
  collectDefaultMetrics,
  prometheusContentType,
} from '@prometheus-io/client';

export const metricsRegistry = new Registry();

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'path', 'status'],
  registers: [metricsRegistry],
});

export const hotelCacheResults = new Counter({
  name: 'hotel_cache_results_total',
  help: 'Hotel search cache hits and misses',
  labelNames: ['result'],
  registers: [metricsRegistry],
});

export const supplierFailures = new Counter({
  name: 'supplier_failures_total',
  help: 'Supplier failures reported to the client after activity retries',
  labelNames: ['supplier'],
  registers: [metricsRegistry],
});

let processMetricsStarted = false;

export function collectProcessMetrics(): void {
  if (processMetricsStarted) {
    return;
  }
  collectDefaultMetrics({ register: metricsRegistry });
  processMetricsStarted = true;
}

export function renderMetrics(): Promise<string> {
  return metricsRegistry.metrics();
}

export { prometheusContentType };
