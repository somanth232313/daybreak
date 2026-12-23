import { readFileSync } from 'node:fs';
import { audit } from '../src/audit.mjs';

try {
  if (!process.argv[2]) throw new Error('Usage: npm run audit -- runs/NAME/run.jsonl');
  console.table(audit(readFileSync(process.argv[2], 'utf8')));
  console.log('Time spans alone cannot establish unattended work or event eligibility.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
