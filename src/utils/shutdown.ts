import type { Logger } from './logger.js';

export interface ShutdownHook {
  name: string;
  close: () => Promise<void>;
}

export async function shutdown(hooks: readonly ShutdownHook[], logger: Logger): Promise<void> {
  logger.info('Shutting down');
  for (const hook of hooks) {
    try {
      await hook.close();
      logger.info({ hook: hook.name }, 'Closed resource');
    } catch (error) {
      logger.error({ hook: hook.name, err: error }, 'Failed to close resource');
    }
  }
}

export function createSignalHandler(
  run: () => Promise<void>,
  exit: (code: number) => void,
  logger: Logger,
): (signal: string) => void {
  let running = false;
  return (signal: string) => {
    if (running) {
      return;
    }
    running = true;
    logger.info({ signal }, 'Received shutdown signal');
    void run()
      .then(() => exit(0))
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Shutdown failed');
        exit(1);
      });
  };
}
