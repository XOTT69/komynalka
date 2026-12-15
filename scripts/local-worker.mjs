import {createHash} from 'node:crypto';
// In-memory Worker adapter for isolated development and tests. No production bindings.
import {AccountStore} from '../account-store.js';
import {DatabaseSync} from 'node:sqlite';
export function environment(seed={}){
  const values=new Map(Object.entries(seed).map(([k,v])=>[k,typeof v==='string'?v:JSON.stringify(v)]));
  const env={FIREBASE_PROJECT_ID:'pwakomun',ADMIN_PASS:'test-only-password',KV:{async get(k){return values.get(k)??null;},async put(k,v){values.set(k,v);},async delete(k){values.delete(k);},async list({limit=1000,cursor,prefix=''}={}){const keys=[...values.keys()].filter(key=>key.startsWith(prefix)).sort();const offset=Number(cursor||0);return{keys:keys.slice(offset,offset+limit).map(name=>({name})),list_complete:offset+limit>=keys.length,cursor:String(offset+limit)};}}};
  const instances=new Map(),stores=new Map(),background=new Set();
  const executionContext={waitUntil(task){background.add(task);task.finally(()=>background.delete(task));}};
  const flushBackground=async()=>{while(background.size)await Promise.all([...background]);};
  const database=new DatabaseSync(':memory:');
  env.ACCOUNT_STORE={idFromName:login=>login,get(login){if(!instances.has(login)){const data=new Map();stores.set(login,data);let tail=Promise.resolve();const ctx={waitUntil:executionContext.waitUntil,storage:{async get(k){return structuredClone(data.get(k));},async list({prefix='',limit=1000,startAfter=''}={}){return new Map([...data].filter(([key])=>key.startsWith(prefix)&&key>startAfter).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit).map(([key,value])=>[key,structuredClone(value)]));},async getAlarm(){return data.get('__alarm')||null;},async setAlarm(t){data.set('__alarm',t);},async deleteAlarm(){data.delete('__alarm');},async delete(k){data.delete(k);},async put(k,v){if(typeof k==='string')data.set(k,structuredClone(v));else for(const [key,value] of Object.entries(k))data.set(key,structuredClone(value));}},blockConcurrencyWhile(fn){const result=tail.then(fn);tail=result.catch(()=>{});return result;}};instances.set(login,new AccountStore(ctx,env));}return instances.get(login);}};
  // Only the derived administrator directory uses SQL. Other objects keep isolated maps.
  const get=env.ACCOUNT_STORE.get;env.ACCOUNT_STORE.get=login=>{const instance=get(login);if(login==='__admin_directory__'&&!instance.ctx.storage.sql)instance.ctx.storage.sql={exec(query,...bindings){const statement=database.prepare(query);return statement.columns().length?statement.all(...bindings):(statement.run(...bindings),[]);}};return instance;};
  const lookup=new Map(),resolve=env.ACCOUNT_STORE.get;
  env.ACCOUNT_STORE.idFromName=login=>{
    if(login.startsWith('__'))return login;
    const id=createHash('sha256').update(login).digest('hex');
    lookup.set(id,login);return id;
  };
  env.ACCOUNT_STORE.idFromString=id=>id;
  env.ACCOUNT_STORE.get=id=>resolve(lookup.get(id)??id);
  return {env,values,stores,executionContext,flushBackground};
}
