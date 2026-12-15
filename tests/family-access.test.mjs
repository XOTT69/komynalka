import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';
import {environment,legacyAccount} from './helpers.mjs';
const hash='b'.repeat(64);
function setup(){
  const account=legacyAccount(hash);
  account.addresses.push({id:'other',name:'Hidden',records:[]});
  const {env,stores}=environment({anna:account,ivan:legacyAccount(hash),olga:legacyAccount(hash)});
  async function call(login,op,rest={}){
    const res=await worker.fetch(new Request('https://test.invalid',{method:'POST',headers:login?{Authorization:'Bearer login:'+btoa(login)+':'+hash}:{},body:JSON.stringify({action:'family',op,...rest})}),env);
    return {status:res.status,...await res.json()};
  }
  return {call,stores};
}
test('family invitation binds one member, strips private fields, tracks rights and prevents stale writes',async()=>{
  const {call,stores}=setup();
  assert.equal((await call('','list')).status,401);
  const {code,grant}=await call('anna','invite',{addressId:'home',role:'viewer'});
  assert.ok(code);
  const id=grant.id;
  assert.equal((await call('anna','accept',{code,name:'Anna'})).success,false);
  assert.equal((await call('ivan','accept',{code,name:'Іван'})).status,200);
  assert.equal((await call('olga','accept',{code,name:'Olga'})).status,403);
  assert.deepEqual((await call('ivan','list')).joined,[{id,label:'Мій дім'}]);
  const data=await call('ivan','open',{id,addressId:'other'});
  assert.equal(data.records.length,1);
  assert.doesNotMatch(JSON.stringify(data),/Hidden|note|customField|passHash|anna/);
  const pay={id,revision:data.revision,record:42,role:'family'};
  assert.equal((await call('ivan','paid',pay)).status,403);
  assert.equal((await call('anna','role',{id,role:'tenant'})).status,200);
  assert.equal((await call('ivan','paid',pay)).status,403);
  assert.equal((await call('ivan','reading',{id,month:'2026-09',meter:'wCur',reading:131})).status,200);
  assert.equal((await call('anna','list')).events[0].reading,131);
  await call('anna','role',{id,role:'family'});
  assert.equal((await call('ivan','paid',{...pay,revision:0})).status,409);
  assert.equal((await call('ivan','paid',pay)).status,200);
  const state=stores.get('anna').get('account');
  assert.equal(state.revision,data.revision+1);
  assert.equal(state.value.addresses[0].records[0].paidAmount,151.9);
  assert.equal(state.value.addresses[0].records[0].customField,'preserve');
  assert.equal((await call('anna','revoke',{id})).status,200);
  assert.equal((await call('ivan','open',{id})).status,403);
  assert.equal((await call('ivan','accept',{code,name:'Іван'})).status,403);
});
test('expired, cancelled and malformed invitations grant no access',async()=>{
  const {call,stores}=setup();
  const params={addressId:'home',role:'tenant'};
  const {code,grant}=await call('anna','invite',params);
  assert.equal((await call('ivan','accept',{code:code+'x',name:'I'})).status,403);
  stores.get('anna').get('family').grants[0].expires=1;
  assert.equal((await call('ivan','accept',{code,name:'I'})).status,403);
  const next=await call('anna','invite',params);
  await call('anna','revoke',{id:next.grant.id});
  assert.equal((await call('ivan','accept',{code:next.code,name:'I'})).status,403);
  assert.equal((await call('anna','list')).grants.length,0);
});
