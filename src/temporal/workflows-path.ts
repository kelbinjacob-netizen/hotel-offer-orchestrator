import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function resolveWorkflowsPath(moduleUrl: string): string {
  const compiled = fileURLToPath(new URL('./workflows/index.js', moduleUrl));
  if (existsSync(compiled)) {
    return compiled;
  }
  return fileURLToPath(new URL('./workflows/index.ts', moduleUrl));
}
