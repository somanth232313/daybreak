#!/usr/bin/env bash
# Run from the repository root. Never touch an existing campaign.
set -eu
run="pull-$(date +%s)-$$"
dir="runs/$run"
echo "Starting $run"
review=(node src/cli.mjs --intent examples/rollout/intent.json --candidate examples/rollout/shift.mjs --run "$run")
"${review[@]}" &
child=$!
while kill -0 "$child" 2>/dev/null; do
  if test -f "$dir/run.jsonl" && grep -q '"event":"trial","job":"mayRetry"' "$dir/run.jsonl"; then
    kill -KILL "$child"
    break
  fi
  sleep 0.01
done
status=0
wait "$child" || status=$?
test "$status" -eq 137 || { echo 'Process finished before interruption' >&2; exit 1; }
echo "Restarting $run"
"${review[@]}"
node --input-type=module - "$dir/run.jsonl" <<'JS'
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map(line => JSON.parse(line));
const resume = rows.find(r => r.event === 'resume');
assert.ok(resume.done >= 2 && resume.done < rows[0].total);
for (const key of ['trial', 'result']) {
  const jobs = rows.filter(r => r.event === key).map(r => r.job);
  assert.equal(jobs.length, rows[0].total);
  assert.equal(new Set(jobs).size, jobs.length);
}
assert.equal(rows.at(-1).event, 'complete');
assert.equal(rows.at(-1).outcome, 'review');
assert.equal(rows.filter(r=>r.event==='search' && r.job==='withinBudget').length,1);
assert.equal(rows.filter(r=>r.event==='compare').length,1);
console.log('Verified recovery with no duplicate trial records.');
JS
