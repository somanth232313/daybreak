import { spawnSync } from 'node:child_process';
import { openSync, readFileSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { temporary } from './lab.mjs';
import { loadTarget } from './faults.mjs';
import { review } from './review.mjs';
import { childDirectory } from './paths.mjs';
import { journal } from './journal.mjs';
import { escape as h } from './report.mjs';

function git(repo,...args) {
  return temporary(dir=>{
    const path = join(dir,'result');
    const fd = openSync(path,'wx');
    try {
      const result = spawnSync('git',['--no-pager','-C',repo,...args],
        {stdio:['ignore',fd,'ignore'],timeout:10000});
      if (result.status !== 0) throw new Error('Cannot read local Git revision. Check the refs and target directory.');
      return readFileSync(path,'utf8');
    } finally { closeSync(fd); }
  });
}

export function revision(repo,ref) {
  const sha = git(repo,'rev-parse','--verify','--end-of-options',ref+'^{commit}').trim();
  if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('Expected a Git commit');
  return sha;
}

export function readPair({repo,target,base,head}) {
  if (!/^[\w./-]+$/.test(target) || target.startsWith('/') || target.split('/').includes('..')) {
    throw new Error('Use a repository-relative target directory');
  }
  const baseSha = revision(repo,base);
  const read = (sha,file) => git(repo,'cat-file','blob',sha+':'+join(target,file));
  const accepted = loadTarget(target,file=>read(baseSha,file));
  return {baseSha,accepted,tip:()=>revision(repo,head),source:sha=>read(sha,accepted.module)};
}

function digest(rows) {
  const results = rows.filter(r=>r.event==='reviewed');
  const checks = rows.filter(r=>r.event==='poll');
  const name = h(rows[0].name);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Daybreak / ${name}</title><style>${readFileSync(new URL('print.css',import.meta.url),'utf8')}</style>
    <main><header><div class="brand"><span class="logo"></span>Daybreak</div> ${name} · ${rows[0].live?'Live':'Local'}</header>
    <h1>Branch watch</h1><p>${results.length} reviews · ${checks.length} checks · ${rows.filter(r=>r.event==='resume').length} restarts</p>
    <p>${h(rows[0].at)} to ${h(rows.at(-1).at)}</p>
    <ol>${results.map(r=>`<li><time>${r.at.slice(11,19)}</time><b>${h(r.outcome)}</b>
      <a href="./${r.job}/morning.html">Review ${r.job.slice(0,10)} · ${r.issues} violations</a></li>`).join('')}</ol>
    <footer>Checks with no new revision do not call AI agents. Inspect the individual reviews for evidence.</footer></main></html>`;
}

async function reviewTip(pair,intent,dir,options,log,sha,services) {
  if (log.entries.some(r=>r.event==='reviewed' && r.job===sha)) return;
  await log.step(sha,'queued',()=>({note:'Candidate '+sha.slice(0,10)}));
  const spent = log.entries.reduce((sum,row)=>sum+(row.reserved ?? 0),0);
  const limit = Math.max(0,options.limit-spent);
  const rows = await review(pair.accepted,pair.source(sha),intent,childDirectory(dir,sha),
    {...options,limit,name:options.name+'-'+sha.slice(0,8),headSha:sha,baseSha:pair.baseSha},services);
  const issues = rows.find(r=>r.event==='compare').grid.filter(r=>r.kind==='violation').length;
  log.record('reviewed',{job:sha,issues,outcome:rows.at(-1).outcome,
    reserved:rows.filter(r=>r.event==='reserve').length});
}

export async function watch(pair,intent,dir,options,services={}) {
  const identity = createHash('sha256').update(JSON.stringify([pair.baseSha,intent,options])).digest('hex');
  const log = journal(dir,identity);
  const rows = log.entries;
  try {
    if (rows.at(-1)?.event==='complete') return rows;
    if (!rows.length) log.record('start',{...options,identity,workflow:'watch',baseSha:pair.baseSha});
    else log.record('resume');
    const deadline = Date.parse(rows[0].at)+options.duration;
    const pending = rows.filter(r=>r.event==='queued' && !rows.some(e=>e.event==='reviewed' && e.job===r.job));
    for (const r of pending) await reviewTip(pair,intent,dir,options,log,r.job,services);
    while (true) {
      const sha = pair.tip();
      log.record('poll',{tip:sha,note:sha.slice(0,10)});
      await reviewTip(pair,intent,dir,options,log,sha,services);
      log.save('morning.html',digest(rows));
      if (Date.now()>=deadline) break;
      await sleep(Math.min(options.interval,deadline-Date.now()));
    }
    const latest = rows.filter(r=>r.event==='poll').at(-1).tip;
    log.record('complete',{outcome:rows.find(r=>r.event==='reviewed' && r.job===latest).outcome});
    return rows;
  } catch (error) {
    log.record('interrupted');
    throw error;
  } finally {
    try { log.save('morning.html',digest(rows)); } finally { log.close(); }
  }
}
