import { closeSync, constants, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

// Resolve one real directory entry at a time. Never follow a link supplied as
// an input, including links in intermediate folders and in the target manifest.
function entry(parent, name) {
  const item = readdirSync(parent, { withFileTypes: true }).find(e => e.name === name);
  if (!item || item.isSymbolicLink()) throw new Error('Missing or linked input: ' + name);
  return join(parent, item.name);
}

function parts(path) {
  if (!path || /[\\:]/.test(path) || path.includes('\0') || path.startsWith('/') || path.split('/').includes('..')) {
    throw new Error('Use a project-relative path without parent traversal');
  }
  return path.split('/').filter(part => part && part !== '.');
}

function descend(root, folders) {
  let dir = realpathSync(root);
  for (const folder of folders) {
    dir = entry(dir, folder);
    if (!lstatSync(dir).isDirectory()) throw new Error('Expected an input directory');
  }
  return dir;
}

export function localTarget(path) {
  return descend(process.cwd(), parts(path));
}

export function readInput(path, suffix, root = process.cwd()) {
  const folders = parts(path);
  const name = folders.pop();
  if (!name?.endsWith(suffix)) throw new Error('Expected a ' + suffix + ' file');
  const file = entry(descend(root, folders), name);
  if (!lstatSync(file).isFile()) throw new Error('Expected a regular file');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return readFileSync(fd, 'utf8'); }
  finally { closeSync(fd); }
}

export function readLog(path) {
  if (parts(path)[0] !== 'runs') throw new Error('Use a log under runs/');
  return readInput(path, '.jsonl');
}

export function childDirectory(parent, name) {
  if (!/^[\w-]{1,64}$/.test(name)) throw new Error('Invalid directory name');
  const dir = join(realpathSync(parent), name);
  try { mkdirSync(dir, {mode: 0o700}); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected a run directory without links');
  return realpathSync(dir);
}

export function runDirectory(name) {
  if (!/^[\w-]{1,60}$/.test(name)) throw new Error('Use letters, digits, dash or underscore for --run');
  return childDirectory(childDirectory(process.cwd(), 'runs'), name);
}
