import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../src/audit.mjs';

function sample(events) {
  return events.map((event,i) => JSON.stringify({at:new Date(1000*i).toISOString(),seq:i+1,...event})).join('\n');
}
const start = {event:'start',total:1};
const trial = {event:'trial',job:'A'};
const result = {event:'result',job:'A',outcome:'caught'};
const check = {event:'combined',job:'all'};
const complete = {event:'complete'};

test('count only contiguous segments and expose local mode', () => {
  const info = audit(sample([start,trial,{event:'resume'},result,check,complete]));
  assert.equal(info.trials,1);
  assert.equal(info.mode,'local');
  assert.equal(info.restarts,1);
  assert.equal(info.longestSegmentSeconds,3);
  assert.equal(info.sixHourSpan,false);
});

test('reject incomplete and inconsistent records', () => {
  for (const rows of [
    [trial], [start, trial, trial], [start, result], [start, complete], [start, start],
    [start, {...trial,seq:3}], [start,trial,{...result,outcome:'improved'}]
  ]) assert.throws(()=>audit(sample(rows)));
});
