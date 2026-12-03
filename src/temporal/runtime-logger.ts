import { DefaultLogger, Runtime, type LogEntry } from '@temporalio/worker';
import type { Logger } from '../utils/logger.js';

let installed = false;

export function installTemporalLogger(logger: Logger): void {
  if (installed) {
    return;
  }
  Runtime.install({
    logger: new DefaultLogger('INFO', (entry: LogEntry) => {
      const bindings = { temporal: true, ...(entry.meta ?? {}) };
      switch (entry.level) {
        case 'TRACE':
          logger.trace(bindings, entry.message);
          break;
        case 'DEBUG':
          logger.debug(bindings, entry.message);
          break;
        case 'WARN':
          logger.warn(bindings, entry.message);
          break;
        case 'ERROR':
          logger.error(bindings, entry.message);
          break;
        default:
          logger.info(bindings, entry.message);
      }
    }),
  });
  installed = true;
}
