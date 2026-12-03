import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.ts'],
      exclude: [
        'src/server.ts',
        'src/temporal/worker.ts',
        'src/temporal/runtime-logger.ts',
        'src/clients/redis.ts',
        'src/docs/openapi.ts',
        'src/temporal/workflows/**',
        // The workflow source runs inside Temporal's isolate. Vitest's V8
        // coverage cannot see it. tests/workflow executes that file.
      ],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 85,
        branches: 93,
      },
    },
  },
});
