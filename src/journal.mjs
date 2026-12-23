import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function save(path, data) {
  writeFileSync(path + '.tmp', data);
  renameSync(path + '.tmp', path);
}

// A single writer holds the OS lock until close, even between commits.
// SQLite rolls back a partial transaction after SIGKILL.
export function journal(dir, identity) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'progress.sqlite'));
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
      save(join(dir, 'run.jsonl'), entries.map(row => JSON.stringify(row)).join('\n') + '\n');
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
    return { entries, record, step, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
