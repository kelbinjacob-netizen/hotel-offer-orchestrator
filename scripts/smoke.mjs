const baseUrl = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:4317';

async function waitReady() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/ready`);
      if (response.ok) {
        return;
      }
    } catch {
      // The API is still starting.
    }
    await delay(1_000);
  }
  throw new Error(`API was not ready at ${baseUrl}/ready`);
}

async function call(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, headers: response.headers, body };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

await waitReady();

const supplierA = await call('/supplierA/hotels?city=delhi');
assert(supplierA.status === 200, 'supplier A should return 200');
assert(
  supplierA.body.some((hotel) => hotel.name === 'Holtin' && hotel.price === 6000),
  'supplier A Holtin should cost 6000',
);

const supplierB = await call('/supplierB/hotels?city=delhi');
assert(
  supplierB.body.some((hotel) => hotel.name === 'Holtin' && hotel.price === 5340),
  'supplier B Holtin should cost 5340',
);

const hotels = await call('/api/hotels?city=delhi');
assert(hotels.status === 200, `delhi hotels failed: ${hotels.status}`);
assert(hotels.headers.get('x-cache') === 'MISS', 'first delhi request should miss the cache');
const holtin = hotels.body.find((offer) => offer.name === 'Holtin');
const radison = hotels.body.find((offer) => offer.name === 'Radison');
assert(
  holtin?.price === 5340 && holtin.supplier === 'Supplier B',
  'Holtin should come from Supplier B',
);
assert(
  radison?.price === 5900 && radison.supplier === 'Supplier A',
  'Radison should come from Supplier A',
);
assert(
  new Set(hotels.body.map((offer) => offer.name)).size === hotels.body.length,
  'names should be unique',
);

const cached = await call('/api/hotels?city=delhi');
assert(cached.headers.get('x-cache') === 'HIT', 'second delhi request should hit the cache');

const filtered = await call('/api/hotels?city=delhi&minPrice=5000&maxPrice=8000');
assert(filtered.status === 200, 'filtered request should succeed');
assert(
  filtered.body.every((offer) => offer.price >= 5000 && offer.price <= 8000),
  'filtered prices should stay inside the range',
);
assert(
  filtered.body.some((offer) => offer.name === 'Holtin') &&
    filtered.body.every((offer) => offer.name !== 'Taj Palace'),
  'the range should keep Holtin and drop Taj Palace',
);

const empty = await call('/api/hotels?city=paris');
assert(
  empty.status === 200 && empty.body.length === 0,
  'an unknown city should return an empty list',
);

const invalid = await call('/api/hotels');
assert(invalid.status === 400, 'a missing city should be a 400');

const backwards = await call('/api/hotels?city=delhi&minPrice=20&maxPrice=1');
assert(backwards.status === 400, 'minPrice above maxPrice should be a 400');

await call('/supplierA/outage', {
  method: 'POST',
  body: JSON.stringify({ down: true }),
});
const partial = await call('/api/hotels?city=mumbai');
assert(partial.status === 200, 'a single supplier failure should still return offers');
assert(
  partial.headers.get('x-failed-suppliers') === 'supplierA',
  'the failed supplier should be named',
);
assert(
  partial.body.every((offer) => offer.supplier === 'Supplier B'),
  'partial results should only contain the healthy supplier',
);

const health = await call('/health');
assert(
  health.status === 503 && health.body.checks.supplierA.status === 'down',
  'health should show supplier A down',
);
const ready = await call('/ready');
assert(ready.status === 200, 'readiness should ignore a supplier outage');

await call('/supplierA/outage', {
  method: 'POST',
  body: JSON.stringify({ down: false }),
});
const docs = await call('/openapi.json');
assert(
  docs.status === 200 && docs.body.paths['/api/hotels'],
  'OpenAPI should describe /api/hotels',
);
assert(
  docs.body.paths['/api/admin/suppliers/{supplier}/outage'] === undefined,
  'the admin outage route should be gone',
);

const metrics = await call('/metrics');
assert(metrics.status === 200, 'metrics should be served');
assert(
  String(metrics.body).includes('hotel_cache_results_total'),
  'cache metric should be present',
);

process.stdout.write('Smoke checks passed\n');
