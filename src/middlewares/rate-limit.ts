import rateLimit from 'express-rate-limit';
import type { RequestHandler } from 'express';

export function createRateLimiter(options: { windowMs: number; max: number }): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) =>
      req.path === '/health' ||
      req.path === '/ready' ||
      req.path === '/openapi.json' ||
      req.path === '/metrics' ||
      req.path.startsWith('/docs'),
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests',
          ...(res.locals.requestId ? { requestId: res.locals.requestId } : {}),
        },
      });
    },
  });
}
