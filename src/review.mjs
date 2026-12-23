import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { journal, save } from './journal.mjs';
import { suite, testFile } from './lab.mjs';
import { providers, sonar } from './live.mjs';
import { casesFor, observe, classify, compatible, editsFor, uniqueRepair, applyEdits, repairPatch } from './contract.mjs';
import { handoff } from './handoff.mjs';

const different = row => row.kind !== 'stable';
const violation = row => row.kind === 'violation';
const unknown = row => row.kind === 'unknown';
const held = note => ({outcome:'held',note});

async function verdict(ctx, job, role, evidence) {
  return ctx.log.step(job,'omega.' + role.toLowerCase(),async () => {
    const answer = await ctx.api.ask(role,evidence);
    return {approve:answer.approve === true,note:String(answer.reason).slice(0,300)};
  });
}

async function requestEdit(ctx, name, edits, rows) {
  const {log,options} = ctx;
  const used = log.entries.filter(r => r.event === 'reserve' && r.job !== name).length;
  if (used >= options.limit) return held('AI case limit reached.');
  await log.step(name,'reserve',()=>({}));
  const signal = await log.step(name,'sonar.main',()=>ctx.gate(options.project,options.region));
  const evidence = {name, source:edits[0].code, intent:ctx.intent.title, differences:rows.filter(different), signal};
  const triage = await verdict(ctx,name,'Triage',evidence);
  if (!triage.approve) return held(triage.note);
  const allowed = edits.map(({id,before,after})=>({id,before,after}));
  const draft = await log.step(name,'tirion.repair',()=>ctx.api.repair({...evidence, guidance:triage.note,allowed}));
  const edit = edits.find(e=>e.id===draft.id && e.before===draft.before && e.after===draft.after);
  if (!edit) return held('The proposed edit fell outside the one-operator boundary.');
  return {edit};
}

async function inspect(ctx, name, rows) {
  if (rows.some(unknown)) return held('Unclassified change. Record the intended outcome first.');
  if (!rows.some(violation)) return {outcome:rows.some(different) ? 'intended' : 'stable'};
  const {candidate,log,options} = ctx;
  const edits = editsFor(candidate,name);
  if (!edits.length || edits.length > 64) return held('No bounded comparison search available.');
  const proposal = options.live
    ? await requestEdit(ctx,name,edits,rows)
    : await log.step(name,'search',()=>({edit:uniqueRepair(candidate,edits,rows),tested:edits.length}));
  const {edit} = proposal;
  if (!edit) return held(proposal.note ?? 'No unique single-operator correction. Review manually.');
  const fixed = applyEdits(candidate.source,[edit]);
  const tests = testFile(candidate,rows.filter(different));
  const replay = await log.step(name,'replay',()=>{
    const red = suite(candidate,candidate.source,tests);
    const green = suite(candidate,fixed,tests);
    const ok = red.outcome === 'caught' && red.failed === rows.filter(violation).length &&
      green.outcome === 'pass' && compatible(fixed,rows);
    return {outcome:ok ? 'verified' : 'inconclusive', red, green};
  });
  if (replay.outcome !== 'verified') return held('Replay did not establish a safe repair.');
  if (options.live) {
    const review = await verdict(ctx,name,'Reviewer',{edit, intent:ctx.intent.title, changes:rows.filter(different), replay});
    if (!review.approve) return held(review.note);
  }
  return {outcome:'repaired',edit};
}

