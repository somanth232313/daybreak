import { writeFileSync, mkdirSync, readFileSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { combinations, plan, mutate } from './faults.mjs';
import { temporary, execute } from './lab.mjs';
import { patch } from './engine.mjs';

const simple = x => typeof x === 'boolean' || Number.isSafeInteger(x) && !Object.is(x, -0);
const key = (name,args) => JSON.stringify([name,args]);

// A signed-off expectation takes precedence over a previous implementation.
// Undeclared differences are evidence for review, never automatic rollbacks.
export function casesFor({contracts}, {preserve = [], checks = []}) {
  if (!Array.isArray(preserve) || !Array.isArray(checks) ||
      preserve.some(name => !Object.hasOwn(contracts, name))) throw new Error('Invalid preservation list');
  const cases = new Map();
  for (const [name, {inputs, rule}] of Object.entries(contracts)) {
    for (const args of combinations(inputs)) {
      cases.set(key(name,args), {name,args,reason:rule,protect:preserve.includes(name)});
    }
  }
  for (const {name,args,expected,reason} of checks) {
    const id = key(name,args);
    if (!Object.hasOwn(contracts,name) || !Array.isArray(args) || !args.every(Number.isSafeInteger) ||
        args.length !== contracts[name].inputs.length || !simple(expected) || typeof reason !== 'string' ||
        !reason.trim() || cases.get(id)?.explicit) throw new Error('Invalid or duplicate expectation');
    cases.set(id, {name,args,expected,reason,explicit:true});
  }
  if (!cases.size || cases.size > 8192) throw new Error('Use 1 to 8192 review inputs');
  return [...cases.values()];
}

export function observe(source, cases) {
  const calls = cases.map(({name,args}) => [name,args]);
  const values = temporary(dir => {
    writeFileSync(join(dir,'subject.mjs'),source);
    writeFileSync(join(dir,'probe.mjs'),`import * as mod from './subject.mjs';
const values = ${JSON.stringify(calls)}.map(([name,args]) => {
  const result = mod[name](...args);
  if (typeof result !== 'boolean' && (!Number.isSafeInteger(result) || Object.is(result,-0))) {
    throw new Error('Unsupported result');
  }
  return result;
});
process.stdout.write(JSON.stringify(values));`);
    const out = execute(dir,['probe.mjs']);
    if (out.status) throw new Error('An input threw or returned an unsupported value. No patch released.');
    return JSON.parse(out.stdout);
  });
  if (!Array.isArray(values) || values.length !== cases.length || !values.every(simple)) {
    throw new Error('Invalid probe output');
  }
  return values;
}

export function classify(cases, before, proposed) {
  return cases.map((c,i) => {
    const base = before[i], actual = proposed[i];
    const expected = c.explicit ? c.expected : base;
    let kind = 'stable';
    if (actual !== expected) kind = c.protect || c.explicit ? 'violation' : 'unknown';
    else if (base !== actual) kind = 'intended';
    return {...c,base,actual,expected,kind};
  });
}

export function compatible(source, cases) {
  const values = observe(source,cases);
  return values.every((value,i) => value === cases[i].expected);
}

export function editsFor(target, name) {
  const contracts = {[name]:target.contracts[name]};
  try { return plan({...target,contracts},true); }
  catch (error) {
    if (error.message.startsWith('No supported comparisons')) return [];
    throw error;
  }
}

export function uniqueRepair(target, edits, cases) {
  const valid = [];
  for (const edit of edits) {
    try {
      if (compatible(mutate(target.source,edit),cases)) valid.push(edit);
    } catch {
      // No automatic fix if a competing edit could not be evaluated reliably.
      return null;
    }
    if (valid.length > 1) return null;
  }
  return valid[0] ?? null;
}

export function applyEdits(source, edits) {
  return [...edits].sort((a,b) => b.start-a.start)
    .reduce((current, edit) => mutate(current, edit), source);
}

// Generate normal context hunks using Git. Applying the patch is always a human choice.
export function repairPatch(target, fixed, tests) {
  const diff = temporary(dir => {
    for (const [folder, content] of [['a',target.source],['b',fixed]]) {
      mkdirSync(join(dir,folder));
      writeFileSync(join(dir,folder,target.module),content);
    }
    const path = join(dir,'diff');
    const fd = openSync(path,'wx');
    try {
      const result = spawnSync('git',['diff','--no-index','--no-ext-diff','--no-color','--no-prefix',
        'a/'+target.module,'b/'+target.module],{cwd:dir,stdio:['ignore',fd,'ignore']});
      if (result.status !== 1) throw new Error('Could not create repair patch');
      return readFileSync(path,'utf8');
    } finally { closeSync(fd); }
  });
  return diff + patch(tests);
}
