import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { temporary } from '../src/lab.mjs';
import { localTarget, readInput, readLog, childDirectory, runDirectory } from '../src/paths.mjs';
import { journal } from '../src/journal.mjs';
import { loadTarget } from '../src/faults.mjs';

test('project inputs use relative paths and the expected file type', () => {
  assert.equal(loadTarget(localTarget('./policy')).module, 'shift.mjs');
  assert.equal(readInput('examples/rollout/intent.json', '.json'),
    readFileSync('examples/rollout/intent.json', 'utf8'));
  assert.equal(readLog('./runs/release-example.jsonl'), readFileSync('runs/release-example.jsonl', 'utf8'));
  for (const bad of ['/tmp/file.json', '../file.json', 'folder/../file.json', 'C:\\file.json', 'file:db.json']) {
    assert.throws(() => readInput(bad, '.json'), /project-relative/);
  }
  assert.throws(() => localTarget('../policy'), /project-relative/);
  assert.throws(() => localTarget('policy/shift.mjs'), /directory/);
  assert.throws(() => readInput('policy/shift.mjs', '.json'), /Expected a .json/);
  assert.throws(() => readLog('runs-other/log.jsonl'), /under runs/);
  assert.throws(() => readLog('runs/../log.jsonl'), /project-relative/);
  assert.throws(() => readLog('runs/log.txt'), /Expected a .jsonl/);
});

test('input paths cannot follow linked parents or files named in a manifest', () => {
  temporary(dir => {
    symlinkSync(localTarget('policy'), join(dir, 'linked'));
    assert.throws(() => readInput('linked/shift.mjs', '.mjs', dir), /linked input/);
    writeFileSync(join(dir, 'daybreak.json'), readFileSync('policy/daybreak.json'));
    symlinkSync(join(localTarget('policy'), 'shift.mjs'), join(dir, 'shift.mjs'));
    assert.throws(() => loadTarget(dir), /linked input/);
    mkdirSync(join(dir, 'folder.mjs'));
    assert.throws(() => readInput('folder.mjs', '.mjs', dir), /regular file/);
  });
});

test('run names cannot select a path, SQLite URI or linked directory', () => {
  for (const name of ['..', '../other', 'sub/run', 'file:db?mode=ro', 'a'.repeat(61)]) {
    assert.throws(() => runDirectory(name), /--run/);
  }
  temporary(dir => {
    const run = childDirectory(dir, 'job_1');
    assert.equal(childDirectory(dir, 'job_1'), run);
    assert.throws(() => childDirectory(run, '../other'), /directory name/);
    symlinkSync(run, join(dir, 'linked'));
    assert.throws(() => childDirectory(dir, 'linked'), /without links/);
    assert.throws(() => journal(join(dir, 'linked'), 'id'), /without links/);
  });
});

test('journal rejects links to a database or its sidecars before opening SQLite', () => {
  temporary(dir => {
    const other = join(dir, 'other');
    writeFileSync(other, 'untouched');
    for (const suffix of ['', '-journal', '-shm', '-wal']) {
      const file = join(dir, 'progress.sqlite' + suffix);
      symlinkSync(other, file);
      assert.throws(() => journal(dir, 'id'), /SQLite files/);
      rmSync(file);
    }
    linkSync(other, join(dir, 'progress.sqlite'));
    assert.throws(() => journal(dir, 'id'), /SQLite files/);
    assert.equal(readFileSync(other, 'utf8'), 'untouched');
  });
});

test('only named reports can be saved and pre-existing links cannot redirect writes', () => {
  temporary(dir => {
    const other = join(dir, 'other');
    writeFileSync(other, 'untouched');
    symlinkSync(other, join(dir, 'run.jsonl.tmp'));
    symlinkSync(other, join(dir, 'run.jsonl'));
    const log = journal(dir, 'id');
    try {
      assert.throws(() => log.save('../morning.html', 'bad'), /Unknown run output/);
      log.record('start', {identity: 'id'});
      assert.equal(JSON.parse(readFileSync(join(dir, 'run.jsonl'), 'utf8')).event, 'start');
      assert.equal(readFileSync(other, 'utf8'), 'untouched');
    } finally { log.close(); }
  });
});