async function compare(ctx) {
  const {base,candidate,log,intent} = ctx;
  const cases = casesFor(base,intent);
  for (const [label,version] of [['base',base],['candidate',candidate]]) {
    await log.step(label,'baseline',()=>{
      const result = suite(version,version.source);
      if (result.outcome !== 'pass') throw new Error(label + ' fails the existing suite. Resolve red tests first.');
      return result;
    });
  }
  const {grid} = await log.step('inputs','compare',()=>{
    const before = observe(base.source,cases), after = observe(candidate.source,cases);
    const rows = classify(cases,before,after);
    return {grid:rows,note:rows.length + ' inputs checked'};
  });
  for (const name of Object.keys(base.contracts)) {
    if (log.entries.some(r=>r.job===name && r.event==='result')) continue;
    const rows = grid.filter(row=>row.name===name);
    await log.step(name,'trial',()=>({count:rows.length,note:rows.filter(different).length+' differences'}));
    const result = await inspect(ctx,name,rows);
    log.record('result',{job:name,...result});
  }
  return grid;
}

function assembled(ctx,grid) {
  const edits = ctx.log.entries.filter(r=>r.event==='result' && r.edit).map(r=>r.edit);
  const fixed = applyEdits(ctx.candidate.source,edits);
  const tests = testFile(ctx.candidate,grid.filter(r=>different(r) && !unknown(r)));
  return {fixed,tests,edits};
}

async function finish(ctx,grid) {
  const {base,candidate,log,options} = ctx;
  const {fixed,tests,edits} = assembled(ctx,grid);
  const blocked = log.entries.some(r=>r.event==='result' && r.outcome==='held');
  const check = await log.step('all','combined',()=>{
    if (blocked) return held('At least one function needs human review. No partial patch exported.');
    const proposed = suite(candidate,candidate.source,tests);
    const rollback = suite(base,base.source,tests);
    const repaired = suite(candidate,fixed,tests);
    const final = observe(fixed,grid);
    const mismatches = grid.filter((row,i)=>row.expected!==final[i]).length;
    const pass = repaired.outcome==='pass' && !mismatches &&
      (proposed.failed ?? 0)===grid.filter(violation).length && compatible(fixed,grid);
    return {outcome:pass?'pass':'held',proposed,rollback,repaired,final,mismatches,
      note:pass ? 'Combined suite and repeat input check passed.' : 'Combined evidence did not agree.'};
  });
  const gate = options.live ? await ctx.gate(options.project,options.region) : {outcome:'OFFLINE'};
  const hold = check.outcome!=='pass' || (options.live && gate.outcome!=='OK');
  const outcome = hold ? 'held' : edits.length ? 'review' : 'clean';
  log.record('complete',{gate:gate.outcome,outcome,coverage:gate.coverage ?? null});
}

function output(ctx) {
  const {entries} = ctx.log;
  const grid = entries.find(r=>r.event==='compare')?.grid ?? [];
  const last = entries.at(-1);
  let diff = '';
  if (last.event==='complete' && last.outcome==='review') {
    const {fixed,tests} = assembled(ctx,grid);
    diff = repairPatch(ctx.candidate,fixed,tests);
  }
  const file = join(ctx.dir,'repair.patch');
  if (diff) save(file,diff);
  else rmSync(file,{force:true});
  save(join(ctx.dir,'morning.html'),handoff(entries,grid,diff));
}

export async function review(base,source,intent,dir,options,services={}) {
  const identity = createHash('sha256').update(JSON.stringify(['review-v1',base,source,intent,options])).digest('hex');
  const log = journal(dir,identity);
  const ctx = {base,candidate:{...base,source},intent,dir,options,log,gate:services.gate ?? sonar};
  try {
    const rows = log.entries;
    if (rows.at(-1)?.event==='complete') return rows;
    if (rows.length) {
      const done = rows.filter(r=>r.event==='result').length;
      log.record('resume',{done,note:done+' functions already reviewed'});
    } else {
      log.record('start',{...options,identity,file:base.module,total:Object.keys(base.contracts).length,
        title:intent.title,workflow:'release'});
    }
    if (options.live) ctx.api = services.api ?? await providers(options.model);
    await finish(ctx,await compare(ctx));
    return rows;
  } catch (error) {
    log.record('interrupted',{note:'Review stopped. Resume with the same inputs.'});
    throw error;
  } finally {
    try { output(ctx); } finally { log.close(); }
  }
}
