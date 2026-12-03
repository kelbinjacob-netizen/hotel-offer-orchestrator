import { pino, type Logger } from 'pino';
import { SERVICE_NAME } from '../config/constants.js';

export type { Logger };

export function createLogger(level: string): Logger {
  return pino({
    level,
    base: { service: SERVICE_NAME },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
  });
}
