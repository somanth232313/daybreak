import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const outputs = new Set(['run.jsonl', 'morning.html', 'tests.patch', 'repair.patch']);

function openDatabase(dir) {
  const file = join(dir, 'progress.sqlite');
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    const info = lstatSync(file + suffix, {throwIfNoEntry: false});
    if (info && (!info.isFile() || info.nlink !== 1)) {
      throw new Error('SQLite files must be regular files without links');
    }
  }
  return new DatabaseSync(pathToFileURL(file));
}

function writer(dir) {
  return (name, data) => {
    if (!outputs.has(name)) throw new Error('Unknown run output');
    const temp = join(dir, randomUUID() + '.tmp');
    writeFileSync(temp, data, {flag: 'wx', mode: 0o600});
    renameSync(temp, join(dir, name));
  };
}

// A single writer holds the OS lock until close, even between commits.
// SQLite rolls back a partial transaction after SIGKILL.
export function journal(dir, identity) {
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected a run directory without links');
  const root = realpathSync(dir);
  const save = writer(root);
  const db = openDatabase(root);
  try {
    db.exec(`PRAGMA locking_mode=EXCLUSIVE;
      PRAGMA synchronous=FULL;
      BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, data TEXT NOT NULL);
      COMMIT;`);
    const entries = db.prepare('SELECT data FROM events ORDER BY id').all().map(r => JSON.parse(r.data));
    if (entries.length && entries[0].identity !== identity) {
      throw new Error('Run inputs changed. Choose a new --run name.');
    }
    const insert = db.prepare('INSERT INTO events(data) VALUES (?)');
    function writeLog() {
      save('run.jsonl', entries.map(row => JSON.stringify(row)).join('\n') + '\n');
    }
    function record(event, detail = {}) {
      const row = { seq: entries.length + 1, at: new Date().toISOString(), event, ...detail };
      insert.run(JSON.stringify(row));
      entries.push(row);
      writeLog();
      console.log(row.at, event, row.job ?? '', row.outcome ?? row.note ?? '');
      return row;
    }
    if (entries.length) writeLog();
    function step(job, event, action) {
      const prior = entries.find(row => row.job === job && row.event === event);
      if (prior) return prior;
      return Promise.resolve(action()).then(detail => record(event, {job, ...detail}));
    }
    return { entries, record, step, save, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
