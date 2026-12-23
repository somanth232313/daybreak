import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { loadTarget, plan, mutate, combinations } from '../src/faults.mjs';
import { suite, temporary, prove, witnesses } from '../src/lab.mjs';

const target = loadTarget('policy');

test('parse operator tokens, skipping comments and text', () => {
  const source = 'export function due(a,b) { const text=">="; return (a) /* >= */ >= (b); }';
  const jobs = plan({...target, source});
  assert.equal(jobs.length, 1);
  assert.equal(mutate(source, jobs[0]), source.replace('*/ >=','*/ >'));
  assert.equal(plan(target,true).length, 48);
  assert.throws(() => plan({...target, source:'export function due(a) {}'}), /matching/);
  assert.throws(() => plan({...target, source:'const x = "a > b";'}), /No supported/);
});

test('reject path traversal, reserved filenames and excessive inputs', () => {
  temporary(dir => {
    for (const name of ['../shift.mjs', 'changed.mjs', 'daybreak.test.mjs']) {
      writeFileSync(join(dir,'daybreak.json'), JSON.stringify({ ...target, module: name }));
      assert.throws(() => loadTarget(dir), /distinct/);
    }
    const inputs = [Array(65).fill(0), Array(65).fill(1)];
    writeFileSync(join(dir,'daybreak.json'), JSON.stringify({ ...target, contracts:{due:{inputs,rule:'test'}} }));
    assert.throws(() => loadTarget(dir), /too many/);
  });
});

test('search for equality and prove the exact replay', () => {
  assert.deepEqual(combinations([[0,1],[2]]), [[0,2],[1,2]]);
  const job = plan(target)[0];
  const [value] = witnesses(target, job);
  assert.deepEqual(value, {args:[20,20], expected:true, actual:false});
  assert.equal(prove(target, job, value), true);
  assert.equal(prove(target, job, {...value, expected:false}), false);
});

test('a broken harness is never a detected mutation', () => {
  assert.throws(() => suite(target, 'bad syntax ?!'), /Check imports/);
  assert.throws(() => suite({...target, suite:''}, target.source), /Check imports/);
});
