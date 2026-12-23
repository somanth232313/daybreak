import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { loadTarget } from './faults.mjs';
import { readFileSync } from 'node:fs';
import { review } from './review.mjs';
import { readPair, watch } from './revisions.mjs';
import { run } from './engine.mjs';

const {values} = parseArgs({ options: {
  candidate: {type:'string'}, intent: {type:'string'},
  repo: {type:'string',default:'.'}, base:{type:'string'}, head:{type:'string'},
  interval: {type:'string',default:'120'},
  target: { type: 'string', default: 'policy' },
  run: { type: 'string', default: 'local' },
  enforce: { type: 'boolean', default: false },
  live: { type: 'boolean', default: false },
  hours: { type: 'string', default: '0' },
  limit: { type: 'string', default: '16' },
  help: { type: 'boolean', short: 'h' }
}});
async function main() {
  if (values.help) {
    console.log('node src/cli.mjs [--target policy] [--run NAME] [--hours 0..24] [--live] [--limit 16]');
    console.log('Review [--enforce] --intent FILE (--candidate MODULE | --base REF --head REF [--repo DIR] [--hours N --interval SECONDS])');
    return;
  }
  if (!/^[\w-]{1,60}$/.test(values.run)) throw new Error('Use letters, digits, dash or underscore for --run');
  const duration = Math.ceil(Number(values.hours) * 3600000);
  const limit = Number(values.limit);
  if (!Number.isSafeInteger(duration) || duration < 0 || duration > 86400000 ||
      !Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid hours or case limit');
  const options = { live: values.live, duration, limit, name: values.run };
  if (options.live) {
    const { OMEGA_MODEL: model, SONAR_PROJECT_KEY: project, SONAR_REGION: region = 'eu' } = process.env;
    if (!model || !project || !['eu', 'us'].includes(region)) {
      throw new Error('Set OMEGA_MODEL, SONAR_PROJECT_KEY and optional SONAR_REGION (eu or us).');
    }
    Object.assign(options, { model, project, region });
  }
  if (values.enforce && !values.intent) throw new Error('--enforce requires a release intent file');
  const dir = resolve('runs', values.run);
  const rows = await launch(dir,options);
  console.log('Morning report', resolve(dir, 'morning.html'));
  const last = rows.at(-1);
  if (last.outcome === 'held' || (values.live && !values.intent && last.gate !== 'OK')) process.exitCode = 2;
  if (values.enforce && last.outcome === 'review') {
    console.error('Release blocked. Review and apply the repair before rerunning this check.');
    process.exitCode = 3;
  }
}

async function launch(dir,options) {
  const {candidate,target,base,head,intent} = values;
  if (!candidate && !base && !head && !intent) return run(loadTarget(target),dir,options);
  if (!intent || (candidate && (base || head || options.duration)) || (!candidate && !(base && head))) {
    throw new Error('Provide --intent and either a single --candidate file or both --base and --head refs.');
  }
  const rules = JSON.parse(readFileSync(intent,'utf8'));
  if (candidate) return review(loadTarget(target),readFileSync(candidate,'utf8'),rules,dir,options);
  const pair = readPair(values);
  const interval = Number(values.interval)*1000;
  if (!Number.isSafeInteger(interval) || interval<1000) throw new Error('Minimum polling interval is one second.');
  if (options.duration) return watch(pair,rules,dir,{...options,head,base,target,interval});
  const headSha = pair.tip();
  return review(pair.accepted,pair.source(headSha),rules,dir,{...options,baseSha:pair.baseSha,headSha});
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
