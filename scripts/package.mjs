import { execFileSync } from 'node:child_process';

const output = 'hotel-offer-orchestrator.zip';

execFileSync(
  'zip',
  [
    '-r',
    output,
    '.',
    '-x',
    'node_modules/*',
    'node_modules/**',
    'dist/*',
    'dist/**',
    'coverage/*',
    'coverage/**',
    '.git/*',
    '.git/**',
    '*.zip',
    '.env',
  ],
  { stdio: 'inherit' },
);

process.stdout.write(`Wrote ${output}\n`);
