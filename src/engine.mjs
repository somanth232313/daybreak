import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { due, finished, withinBudget } from '../policy/shift.mjs';
import { plan, mutate } from './faults.mjs';
import { suite, witnesses, prove, testFile } from './lab.mjs';
import { journal, save } from './journal.mjs';
import { propose, providers, sonar } from './live.mjs';
import { report } from './report.mjs';

export function patch(file) {
  const lines = file.trimEnd().split('\n');
  return ['diff --git a/daybreak.test.mjs b/daybreak.test.mjs', 'new file mode 100644',
    '--- /dev/null', '+++ b/daybreak.test.mjs', `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map(line => '+' + line), ''].join('\n');
}

export function examples(rows) {
  const unique = new Map();
  for (const row of rows.filter(r => r.event === 'result' && r.outcome === 'improved')) {
    const { args, expected } = row.choice;
    unique.set(JSON.stringify([row.name, args]), { name: row.name, args, expected });
  }
  return [...unique.values()];
}

async function evaluate(ctx, fault) {
  const { target, log, api, options } = ctx;
  const { step } = log;
  const { id, name, before, after, code } = fault;
  const trial = await step(id, 'trial', () => suite(target, mutate(target.source, fault)));
  if (trial.outcome === 'caught') return { outcome: 'caught' };
  const { choices } = await step(id, 'search', () => ({
    choices: witnesses(target, fault).slice(0, 8)
  }));
  if (!choices.length) return { outcome: 'open', note: 'No difference in the specified input domain. Expand it or check for equivalent behavior.' };
  const rule = target.contracts[name].rule;
  let proposal = { choice: choices[0], note: 'Observed behavior. Confirm the expected result against the rule.' };
  if (options.live) {
    const used = log.entries.filter(r => r.event === 'reserve' && r.job !== id).length;
    if (!withinBudget(used, options.limit)) return { outcome: 'open', note: 'AI case limit reached.' };
    await step(id, 'reserve', () => ({}));
    const gate = await step(id, 'sonar.main', () => ctx.gate(options.project, options.region));
    proposal = await propose(api, step, id, { choices, name, before, after, code, rule, gate });
  }
  if (!proposal.choice) return { outcome: 'open', note: proposal.note };
  const proof = await step(id, 'replay', () => ({
    outcome: prove(target, fault, proposal.choice) ? 'verified' : 'inconclusive'
  }));
  if (proof.outcome !== 'verified') return { outcome: 'open', note: 'The proposed assertion failed the replay check.' };
  return { outcome: 'improved', ...proposal };
}

async function waitUntil(when, id, log) {
  if (due(Date.now(), when)) return;
  log.record('scheduled', { job: id, note: new Date(when).toISOString() });
  while (!due(Date.now(), when)) await sleep(Math.min(60000, Math.max(1, when - Date.now())));
}

async function work(ctx, faults, start) {
  const { log, options } = ctx;
  for (const [index, fault] of faults.entries()) {
    const { id, name, line, before, after } = fault;
    if (log.entries.some(r => r.event === 'result' && r.job === id)) continue;
    await waitUntil(start + Math.ceil(options.duration * index / Math.max(1, faults.length - 1)), id, log);
    await log.step(id, 'begin', () => ({ note: name }));
    const result = await evaluate(ctx, fault);
    log.record('result', { job: id, name, line, before, after, ...result });
  }
  if (!finished(Date.now() - start, options.duration, 0)) await waitUntil(start + options.duration, 'final', log);
}

function exportRun(ctx) {
  const { log, dir, options, target } = ctx;
  const rows = log.entries;
  const completed = rows.at(-1).event === 'complete';
  const available = completed && (!options.live || rows.at(-1).gate === 'OK');
  const file = testFile(target, examples(rows));
  const diff = file && available ? patch(file) : '';
  if (diff) save(join(dir, 'tests.patch'), diff);
  save(join(dir, 'morning.html'), report(rows, target, diff));
}

async function verify(ctx) {
  const { log, options, target } = ctx;
  const file = testFile(target, examples(log.entries));
  await log.step('all', 'combined', () => {
    const check = suite(target, target.source, file);
    if (check.outcome !== 'pass') throw new Error('Combined suite failed. Patch held.');
    return check;
  });
  const gate = options.live ? await ctx.gate(options.project, options.region) : {outcome:'OFFLINE'};
  log.record('complete', { gate: gate.outcome, note: 'Main gate ' + gate.outcome, coverage: gate.coverage ?? null });
}

export async function run(target, dir, options, services = {}) {
  const faults = plan(target, options.duration > 0);
  const identity = createHash('sha256').update(JSON.stringify([target, options, faults])).digest('hex');
  const log = journal(dir, identity);
  const ctx = { target, dir, options, log, gate: services.gate ?? sonar };
  try {
    const rows = log.entries;
    if (rows.at(-1)?.event === 'complete') return rows;
    if (rows.length) {
      const done = rows.filter(r => r.event === 'result').length;
      log.record('resume', { note: `${done}/${faults.length} trials already saved`, done });
    } else {
      log.record('start', { identity, ...options, total: faults.length, file: target.module });
    }
    if (options.live) ctx.api = services.api ?? await providers(options.model);
    await log.step('original', 'baseline', () => {
      const base = suite(target, target.source);
      if (base.outcome !== 'pass') throw new Error('The starting suite is red. Fix it first.');
      return base;
    });
    await work(ctx, faults, Date.parse(rows[0].at));
    await verify(ctx);
    return rows;
  } catch (error) {
    log.record('interrupted', { note: 'Run stopped. Resume with the same command.' });
    throw error;
  } finally {
    try { exportRun(ctx); } finally { log.close(); }
  }
}
