import assert from 'node:assert/strict';
import { test } from 'node:test';
import { propose, sonar, structured } from '../src/live.mjs';

test('Sonar retries throttling, checks main and keeps missing results unknown', async () => {
  const delays=[];
  const wait = async ms => delays.push(ms);
  let count=0;
  const get = async url => {
    assert.equal(url.hostname,'sonarqube.us');
    assert.equal(url.searchParams.get('branch'),'main');
    if (count++ === 0) return {ok:false,status:429};
    return {ok:true,json:async()=>({component:{measures:[{metric:'alert_status',value:'OK'}]}})};
  };
  assert.equal((await sonar('demo','us',get,wait)).outcome,'OK');
  assert.deepEqual(delays,[1000]);
  const unavailable = async () => { throw new Error('network'); };
  assert.equal((await sonar('demo','eu',unavailable,wait)).outcome,'UNKNOWN');
  assert.equal((await sonar('demo','eu',async()=>({ok:false,status:403}),wait)).outcome,'UNKNOWN');
});

test('reject invalid model output and code beyond the single assertion', async () => {
  assert.throws(()=>structured('not json'), /invalid JSON/);
  assert.deepEqual(structured('```json\n{"index":2}\n```'),{index:2});
  const step = (_id,_event,action) => action();
  const examples = {name:'f',choices:[{args:[2],expected:true}]};
  const api = {ask:()=>({index:0}), write:()=>({assertion:'assert.equal(subject.f(2),true); extra();'})};
  const result = await propose(api,step,'test',examples);
  assert.equal(result.choice,undefined);
  await assert.rejects(propose({...api,ask:()=>({index:99})},step,'test',examples),/invalid witness/);
  const veto = await propose({...api,write:()=>({assertion:'assert.equal(subject.f(2),true);'})},step,'test',examples);
  assert.equal(veto.choice,undefined);
});
