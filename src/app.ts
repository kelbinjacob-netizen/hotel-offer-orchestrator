import compression from 'compression';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createRateLimiter } from './middlewares/rate-limit.js';
import { errorHandler } from './middlewares/error-handler.js';
import { notFound } from './middlewares/not-found.js';
import { requestContext } from './middlewares/request-context.js';
import { createRouter, type RouteDeps } from './routes/index.js';
import type { Logger } from './utils/logger.js';

export interface AppDeps extends RouteDeps {
  logger: Logger;
  corsOrigin: string;
  rateLimit: { windowMs: number; max: number } | null;
}

export function createApp(deps: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
        },
      },
    }),
  );
  app.use(cors({ origin: parseCorsOrigin(deps.corsOrigin) }));
  app.use(compression());
  app.use(express.json({ limit: '32kb' }));
  app.use(requestContext(deps.logger));
  if (deps.rateLimit) {
    app.use(createRateLimiter(deps.rateLimit));
  }
  app.use(createRouter(deps));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

function parseCorsOrigin(value: string): string | string[] {
  if (value.trim() === '*') {
    return '*';
  }
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
