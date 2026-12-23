import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTarget, plan, mutate } from '../src/faults.mjs';
import { suite } from '../src/lab.mjs';
import { run, examples } from '../src/engine.mjs';
import { journal } from '../src/journal.mjs';

const target = loadTarget('policy');
const local = {live:false, duration:0, name:'test', limit:2};
const live = {...local, live:true, project:'test', region:'eu', model:'fixture'};
const tiny = {...target, contracts:{due:target.contracts.due}};

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'daybreak-check-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  return dir;
}

test('clean patch passes on the original and actually catches every example fault', async t => {
  const dir = folder(t);
  const rows = await run(target,dir,local);
  assert.equal(examples(rows).length,4);
  assert.equal(rows.filter(row => row.outcome === 'caught' && row.event === 'result').length,8);
  assert.deepEqual(await run(target,dir,local),rows);
  const result = spawnSync('git',['apply','tests.patch'], {cwd:dir, stdio:'inherit'});
  assert.equal(result.status,0);
  const file = readFileSync(join(dir,'daybreak.test.mjs'),'utf8');
  assert.equal(suite(target,target.source,file).passed,7);
  for (const job of plan(target)) assert.equal(suite(target,mutate(target.source,job),file).outcome,'caught');
  const html = readFileSync(join(dir,'morning.html'),'utf8');
  for (const text of ['67%', '100%', 'Local mode', 'Not checked', '4 blind spots', 'Download patch']) {
    assert.ok(html.includes(text));
  }
  await assert.rejects(run(target,dir,{...local,limit:3}), /inputs changed/);
});

test('SQLite rejects a second writer, recovers exported log and skips saved steps', async t => {
  const dir = folder(t);
  const log = journal(dir,'snapshot');
  log.record('start',{identity:'snapshot'});
  assert.throws(() => journal(dir,'snapshot'), /locked/);
  await log.step('A','trial', () => ({outcome:'pass'}));
  log.close();
  writeFileSync(join(dir,'run.jsonl'),'partial');
  const resumed = journal(dir,'snapshot');
  assert.equal((await resumed.step('A','trial',()=>assert.fail('duplicate'))).outcome,'pass');
  assert.match(readFileSync(join(dir,'run.jsonl'),'utf8'), /"event":"trial"/);
  resumed.close();
});

test('red baseline stops all changes', async t => {
  const dir = folder(t);
  await assert.rejects(run({...tiny,source: mutate(tiny.source,plan(target)[2])},dir,local), /starting suite/);
  assert.ok(!existsSync(join(dir,'tests.patch')));
  assert.match(readFileSync(join(dir,'morning.html'),'utf8'), /Run interrupted/);
});

test('unresolved behavior remains open and the report escapes HTML', async t => {
  const dir = folder(t);
  const contracts = {due:{inputs:[[19],[20]],rule:'<script>example</script>'}};
  const rows = await run({...target, contracts},dir,{...local,duration:3});
  assert.ok(rows.some(r => r.outcome === 'open'));
  assert.match(readFileSync(join(dir,'morning.html'),'utf8'), /&lt;script&gt;example/);
});

const mockApi = {
  ask: async name => name === 'Scout' ? {index:0,reason:'exact deadline'} : {approve:true,reason:'matches'},
  write: () => ({assertion:'assert.equal(subject.due(20,20),true);'})
};

test('service interruption resumes the AI handoff without repeating the scout', async t => {
  const dir = folder(t);
  const gate = async () => ({outcome:'OK'});
  const api = {...mockApi,write: () => {throw new Error('offline');}};
  await assert.rejects(run(tiny,dir,live,{api,gate}), /offline/);
  const rows = await run(tiny,dir,live,{api:mockApi,gate});
  for (const event of ['resume','trial','reserve','omega.scout','omega.critic','tirion.assertion']) {
    assert.equal(rows.filter(r => r.event === event).length,1);
  }
  assert.ok(existsSync(join(dir,'tests.patch')));
});

test('no patch if the gate is unverified or red, even for a verified assertion', async t => {
  for (const outcome of ['UNKNOWN','ERROR']) {
    const dir = folder(t);
    const rows = await run(tiny,dir,live,{api:mockApi,gate:async()=>({outcome})});
    assert.equal(examples(rows).length,1);
    assert.ok(!existsSync(join(dir,'tests.patch')));
    assert.match(readFileSync(join(dir,'morning.html'),'utf8'), /Patch on hold/);
  }
});

test('case budget stops new paid handoffs', async t => {
  const contracts = {...tiny.contracts,withinBudget:target.contracts.withinBudget};
  const rows = await run({...target,contracts},folder(t),{...live,limit:1},
    {api:mockApi,gate:async()=>({outcome:'OK'})});
  assert.equal(rows.filter(r => r.event === 'reserve').length,1);
  assert.match(rows.find(r => r.outcome === 'open').note,/limit/);
});
