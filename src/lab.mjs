import { spawnSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { combinations, mutate } from './faults.mjs';

export function temporary(action) {
  const dir = mkdtempSync(join(tmpdir(), 'daybreak-'));
  try { return action(dir); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

export function execute(dir, args) {
  const flags = ['--permission', '--allow-fs-read=' + dir, '--max-old-space-size=96'];
  const output = join(dir, 'trial.log');
  const fd = openSync(output, 'wx');
  try {
    const result = spawnSync(process.execPath, [...flags, ...args], {
      cwd: dir, stdio: ['ignore', fd, 'ignore'], env: { TZ: 'UTC' }, timeout: 6000, killSignal: 'SIGKILL'
    });
    if (result.error || result.signal) throw new Error('Trial timed out or process failed');
    return { status: result.status, stdout: readFileSync(output, 'utf8') };
  } finally { closeSync(fd); }
}

export function suite(target, source, extra = '') {
  return temporary(dir => {
    writeFileSync(join(dir, target.module), source);
    writeFileSync(join(dir, target.tests), target.suite);
    const args = ['--test', '--test-isolation=none', '--test-reporter=tap', target.tests];
    if (extra) {
      writeFileSync(join(dir, 'daybreak.test.mjs'), extra);
      args.push('daybreak.test.mjs');
    }
    const { status, stdout } = execute(dir, args);
    const passed = Number(stdout.match(/^# pass (\d+)$/m)?.[1] ?? 0);
    const failed = Number(stdout.match(/^# fail (\d+)$/m)?.[1] ?? 0);
    // Node reports the file itself as a passing test if it registers no tests.
    const empty = !extra && passed === 1 && stdout.includes('# Subtest: ' + target.tests + '\n');
    if (status === 0 && passed && !failed && !empty) return { outcome: 'pass', passed };
    if (status === 1 && failed && stdout.includes('ERR_ASSERTION')) {
      return { outcome: 'caught', passed, failed };
    }
    throw new Error('Expected node:test assertions in ' + target.tests + '. Check imports, syntax and runtime errors.');
  });
}

export function witnesses(target, fault) {
  const rows = combinations(target.contracts[fault.name].inputs);
  return temporary(dir => {
    writeFileSync(join(dir, target.module), target.source);
    writeFileSync(join(dir, 'changed.mjs'), mutate(target.source, fault));
    const probe = `import * as base from './${target.module}';
import * as changed from './changed.mjs';
const rows = ${JSON.stringify(rows)};
const index = ${JSON.stringify(fault.name)};
const simple = v => typeof v === 'boolean' || (Number.isSafeInteger(v) && !Object.is(v, -0));
const evidence = [];
for (const args of rows) {
  try {
    const expected = base[index](...args);
    const actual = changed[index](...args);
    if (simple(expected) && simple(actual) && expected !== actual) {
      evidence.push({args, expected, actual});
    }
  } catch { /* Outside the function's supported domain. */ }
}
process.stdout.write(JSON.stringify(evidence));`;
    writeFileSync(join(dir, 'probe.mjs'), probe);
    const run = execute(dir, ['probe.mjs']);
    if (run.status) throw new Error('Boundary search failed');
    return JSON.parse(run.stdout);
  });
}

export function testFile(target, cases) {
  if (!cases.length) return '';
  const lines = [
    "import { test } from 'node:test';",
    "import assert from 'node:assert/strict';",
    `import * as subject from './${target.module}';`
  ];
  for (const { name, args, expected } of cases) {
    const call = name + '(' + args.join(', ') + ')';
    lines.push('', `test('${call} returns ${expected}', () => {`,
      `  assert.equal(subject.${call}, ${expected});`, '});');
  }
  return lines.join('\n') + '\n';
}

export function prove(target, fault, example) {
  const extra = testFile(target, [{ name: fault.name, ...example }]);
  const base = suite(target, target.source, extra);
  const changed = suite(target, mutate(target.source, fault), extra);
  return base.outcome === 'pass' && changed.outcome === 'caught' && changed.failed === 1;
}
