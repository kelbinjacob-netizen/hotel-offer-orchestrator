const baseUrl = process.env.LOAD_BASE_URL ?? 'http://127.0.0.1:4317';

const { default: autocannon } = await import('autocannon');

const result = await autocannon({
  url: `${baseUrl}/api/hotels?city=delhi`,
  connections: 10,
  amount: 50,
  title: 'GET /api/hotels?city=delhi',
});

process.stdout.write(
  [
    `requests/sec avg ${result.requests.average}`,
    `latency p50 ${result.latency.p50} ms`,
    `latency p99 ${result.latency.p99} ms`,
    `errors ${result.errors}`,
    `timeouts ${result.timeouts}`,
    `non-2xx ${result.non2xx}`,
  ].join('\n') + '\n',
);

if (result.errors > 0 || result.non2xx > 0) {
  process.exitCode = 1;
}
