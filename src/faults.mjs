import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'acorn';

const flips = new Map([['<', '<='], ['<=', '<'], ['>', '>='], ['>=', '>'],
  ['===', '!=='], ['!==', '==='], ['&&', '||'], ['||', '&&']]);

export function loadTarget(dir, read = name => readFileSync(join(dir, name), 'utf8')) {
  const config = JSON.parse(read('daybreak.json'));
  const names = [config.module, config.tests];
  if (names.some(n => typeof n !== 'string' || !/^[a-zA-Z0-9_][\w.-]*\.mjs$/.test(n)) ||
      new Set([...names, 'daybreak.test.mjs', 'probe.mjs', 'changed.mjs']).size !== 5) {
    throw new Error('Use two distinct .mjs filenames beside daybreak.json');
  }
  for (const [name, {rule, inputs}] of Object.entries(config.contracts)) {
    const domain = a => Array.isArray(a) && a.length && a.every(Number.isSafeInteger);
    if (!/^[a-zA-Z_]\w*$/.test(name) || typeof rule !== 'string' || !rule.trim() ||
        !Array.isArray(inputs) || !inputs.every(domain) || inputs.length > 8 ||
        inputs.reduce((n, a) => n * a.length, 1) > 4096) {
      throw new Error('Invalid contract or too many inputs for ' + name);
    }
  }
  return { ...config, source: read(config.module), suite: read(config.tests) };
}

function* expressions(node) {
  if (!node || typeof node !== 'object') return;
  if (flips.has(node.operator)) yield node;
  for (const child of Object.values(node)) yield* expressions(child);
}

function alternatives(node, extended) {
  const first = flips.get(node.operator);
  if (!extended || node.type === 'LogicalExpression') return [first];
  return [first, ...['<','<=','>','>=','===','!=='].filter(op => op !== first && op !== node.operator)];
}

export function plan(target, extended = false) {
  const tokens = [];
  const tree = parse(target.source, { ecmaVersion: 'latest', sourceType: 'module', onToken: tokens });
  const faults = [];
  for (const item of tree.body) {
    const fn = item.declaration;
    if (fn?.type !== 'FunctionDeclaration' || !Object.hasOwn(target.contracts, fn.id.name)) continue;
    const name = fn.id.name;
    if (fn.async || fn.generator || fn.params.length !== target.contracts[name].inputs.length) {
      throw new Error('Expected a synchronous function matching the input domains for ' + name);
    }
    for (const expr of expressions(fn.body)) {
      const token = tokens.find(t => t.start >= expr.left.end && t.end <= expr.right.start &&
        target.source.slice(t.start, t.end) === expr.operator);
      if (!token) throw new Error('Cannot locate operator in ' + name);
      const { start, end } = token;
      const line = target.source.slice(0, start).split('\n').length;
      const before = target.source.slice(expr.start, expr.end);
      const code = target.source.slice(fn.start, fn.end);
      alternatives(expr, extended).forEach((op, rank) => {
        const after = target.source.slice(expr.start, start) + op + target.source.slice(end, expr.end);
        faults.push({ name, line, before, after, start, end, op, rank, code });
      });
    }
  }
  if (!faults.length) throw new Error('No supported comparisons in named exported functions');
  return faults.sort((a,b) => a.rank - b.rank).map((fault, i) =>
    ({ ...fault, id: 'M' + String(i + 1).padStart(2, '0') }));
}

export function mutate(source, { start, end, op }) {
  return source.slice(0, start) + op + source.slice(end);
}

export function combinations(domains) {
  return domains.reduce((rows, col) => rows.flatMap(row => col.map(x => [...row, x])), [[]]);
}
