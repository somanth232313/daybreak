import { readFileSync } from 'node:fs';
import { score } from '../policy/shift.mjs';

export const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');

function finding(row, target, expanded) {
  const { name, job, line, choice, outcome } = row;
  const labels = { improved: 'Test verified', caught: 'Already caught', open: 'Needs review' };
  const witness = choice ? `<div class="witness"><code>${escape(name)}(${choice.args.join(', ')})</code>
    <span>Original <b>${choice.expected}</b></span><span>Changed <b>${choice.actual}</b></span></div>` : '';
  return `<details class="finding ${outcome}" ${expanded ? 'open' : ''}>
    <summary><span class="mono">${job}</span><strong>${escape(name)}</strong>
      <small>L${line}</small><span class="badge">${labels[outcome]}</span></summary>
    <section><p>${escape(target.contracts[name].rule)}</p>
    <pre><del>− ${escape(row.before)}</del>\n<ins>+ ${escape(row.after)}</ins></pre>${witness}
    <p class="muted">${escape(row.note ?? 'The existing suite failed an assertion on this change.')}</p></section>
  </details>`;
}

function track(count, total) {
  const bars = Math.min(80, total);
  return `<div class="track" aria-hidden="true">${Array.from({length: bars}, (_, i) =>
    `<i class="${i < Math.round(count / total * bars) ? 'filled' : ''}"></i>`).join('')}</div>`;
}

export function timeline(rows) {
  return rows.map(r => `<li><time>${r.at.slice(11,19)}</time><code>${escape(r.job ?? '—')}</code>
    <div><b>${escape(r.event)}</b> ${escape(r.note ?? r.outcome ?? '')}</div></li>`).join('');
}

function actions(diff, complete, held) {
  if (!complete) return '<h3>Resume the run</h3><p>Repeat the same command to pick up from the last checkpoint.</p>';
  if (held) return '<h3>Patch on hold</h3><p>Check the main branch in SonarQube Cloud before starting a new run.</p>';
  if (!diff) return '<h3>No patch generated</h3><p>Inspect open cases and extend the input domains where needed.</p>';
  return `<h3>Review the tests</h3><p>Check each expected value against its rule. The source files are untouched.</p>
    <a class="button" download="tests.patch" href="data:text/plain;charset=utf-8,${encodeURIComponent(diff)}">Download patch <span>↓</span></a>
    <details class="preview"><summary>Inspect patch</summary><pre>${escape(diff)}</pre></details>`;
}

export function report(rows, target, diff) {
  const start = rows[0], end = rows.at(-1);
  const complete = end.event === 'complete';
  const results = rows.filter(r => r.event === 'result');
  const improved = results.filter(r => r.outcome === 'improved');
  const caught = results.filter(r => r.outcome === 'caught');
  const open = results.filter(r => r.outcome === 'open');
  const gaps = [...open, ...improved];
  const total = results.length;
  const after = caught.length + improved.length;
  const beforePercent = score(caught.length, total), afterPercent = score(after, total);
  const seconds = (Date.parse(end.at) - Date.parse(start.at)) / 1000;
  const duration = seconds < 60 ? seconds.toFixed(1) + 's' : Math.floor(seconds / 60) + 'm ' + Math.floor(seconds % 60) + 's';
  const gate = start.live ? end.gate ?? 'Pending' : 'Not checked';
  const title = complete ? `${gaps.length} blind spot${gaps.length === 1 ? '' : 's'} found.` : 'Run interrupted.';
  const rejected = open.length ? ` ${open.length} need review.` : '';
  const narrative = `The existing suite caught ${caught.length} of ${total} changes. Proposed tests caught ${improved.length} more in replay.${rejected}`;
  const style = readFileSync(new URL('./print.css', import.meta.url),'utf8');
  const art = readFileSync(new URL('./dawn.svg', import.meta.url),'utf8');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Daybreak · ${escape(start.name)} · Morning report</title><style>${style}</style></head>
<body><main>
<header><div class="brand"><span class="logo"></span>Daybreak</div><div class="mono">Morning report &nbsp; / &nbsp; ${start.at.slice(0,10)}</div>
<button onclick="window.print()">Print / PDF</button></header>
<div class="hero"><div><div class="kicker">${start.live ? 'Live mode' : 'Local mode · No AI'} &nbsp; / &nbsp; ${escape(target.module)}</div>
<h1>${title}</h1><p>${narrative}</p></div>${art}</div>
<div class="scores">
<div><span>Original suite</span><strong>${beforePercent}%</strong>${track(caught.length,total)}</div>
<div><span>With proposed tests</span><strong>${afterPercent}%</strong>${track(after,total)}</div>
<div><span>Faults tested</span><strong>${total} <small>/ ${start.total}</small></strong><small>${open.length} unresolved</small></div>
<div><span>Elapsed time</span><strong>${duration}</strong><small>${rows.filter(r => r.event === 'resume').length} restarts</small></div>
</div>
<div class="columns">
<div class="explore">
<nav aria-label="Report views">
<button data-view="gaps" aria-pressed="true">Gaps <small>${gaps.length}</small></button>
<button data-view="all" aria-pressed="false">All trials <small>${total}</small></button>
<button data-view="log" aria-pressed="false">Run log</button></nav>
<div id="list">${[...gaps, ...caught].map((r,i)=>finding(r,target,i===0)).join('')}
${gaps.length ? '' : '<p id="empty">No gaps recorded in completed trials.</p>'}</div>
<ol id="log" hidden>${timeline(rows)}</ol></div>
<aside>${actions(diff,complete,start.live && gate !== 'OK')}
<dl><dt>Run</dt><dd>${escape(start.name)}</dd><dt>SonarQube · main</dt><dd>${escape(gate)}</dd>
<dt>Started · UTC</dt><dd>${start.at.slice(11,19)}</dd>
<dt>Last event · UTC</dt><dd>${end.at.slice(11,19)}</dd>
<dt>Snapshot</dt><dd>${start.identity.slice(0,10)}</dd></dl></aside></div>
<footer>Daybreak &nbsp; / &nbsp; Mutation detection measures the share of tested changes caught. It does not measure line coverage or prove correctness.</footer>
</main>
<script>
const views = document.querySelectorAll('[data-view]');
for (const button of views) button.addEventListener('click', () => {
  const view = button.dataset.view;
  for (const tab of views) tab.setAttribute('aria-pressed', String(tab === button));
  document.querySelector('#list').hidden = view === 'log';
  document.querySelector('#log').hidden = view !== 'log';
  document.querySelector('main').classList.toggle('all', view === 'all');
});
</script></body></html>`;
}
