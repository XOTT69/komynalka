import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const queueSource=await readFile(new URL('../sync-queue.js',import.meta.url),'utf8');
const storeSource=await readFile(new URL('../data-store.js',import.meta.url),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
function setup(){const data=new Map();const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};const context={window:{localStorage:storage},Date,Math,JSON};vm.runInNewContext(queueSource,context);vm.runInNewContext(storeSource,context);return{storage,data,api:context.window.KomunalkaData,queue:context.window.KomunalkaSyncQueue};}
const snapshot=()=>({addresses:[{id:'home',name:'Дім',tariffs:{water:30.38},prefs:{},customServices:[],records:[{id:1,month:'2026-08',total:151.9,waterCost:151.9,wPrev:124,wCur:129,note:'Старий запис',paid:true,customField:{keep:true}}]}],currentAddressId:'home'});
test('legacy backup is byte-for-byte unchanged; accounts and drafts are isolated',()=>{const {storage,api}=setup();const raw=JSON.stringify(snapshot());storage.setItem('komynalka_backup',raw);const a=api.create(storage,'a'),b=api.create(storage,'b');a.initialize(snapshot(),1);b.initialize({addresses:[],currentAddressId:'default'},0);a.saveDraft('home','2026-09',{wCur:'0',paidAmount:'20'});assert.equal(b.draft('home','2026-09'),null);assert.equal(a.draft('other','2026-09'),null);assert.equal(a.draft('home','2026-10'),null);assert.equal(a.draft('home','2026-09').wCur,'0');assert.equal(b.read().local.addresses.length,0);assert.equal(storage.getItem('komynalka_backup'),raw);});
test('new edits during an in-flight save are persisted and sent after the earlier acknowledgement',async()=>{const {storage,api,queue}=setup();const store=api.create(storage,'a');const base=snapshot();store.initialize(base,1);const first=clone(base);first.addresses[0].records[0].note='A';store.stage(first);let release;const gate=new Promise(r=>release=r);const sent=[];const drain=queue.createDrain(store,async state=>{sent.push(state.local.addresses[0].records[0].note);if(sent.length===1)await gate;return{success:true,revision:sent.length+1};});const running=drain();const second=clone(first);second.addresses[0].records[0].note='B';store.stage(second);assert.equal(api.create(storage,'a').read().local.addresses[0].records[0].note,'B');release();await running;assert.deepEqual(sent,['A','B']);assert.equal(store.read().pending,null);assert.equal(store.read().base.addresses[0].records[0].note,'B');});
test('server errors and protected responses retain pending edits',async()=>{for(const response of [{success:false,error:'FAILED'},{success:true,protected:true}]){const {storage,api,queue}=setup();const store=api.create(storage,'a');store.initialize(snapshot(),1);const next=snapshot();next.addresses[0].records[0].note='Offline';store.stage(next);await assert.rejects(queue.createDrain(store,async()=>response)());assert.ok(store.read().pending);assert.equal(store.read().local.addresses[0].records[0].note,'Offline');}});
test('three-way merge preserves independent edits and unknown fields',()=>{const {storage,api}=setup();const store=api.create(storage,'a');const base=snapshot();store.initialize(base,1);const local=clone(base);local.addresses[0].records.push({id:2,month:'2026-09',total:20});store.stage(local);const remote=clone(base);remote.addresses[0].name='Перейменовано';const state=store.initialize(remote,2);assert.equal(state.conflict,null);assert.equal(state.local.addresses[0].records.length,2);assert.equal(state.local.addresses[0].name,'Перейменовано');assert.equal(state.local.addresses[0].records[0].customField.keep,true);assert.ok(state.pending);});
test('same-field conflict preserves both copies and requires explicit durable resolution',()=>{const {storage,api}=setup();const store=api.create(storage,'a');const base=snapshot();store.initialize(base,1);const local=clone(base),remote=clone(base);local.addresses[0].records[0].note='Local';remote.addresses[0].records[0].note='Remote';store.stage(local);const state=store.initialize(remote,2);assert.ok(state.conflict.paths.length);assert.equal(state.local.addresses[0].records[0].note,'Local');store.resolve('remote');assert.equal(store.backup('conflict').local.addresses[0].records[0].note,'Local');assert.equal(store.read().local.addresses[0].records[0].note,'Remote');});
test('failed backup aborts destructive resolution, corrupt envelopes are never reset',()=>{const {storage,api}=setup();const store=api.create(storage,'a');store.initialize(snapshot(),1);const local=snapshot(),remote=snapshot();local.addresses[0].name='L';remote.addresses[0].name='R';store.stage(local);store.initialize(remote,2);const before=storage.getItem(store.key),write=storage.setItem;storage.setItem=()=>{throw new Error('quota');};assert.throws(()=>store.resolve('remote'));assert.equal(storage.getItem(store.key),before);storage.setItem=write;storage.setItem(store.key,'{bad');assert.throws(()=>store.initialize(snapshot(),3));assert.equal(storage.getItem(store.key),'{bad');});

test('independent records for the same billing month raise a conflict and keep both original versions',()=>{
 const {storage,api}=setup(),store=api.create(storage,'a'),base={addresses:[{id:'home',records:[]}]};store.initialize(base,1);
 const local=clone(base),remote=clone(base);local.addresses[0].records=[{id:'device-a',month:'2026-10',total:100}];remote.addresses[0].records=[{id:'device-b',month:'2026-10',total:200}];store.stage(local);
 const state=store.initialize(remote,2);assert.ok(state.conflict.paths.some(path=>path.includes('2026-10')));assert.deepEqual(clone(state.local),local);assert.deepEqual(clone(state.conflict.remote),remote);
});

test('late success and conflict responses cannot erase a newer revision or unresolved conflict',async()=>{
  for(const conflict of [false,true])for(const resolved of [false,true]){
    const {api,storage,queue}=setup();
    const a=api.create(storage,'owner'),b=api.create(storage,'owner');
    a.initialize(snapshot(),1);
    const edit=snapshot();edit.addresses[0].name='Local';a.stage(edit);
    let release;
    const pending=queue.createDrain(a,()=>new Promise(done=>{release=done;}))();
    const remote=snapshot();remote.addresses[0].name='Remote';
    assert.ok(b.initialize(remote,3).conflict);
    if(resolved)b.resolve('remote');
    const before=storage.getItem(b.key);
    release(conflict?{conflict:true,remote:snapshot(),revision:2}:{success:true,revision:2});
    const result=await pending;
    assert.equal(storage.getItem(b.key),before);
    assert.equal(!!result.conflict,!resolved);
  }
});
test('failed acknowledgement stays retryable after reload and returned snapshots are isolated',async()=>{
  const {api,storage,queue}=setup(),store=api.create(storage,'owner');
  const initial=snapshot(),state=store.initialize(initial,1);
  state.local.addresses[0].name='Changed';
  assert.equal(state.base.addresses[0].name,'Дім');
  assert.equal(initial.addresses[0].name,'Дім');
  const staged=store.stage(state.local);
  const write=storage.setItem;
  storage.setItem=()=>{throw Error('QuotaExceededError');};
  await assert.rejects(queue.createDrain(store,async()=>({success:true,revision:2}))(),/QuotaExceeded/);
  storage.setItem=write;
  const reopened=api.create(storage,'owner');
  assert.equal(reopened.read().pending.id,staged.pending.id);
  await queue.createDrain(reopened,async()=>({success:true,revision:2}))();
  assert.equal(reopened.read().pending,null);
  assert.equal(reopened.read().base.addresses[0].name,'Changed');
});
