import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, existsSync, mkdtempSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTarget } from '../src/faults.mjs';
import { review } from '../src/review.mjs';
import { casesFor, classify, observe } from '../src/contract.mjs';
import { readPair, watch } from '../src/revisions.mjs';
import { audit } from '../src/audit.mjs';

const base = loadTarget('policy');
const candidate = readFileSync('examples/rollout/shift.mjs','utf8');
const intent = JSON.parse(readFileSync('examples/rollout/intent.json'));
const options = {name:'example',live:false,limit:3};
const live = {...options,live:true};
function temp(t) {
  const path = mkdtempSync(join(tmpdir(),'daybreak-test-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
}
function git(cwd,...args) {
  const result = spawnSync('git',['-c','user.name=Fixture','-c','user.email=test@example.invalid',
    '-c','commit.gpgsign=false',...args],{cwd,stdio:'inherit'});
  assert.equal(result.status,0);
}

test('a narrow patch beats reverting the entire change and applies cleanly',async t=>{
  const dir=temp(t);
  const rows=await review(base,candidate,intent,dir,options);
  const proof=rows.find(r=>r.event==='combined');
  assert.deepEqual([proof.proposed.passed, proof.rollback.passed, proof.repaired.passed],[4,5,6]);
  assert.equal(proof.mismatches,0);
  assert.equal(proof.final.length,34);
  assert.equal(audit(readFileSync(join(dir,'run.jsonl'),'utf8')).trials,6);
  copyFileSync('examples/rollout/shift.mjs',join(dir,'shift.mjs'));
  copyFileSync('policy/shift.test.mjs',join(dir,'shift.test.mjs'));
  git(dir,'apply','repair.patch');
  const fixed=readFileSync(join(dir,'shift.mjs'),'utf8');
  assert.equal(fixed,base.source.replace('status === 429','status === 408 || status === 429'));
  assert.equal(spawnSync(process.execPath,['--test','--test-isolation=none','shift.test.mjs','daybreak.test.mjs'],
    {cwd:dir,stdio:'inherit'}).status,0);
  const html=readFileSync(join(dir,'morning.html'),'utf8');
  const link=html.match(/href="data:text\/plain;charset=utf-8,([^"]+)"/);
  assert.equal(decodeURIComponent(link[1]),readFileSync(join(dir,'repair.patch'),'utf8'));
  await assert.rejects(review(base,candidate,{},dir,options),/inputs changed/);
});

test('implicit changes and ambiguous repairs block patch export',async t=>{
  const dir=temp(t);
  const rows=await review(base,candidate,{},dir,options);
  assert.equal(rows.at(-1).outcome,'held');
  assert.equal(existsSync(join(dir,'repair.patch')),false);
  const narrow = {...base,contracts:{withinBudget:{inputs:[[4],[4]],rule:'strict cap'}}};
  const second=await review(narrow,candidate,{preserve:['withinBudget']},temp(t),options);
  assert.match(second.find(r=>r.event==='result').note,/No unique/);
});

test('explicit expectations can correct a previous bug even with no code drift',()=>{
  const cases=casesFor(base,{checks:[intent.checks[0]]});
  const values=observe(base.source,cases);
  assert.ok(classify(cases,values,values).some(r=>r.kind==='violation'));
  assert.throws(()=>casesFor(base,{checks:[...intent.checks,intent.checks[0]]}), /duplicate/);
  assert.throws(()=>casesFor(base,{preserve:['nonexistent']}), /preservation/);
  assert.throws(()=>observe('export function f(){return "x"}',[{name:'f',args:[]}]),/unsupported/);
});

const slim={...base,contracts:{withinBudget:base.contracts.withinBudget}};
const protect={preserve:['withinBudget']};
const api={
  ask:async()=>({approve:true,reason:'meets contract'}),
  repair:({allowed})=>allowed.find(r=>r.after==='used < limit')
};
const gate=async()=>({outcome:'OK'});
test('resume after provider failure and reject a red gate despite successful replay',async t=>{
  const dir=temp(t);
  const disconnected={...api,repair:()=>{throw new Error('disconnected');}};
  await assert.rejects(review(slim,candidate,protect,dir,live,{api:disconnected,gate}), /disconnected/);
  const rows=await review(slim,candidate,protect,dir,live,{api,gate:async()=>({outcome:'ERROR'})});
  for(const event of ['resume','omega.triage','tirion.repair','omega.reviewer','replay']){
    assert.equal(rows.filter(r=>r.event===event).length,1);
  }
  assert.equal(rows.at(-1).outcome,'held');
  assert.equal(existsSync(join(dir,'repair.patch')),false);
});

test('agent veto, invented edits and exhausted case limit all fail closed',async t=>{
  for (const [mock,limit] of [
    [{...api,ask:role=>({approve:role!=='Triage',reason:'ambiguous'})},1],
    [{...api,ask:role=>({approve:role!=='Reviewer',reason:'overfit'})},1],
    [{...api,repair:()=>({id:'M01',before:'used <= limit',after:'extra()'})},1],
    [api,0]
  ]) {
    const dir=temp(t);
    const rows=await review(slim,candidate,protect,dir,{...live,limit},{api:mock,gate});
    assert.equal(rows.at(-1).outcome,'held');
    assert.equal(existsSync(join(dir,'repair.patch')),false);
  }
});

test('read pinned commits, ignore working tree edits, review a pinned candidate',async t=>{
  const repo=temp(t), dir=temp(t);
  git(repo,'init','-q','-b','main');
  cpSync('policy',join(repo,'policy'),{recursive:true});
  git(repo,'add','policy');
  git(repo,'commit','-qm','accepted');
  git(repo,'switch','-qc','change');
  writeFileSync(join(repo,'policy/shift.mjs'),candidate);
  git(repo,'commit','-qam','proposal');
  writeFileSync(join(repo,'policy/shift.mjs'),'working tree edit');
  const pair=readPair({repo,target:'policy',base:'main',head:'change'});
  assert.equal(pair.source(pair.tip()),candidate);
  assert.equal(pair.accepted.source,base.source);
  assert.throws(()=>readPair({repo,target:'../',base:'main',head:'change'}),/relative/);
  const rows=await watch(pair,intent,dir,{...options,duration:50,interval:10});
  assert.equal(rows.filter(r=>r.event==='reviewed').length,1);
  assert.equal(audit(readFileSync(join(dir,'run.jsonl'),'utf8')).reviewed,1);
  assert.ok(existsSync(join(dir,pair.tip(),'repair.patch')));
  assert.equal(readFileSync(join(repo,'policy/shift.mjs'),'utf8'),'working tree edit');
});

test('polling skips an unchanged tip and detects a new commit during review',async t=>{
  const repo=temp(t), dir=temp(t);
  git(repo,'init','-q','-b','main');
  cpSync('policy',join(repo,'policy'),{recursive:true});
  git(repo,'add','policy');
  git(repo,'commit','-qm','accepted');
  const pair=readPair({repo,target:'policy',base:'main',head:'HEAD'});
  const original=pair.tip;
  let polls=0;
  pair.tip=()=>{
    if (++polls===3) {
      writeFileSync(join(repo,'policy/shift.mjs'),base.source.replace('used < limit','used <= limit'));
      git(repo,'commit','-qam','boundary change');
    }
    return original();
  };
  const rows=await watch(pair,protect,dir,{...options,duration:2100,interval:200});
  assert.ok(polls>=3);
  assert.deepEqual(rows.filter(r=>r.event==='reviewed').map(r=>r.outcome),['clean','review']);
  assert.equal(rows.filter(r=>r.event==='queued').length,2);
  assert.equal(audit(readFileSync(join(dir,'run.jsonl'),'utf8')).reviewed,2);
});
