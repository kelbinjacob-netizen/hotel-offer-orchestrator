import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Logger } from '../utils/logger.js';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function requestContext(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const header = req.header('x-request-id');
    const requestId =
      header && REQUEST_ID_PATTERN.test(header.trim()) ? header.trim() : randomUUID();
    const requestLogger = logger.child({ requestId });
    res.locals.requestId = requestId;
    res.locals.logger = requestLogger;
    res.setHeader('x-request-id', requestId);

    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Math.round(Number(process.hrtime.bigint() - started) / 1_000_000);
      const bindings = {
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs,
      };
      if (res.statusCode >= 500) {
        requestLogger.error(bindings, 'Request completed');
        return;
      }
      if (res.statusCode >= 400) {
        requestLogger.warn(bindings, 'Request completed');
        return;
      }
      requestLogger.info(bindings, 'Request completed');
    });

    next();
  };
}
