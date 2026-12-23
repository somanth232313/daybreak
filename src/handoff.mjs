import { readFileSync } from 'node:fs';
import { escape as h, timeline } from './report.mjs';

const asset = file => readFileSync(new URL(file,import.meta.url),'utf8');
const call = r => h(r.name)+'('+r.args.join(', ')+')';
const labels = {intended:'Requested',violation:'Regression',unknown:'Unclassified',stable:'Unchanged'};
function cell(value,expected) {
  if (value === undefined) return '<td>—</td>';
  return '<td><span class="'+(value===expected?'ok':'bad')+'">'+h(value)+'</span></td>';
}

function matrix(grid,combined) {
  const rows = grid.map((row,i)=>({row,i})).sort((a,b)=>Number(a.row.kind==='stable')-Number(b.row.kind==='stable'));
  return `<div class="matrix"><table>
    <thead><tr><th>Input</th><th>Base</th><th>Proposed</th><th>Repaired</th></tr></thead>
    <tbody>${rows.map(({row,i})=>`<tr class="${row.kind}"><th scope="row"><code>${call(row)}</code>
      <small>${labels[row.kind]} · ${row.explicit ? 'written check' : row.protect ? 'preserve base' : 'unclassified'}</small></th>
      ${cell(row.base,row.expected)}${cell(row.actual,row.expected)}${cell(combined?.final?.[i],row.expected)}</tr>`).join('')}</tbody>
  </table></div>`;
}

function finding(row,rows) {
  const result = rows.find(r=>r.job===row.name && r.event==='result');
  const edit = result?.edit;
  const diff = edit ? `<pre><del>− ${h(edit.before)}</del>\n<ins>+ ${h(edit.after)}</ins></pre>` : '';
  return `<article class="${row.kind}"><div><code>${call(row)}</code>
    <span class="badge">${labels[row.kind]}</span></div><p>${h(row.reason)}</p>${diff}
    ${result?.note?'<p class="muted">'+h(result.note)+'</p>':''}</article>`;
}

function action(outcome,diff) {
  if (diff) return `<h3>Review the repair</h3>
    <p>Includes the source edits and regression tests. Run CI on the patch before merging.</p>
    <a class="button" download="repair.patch" href="data:text/plain;charset=utf-8,${encodeURIComponent(diff)}">Download patch <span>↓</span></a>`;
  if (outcome==='clean') return '<h3>No repair needed</h3><p>All checked inputs match the release rules.</p>';
  if (outcome==='held') return '<h3>Patch withheld</h3><p>Resolve outstanding cases or gate failures before a fresh review.</p>';
  return '<h3>Review interrupted</h3><p>Resume with the same inputs to finish the remaining steps.</p>';
}

function scorecard(text,check) {
  const display = check ? check.passed + ' / ' + (check.passed+(check.failed??0)) : '—';
  return `<div><span>${text}</span><strong>${display}</strong><small>${check ? 'tests passing' : 'pending'}</small></div>`;
}

export function handoff(rows,grid,diff) {
  const first = rows[0], last = rows.at(-1);
  const combined = rows.find(r=>r.event==='combined');
  const current = rows.find(r=>r.event==='baseline' && r.job==='candidate');
  const changed = grid.filter(r=>r.kind!=='stable');
  const issues = changed.filter(r=>r.kind==='violation').length;
  const intended = changed.filter(r=>r.kind==='intended').length;
  const restarts = rows.filter(r=>r.event==='resume');
  const summary = last.event==='complete' ?
    `${issues} regression${issues===1?'':'s'} found.` : 'Review paused.';
  const refs = first.baseSha ? first.baseSha.slice(0,8)+' → '+first.headSha.slice(0,8) : 'File comparison';
  const headline = current ? `All ${current.passed} original tests passed on the proposal. Daybreak compared ${grid.length} inputs and found ${intended} requested change${intended===1?'':'s'} and ${changed.length-issues-intended} unclassified differences.` : 'Waiting for a passing baseline.';
  const recovery = restarts.at(-1)?.note;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>Daybreak · Release review · ${h(first.name)}</title>
  <style>${asset('print.css')}\n${asset('handoff.css')}</style></head>
  <body><main><header><div class="brand"><span class="logo"></span>Daybreak</div>
    <div class="mono">Release review &nbsp; / &nbsp; ${first.at.slice(0,10)}</div>
    <button onclick="window.print()">Print / PDF</button></header>
  <div class="hero"><div><div class="kicker">${first.live?'Live mode':'Local mode · No AI'} &nbsp; / &nbsp; ${h(first.file)}</div>
    <h1>${summary}</h1><p>${headline}</p></div>${asset('dawn.svg')}</div>
  <div class="scores">${scorecard('Existing tests',current)}${scorecard('With new tests',combined?.proposed)}
    ${scorecard('Full rollback',combined?.rollback)}${scorecard('With repair',combined?.repaired)}</div>
  <div class="columns"><div class="explore"><nav aria-label="Evidence views">
    <button data-view="evidence" aria-pressed="true">Evidence</button>
    <button data-view="patch" aria-pressed="false">Patch</button>
    <button data-view="log" aria-pressed="false">Run log</button></nav>
    <div id="evidence"><p class="heading">${h(first.title ?? first.file)}</p>
    ${matrix(grid,combined)}
    <button class="toggle" aria-expanded="false">Show all ${grid.length} inputs</button>
    ${changed.map(r=>finding(r,rows)).join('')}</div>
    <div id="patch" hidden><pre>${h(diff || 'No patch was released.')}</pre></div>
    <ol id="log" hidden>${timeline(rows)}</ol></div>
    <aside>${action(last.outcome,diff)}
    <dl><dt>Run</dt><dd>${h(first.name)}</dd><dt>Source</dt><dd>${h(refs)}</dd>
    <dt>Gate · main</dt><dd>${h(first.live ? last.gate ?? 'Pending' : 'Not checked')}</dd>
    <dt>Restarts</dt><dd>${restarts.length}</dd>
    <dt>Start · UTC</dt><dd>${first.at.slice(11,19)}</dd><dt>End · UTC</dt><dd>${last.at.slice(11,19)}</dd></dl>
    ${recovery?'<p class="recovery">Recovered with '+h(recovery)+'.</p>':''}
    ${combined?.note?'<p class="muted">'+h(combined.note)+'</p>':''}</aside></div>
  <footer>Daybreak &nbsp; / &nbsp; Results cover the declared inputs. Candidate files remain untouched. Times are UTC.</footer></main>
  <script>
  const views = document.querySelectorAll('[data-view]');
  for (const button of views) button.addEventListener('click',()=>{
    for (const tab of views) {
      tab.setAttribute('aria-pressed', String(tab===button));
      document.getElementById(tab.dataset.view).hidden = tab!==button;
    }
  });
  const toggle = document.querySelector('.toggle');
  if (!document.querySelector('.stable')) toggle.hidden = true;
  if (!document.querySelector('tbody tr:not(.stable)')) {
    document.querySelector('.matrix').classList.add('expanded');
    toggle.hidden = true;
  }
  toggle.addEventListener('click',()=>{
    const open = document.querySelector('.matrix').classList.toggle('expanded');
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent = open ? 'Only show differences' : 'Show all ${grid.length} inputs';
  });
  </script></body></html>`;
}
