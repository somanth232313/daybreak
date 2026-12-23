import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shift from './shift.mjs';

test('schedule and budget', () => {
  assert.equal(shift.due(22, 20), true);
  assert.equal(shift.due(15, 20), false);
  assert.equal(shift.withinBudget(2, 4), true);
  assert.equal(shift.withinBudget(5, 4), false);
});

test('retry service failures, with a delay cap', () => {
  assert.equal(shift.mayRetry(429), true);
  assert.equal(shift.mayRetry(500), true);
  assert.equal(shift.mayRetry(400), false);
  assert.equal(shift.mayRetry(603), false);
  assert.equal(shift.delayFor(2), 4000);
  assert.equal(shift.delayFor(6), 60000);
});

test('score an empty shift and finish only after draining the queue', () => {
  assert.equal(shift.score(0, 0), 0);
  assert.equal(shift.score(2, 3), 67);
  assert.equal(shift.finished(500, 400, 0), true);
  assert.equal(shift.finished(300, 400, 0), false);
  assert.equal(shift.finished(500, 400, 2), false);
});
