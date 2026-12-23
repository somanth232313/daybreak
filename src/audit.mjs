// A consistency check for a voluntarily supplied log. It cannot attest to
// human intervention, the accuracy of the clock or the origin of the file.
export function audit(text) {
  const rows = text.trim().split('\n').map(line => JSON.parse(line));
  const start = rows[0], end = rows.at(-1);
  const watch = start.workflow === 'watch';
  if (start.event !== 'start' || (!watch && (!Number.isSafeInteger(start.total) || start.total < 1))) {
    throw new Error('Missing campaign header');
  }
  const stages = new Set();
  let last = Date.parse(start.at), segment = last, longest = 0, restarts = 0, trials = 0;
  let largestGap = 0;
  for (const [i, r] of rows.entries()) {
    const at = Date.parse(r.at);
    if (r.seq !== i + 1 || !Number.isFinite(at) || at < last) throw new Error('Invalid sequence or time at row ' + (i+1));
    if ((i && r.event === 'start') || (r !== end && r.event === 'complete')) throw new Error('Mixed runs');
    if (r.event === 'resume') {
      restarts++;
      segment = at;
    } else {
      largestGap = Math.max(largestGap, at - last);
      longest = Math.max(longest, at - segment);
    }
    last = at;
    if (r.event === 'scheduled' || !r.job) continue;
    const key = r.event + '/' + r.job;
    if (stages.has(key)) throw new Error('Duplicate step ' + key);
    stages.add(key);
    if (r.event === 'reviewed' && !stages.has('queued/' + r.job)) throw new Error('Missing queue record');
    if (r.event === 'result') {
      if (!stages.has('trial/' + r.job)) throw new Error('Result has no trial');
      if (['improved','repaired'].includes(r.outcome) && !stages.has('replay/' + r.job)) throw new Error('Missing replay');
      trials++;
    }
  }
  if (!watch && end.event === 'complete' && (trials !== start.total || !stages.has('combined/all'))) {
    throw new Error('End record does not match completed work');
  }
  if (watch) {
    const reviewed = rows.filter(r=>r.event==='reviewed').length;
    if (end.event==='complete' && (!reviewed || reviewed!==rows.filter(r=>r.event==='queued').length)) {
      throw new Error('Watch has unprocessed revisions');
    }
    return {run:start.name, mode:start.live?'live':'local', restarts, reviewed, complete:end.event==='complete',
      polls:rows.filter(r=>r.event==='poll').length, longestSegmentSeconds:longest/1000,
      largestGapSeconds:largestGap/1000, evidence:'Inspect per-revision logs for actual agent work'};
  }
  return {
    run:start.name, mode:start.live ? 'live' : 'local', trials, planned:start.total,
    complete:end.event === 'complete', restarts, started:start.at, lastEvent:end.at,
    longestSegmentSeconds:longest / 1000, largestGapSeconds:largestGap / 1000,
    sixHourSpan:longest >= 21600000,
    omegaReviews:rows.filter(r => ['omega.critic','omega.reviewer'].includes(r.event)).length,
    tirionDrafts:rows.filter(r => ['tirion.assertion','tirion.repair'].includes(r.event)).length,
    mainGate:end.gate ?? 'UNKNOWN'
  };
}
