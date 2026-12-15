import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../worker.js';
import {environment,legacyAccount} from './helpers.mjs';
const hash=createHash('sha256').update('test-password').digest('hex');
const auth=login=>`Bearer login:${Buffer.from(login).toString('base64')}:${hash}`;
function req(login,body){return new Request('https://test.workers.dev',{method:body?'POST':'GET',headers:{Authorization:auth(login),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});}
async function loginAdmin(env){const response=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'admin_login',pass:env.ADMIN_PASS})}),env),data=await response.json();assert.equal(response.status,200);assert.ok(data.token);return data.token;}
test('existing account read preserves all historical data and raw recovery snapshot',async()=>{const legacy=legacyAccount(hash);const {env,stores}=environment({anna:legacy});const result=await (await worker.fetch(req('anna'),env)).json();assert.equal(result.success,true);assert.equal(result.data.syncProtocol,2);assert.deepEqual(result.data.addresses,legacy.addresses);assert.equal(stores.get('anna').get('legacy-original').raw,JSON.stringify(legacy));assert.equal(stores.get('anna').get('account').revision,1);});
test('two devices cannot overwrite each other; identical retry is idempotent',async()=>{const {env}=environment({anna:legacyAccount(hash)});const cloud=(await(await worker.fetch(req('anna'),env)).json()).data;const body={addresses:cloud.addresses,currentAddressId:'home',baseRevision:1,clientMutationId:'a'};body.addresses[0].records[0].note='First';const results=await Promise.all([worker.fetch(req('anna',body),env),worker.fetch(req('anna',{...body,clientMutationId:'b'}),env)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const winningBody=results[0].status===200?body:{...body,clientMutationId:'b'};assert.equal((await worker.fetch(req('anna',winningBody),env)).status,200);const final=(await(await worker.fetch(req('anna'),env)).json()).data;assert.equal(final.revision,2);assert.equal(final.addresses[0].records[0].note,'First');});
test('legacy snapshot writers are rejected, not allowed to erase other-device records',async()=>{const {env}=environment({anna:legacyAccount(hash)});assert.equal((await worker.fetch(req('anna',{addresses:[]}),env)).status,400);const res=await worker.fetch(req('anna',{addresses:legacyAccount(hash).addresses}),env);assert.equal(res.status,409);assert.equal((await res.json()).error,'SYNC_UPGRADE_REQUIRED');});
test('bare UID and view-only share writes are rejected by server',async()=>{const token='a'.repeat(40);const {env}=environment({anna:legacyAccount(hash),'uid:test':'anna',[`share:${token}`]:{login:'anna',addressId:'home'}});const fake=new Request('https://test.workers.dev',{headers:{Authorization:'Bearer uid:test'}});assert.equal((await worker.fetch(fake,env)).status,401);const share=new Request(`https://test.workers.dev?share=${token}`,{method:'POST',body:JSON.stringify({addresses:[]})});assert.equal((await worker.fetch(share,env)).status,403);});
test('accounts require their own credentials; missing admin secret has no default password',async()=>{const {env}=environment({anna:legacyAccount(hash)});const unauthorized=new Request('https://test.workers.dev',{headers:{Authorization:auth('anna').replace(hash,'0'.repeat(64))}});assert.equal((await worker.fetch(unauthorized,env)).status,403);delete env.ADMIN_PASS;assert.equal((await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'admin_login',pass:'admin123'})}),env)).status,503);});
test('private admin entry is visible only to the authenticated owner',async()=>{
  const {env}=environment({xott69:legacyAccount(hash),anna:legacyAccount(hash)});
  env.ADMIN_OWNER_LOGIN='xott69';
  const access=authorization=>worker.fetch(new Request('https://test.workers.dev/?admin-access=1',{headers:authorization?{Authorization:authorization}:{}}),env);
  assert.equal((await access()).status,401);
  assert.equal((await access(auth('xott69').replace(hash,'0'.repeat(64)))).status,403);
  assert.deepEqual(await (await access(auth('anna'))).json(),{success:true,allowed:false});
  assert.deepEqual(await (await access(auth('xott69'))).json(),{success:true,allowed:true});
  delete env.ADMIN_OWNER_LOGIN;
  assert.deepEqual(await (await access(auth('xott69'))).json(),{success:true,allowed:false});
});
test('admin listing paginates all keys and includes Google-only accounts',async()=>{const seed={anna:legacyAccount(hash),uid_google:{...legacyAccount(hash),pass:undefined}};for(let i=0;i<1001;i++)seed[`rl:${String(i).padStart(4,'0')}`]='1';const {env}=environment(seed);const adminToken=await loginAdmin(env);const res=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'admin_stats',adminToken})}),env);assert.deepEqual((await res.json()).users.map(u=>u.login).sort(),['anna','uid_google']);});
test('request body limit applies without Content-Length; CORS accepts owned production domains only',async()=>{const {env}=environment();const large=new Request('https://test.workers.dev',{method:'POST',body:' '.repeat(513*1024)});assert.equal((await worker.fetch(large,env)).status,413);for(const origin of ['https://komynalka.vercel.app','https://mykomunalka.pp.ua','https://www.mykomunalka.pp.ua']){const preflight=await worker.fetch(new Request('https://test.workers.dev',{method:'OPTIONS',headers:{Origin:origin}}),env);assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);}for(const origin of ['https://unknown.example','https://mykomunalka.pp.ua.attacker.example'])assert.equal((await worker.fetch(new Request('https://test.workers.dev',{headers:{Origin:origin}}),env)).status,403);});

test('authenticated feedback is private, validated and manageable from admin without changing utility data',async()=>{
  const legacy=legacyAccount(hash),{env,values}=environment({anna:legacy});
  const before=values.get('anna');
  assert.equal((await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'feedback_submit',type:'idea',message:'Корисна ідея для застосунку'})}),env)).status,401);
  assert.equal((await worker.fetch(req('anna',{action:'feedback_submit',type:'wrong',message:'Достатньо довге повідомлення'}),env)).status,400);
  const sent=await worker.fetch(req('anna',{action:'feedback_submit',type:'problem',message:'Не бачу нагадування у потрібний день',contact:'anna@example.com',appVersion:'5.10.0'}),env);assert.equal(sent.status,200);
  assert.equal(values.get('anna'),before);
  const key=[...values.keys()].find(name=>name.startsWith('feedback:'));assert.ok(key);
  const stored=JSON.parse(values.get(key));assert.equal(stored.login,'anna');assert.equal(stored.status,'new');assert.equal('addresses' in stored,false);
  const adminToken=await loginAdmin(env);
  const admin=body=>worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({adminToken,...body})}),env);
  const listed=await(await admin({action:'admin_feedback_list'})).json();assert.equal(listed.feedback.length,1);assert.equal(listed.feedback[0].message,stored.message);
  assert.equal((await admin({action:'admin_feedback_update',id:stored.id,status:'done'})).status,200);assert.equal(JSON.parse(values.get(key)).status,'done');
});
test('pre-login feedback accepts login failures without account access and resists simple spam',async()=>{
  const {env,values}=environment();const send=body=>worker.fetch(new Request('https://test.workers.dev',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.9'},body:JSON.stringify({action:'feedback_public_submit',...body})}),env);
  assert.equal((await send({category:'google',message:'Google повертає мене назад на екран входу',contact:'guest@example.com'})).status,200);
  let entries=[...values.entries()].filter(([key])=>key.startsWith('feedback:'));assert.equal(entries.length,1);const item=JSON.parse(entries[0][1]);assert.equal(item.source,'pre_auth');assert.equal(item.login,'');assert.equal(item.category,'google');assert.equal(JSON.stringify(item).includes('203.0.113.9'),false);
  assert.equal((await send({category:'google',message:'valid message from a bot',website:'filled-by-bot'})).status,200);assert.equal([...values.keys()].filter(key=>key.startsWith('feedback:')).length,1);
  assert.equal((await send({category:'invalid',message:'Досить довге повідомлення'})).status,400);
  for(let i=0;i<2;i++)assert.equal((await send({category:'login',message:`Не можу увійти у свій акаунт ${i}`})).status,200);
  assert.equal((await send({category:'login',message:'Четверте повідомлення за день'})).status,429);
});

test('a committed account remains discoverable and exportable when its KV mirror fails',async()=>{
  const {env,values}=environment();const put=env.KV.put;env.KV.put=async(key,value)=>{if(key==='anna')throw new Error('mirror unavailable');return put(key,value);};
  const register=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'auth_register',login:'anna',password:'test-password'})}),env);const registered=await register.json();assert.equal(register.status,201);const snapshot=legacyAccount(hash);const headers={Authorization:`Bearer ${registered.sessionToken}`};const response=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',headers,body:JSON.stringify({addresses:snapshot.addresses,currentAddressId:'home',baseRevision:1,clientMutationId:'new-account'})}),env);assert.equal(response.status,200);assert.equal(values.has('anna'),false);assert.equal((await(await worker.fetch(new Request('https://test.workers.dev',{headers}),env)).json()).data.addresses[0].records[0].total,151.9);
  const adminToken=await loginAdmin(env);const stats=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'admin_stats',adminToken})}),env);assert.deepEqual((await stats.json()).users.map(u=>u.login),['anna']);
});

test('maintenance blocks writers and paginated backups retain UID and share mappings verbatim',async()=>{
  const mapping='anna',share=JSON.stringify({login:'anna',addressId:'home'});const {env}=environment({anna:legacyAccount(hash),'uid:google':mapping,'share:example':share});env.MAINTENANCE_MODE='read-only';assert.equal((await worker.fetch(req('anna',{addresses:legacyAccount(hash).addresses,baseRevision:1,clientMutationId:'blocked'}),env)).status,503);
  const adminToken=await loginAdmin(env);const response=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'admin_backup_page',adminToken})}),env);const backup=await response.json();assert.equal(backup.readOnly,true);assert.equal(backup.entries.find(e=>e.name==='uid:google').value,mapping);assert.equal(backup.entries.find(e=>e.name==='share:example').value,share);
});

test('old share_ links with phone metadata and capitalized account keys keep working',async()=>{
  const legacy=legacyAccount(hash);const token='legacy_link_12345';const {env,values}=environment({Marina:legacy,[`share_${token}`]:{phone:'Marina',addressId:'home'}});
  const login=await worker.fetch(req('marina'),env);assert.equal(login.status,200);assert.equal((await login.json()).data.linkedLogin,'Marina');
  const share=await worker.fetch(new Request(`https://test.workers.dev?share=${token}`),env);assert.equal(share.status,200);assert.equal((await share.json()).data.addresses[0].records[0].total,151.9);assert.equal(values.has('marina'),false);
});
test('opaque old accounts are preserved and flagged; Google and share aliases are not accounts',async()=>{
  const opaque='synthetic-old-opaque-value';const {env,values}=environment({anna:legacyAccount(hash),encrypted:opaque,google_example:'anna',share_old:{phone:'anna',addressId:'home'},_broadcast:{message:'Test'}});
  const adminToken=await loginAdmin(env);const res=await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'admin_stats',adminToken})}),env);const data=await res.json();assert.deepEqual(data.users.map(u=>u.login),['anna']);assert.equal(data.unrecognizedAccounts,1);assert.equal((await worker.fetch(req('encrypted'),env)).status,503);assert.equal(values.get('encrypted'),opaque);
});
test('an edited community tariff loses approval and corrupt tariff data is never shown as empty',async()=>{
  const {env,values}=environment({anna:legacyAccount(hash)});
  const adminToken=await loginAdmin(env);
  const publish=async water=>(await worker.fetch(req('anna',{action:'publish_tariff',name:'Міський тариф',author:'Анна',tariffs:{water}}),env)).json();
  const first=await publish(40);assert.equal(first.success,true);
  const moderate=async body=>worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({adminToken,...body})}),env);
  assert.equal((await moderate({action:'admin_verify_tariff',id:first.id})).status,200);
  assert.equal(JSON.parse(values.get('community_tariffs'))[0].verified,true);
  assert.equal((await publish(50)).success,true);
  assert.equal(JSON.parse(values.get('community_tariffs'))[0].verified,false);
  values.set('community_tariffs','not-json');
  const authoritative=await moderate({action:'admin_get_tariffs'});assert.equal(authoritative.status,200);assert.equal((await authoritative.json()).tariffs[0].verified,false);
  assert.equal(values.get('community_tariffs'),'not-json');
});
test('push subscriptions are authenticated, schedule an alarm and do not alter account history',async()=>{
  const {createECDH,randomBytes}=await import('node:crypto');const key=createECDH('prime256v1');key.generateKeys();const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/local-test',keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
  const legacy=legacyAccount(hash),{env,stores,values}=environment({anna:legacy});Object.assign(env,{VAPID_PUBLIC_KEY:'public-test',VAPID_PRIVATE_KEY:'private-test',VAPID_SUBJECT:'https://example.com'});
  const config=await(await worker.fetch(new Request('https://test.workers.dev?push-config=1'),env)).json();assert.equal(config.enabled,true);assert.equal(JSON.stringify(config).includes('private-test'),false);
  const subscribedAt=Date.now(),response=await worker.fetch(req('anna',{action:'push_subscribe',subscription}),env);assert.equal(response.status,200);assert.ok(stores.get('anna').get('__alarm')>=subscribedAt&&stores.get('anna').get('__alarm')<=Date.now()+6000);assert.deepEqual(JSON.parse(values.get('anna')),legacy);
  stores.get('anna').set('__alarm',Date.now()+86400000);const status=await(await worker.fetch(req('anna',{action:'push_status',endpoint:subscription.endpoint}),env)).json();assert.equal(status.subscribed,true);assert.ok(status.nextCheckAt<=Date.now()+6000);
  const cloud=(await(await worker.fetch(req('anna'),env)).json()).data;cloud.addresses[0].prefs={...cloud.addresses[0].prefs,remindersEnabled:true,remWaterStart:20,remWaterEnd:25};stores.get('anna').set('__alarm',Date.now()+86400000);assert.equal((await worker.fetch(req('anna',{addresses:cloud.addresses,currentAddressId:'home',baseRevision:cloud.revision,clientMutationId:'reminder-edit'}),env)).status,200);assert.ok(stores.get('anna').get('__alarm')<=Date.now()+6000);
  assert.equal((await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'push_subscribe',subscription})}),env)).status,401);
  await worker.fetch(req('anna',{action:'push_unsubscribe',endpoint:subscription.endpoint}),env);assert.equal(stores.get('anna').has('__alarm'),false);
});
test('push test reaches only the signed-in account’s subscribed device, with a cooldown and no account edits',async()=>{
  const {createECDH,randomBytes}=await import('node:crypto');
  const keys=()=>{const key=createECDH('prime256v1');key.generateKeys();return{public:key.getPublicKey().toString('base64url'),private:key.getPrivateKey().toString('base64url')};};
  const user=keys(),vapid=keys(),subscription={endpoint:'https://fcm.googleapis.com/fcm/send/own-device',keys:{p256dh:user.public,auth:randomBytes(16).toString('base64url')}};
  const legacy=legacyAccount(hash),{env,values}=environment({anna:legacy,bob:legacyAccount(hash)});
  Object.assign(env,{VAPID_PUBLIC_KEY:vapid.public,VAPID_PRIVATE_KEY:vapid.private,VAPID_SUBJECT:'https://example.com'});
  const originalFetch=globalThis.fetch;let delivered=0;
  globalThis.fetch=async(url,options)=>{assert.equal(String(url),subscription.endpoint);assert.equal(options.redirect,'manual');delivered++;return new Response(null,{status:201});};
  try{
    assert.equal((await worker.fetch(req('anna',{action:'push_subscribe',subscription}),env)).status,200);
    const alien=await worker.fetch(req('bob',{action:'push_test',endpoint:subscription.endpoint}),env);assert.equal(alien.status,409);assert.equal((await alien.json()).error,'PUSH_NOT_CONNECTED');
    assert.equal((await worker.fetch(new Request('https://test.workers.dev',{method:'POST',body:JSON.stringify({action:'push_test',endpoint:subscription.endpoint})}),env)).status,401);
    assert.equal((await worker.fetch(req('anna',{action:'push_test',endpoint:subscription.endpoint+'-other'}),env)).status,409);
    const target={addressId:'home',id:'water',cycle:'2026-08'};
    const bad=await worker.fetch(req('anna',{action:'push_test',endpoint:subscription.endpoint,target:{...target,cycle:'2026-13'}}),env);
    assert.equal(bad.status,400);assert.equal((await bad.json()).error,'INVALID_TEST_TARGET');assert.equal(delivered,0);
    const sent=await worker.fetch(req('anna',{action:'push_test',endpoint:subscription.endpoint,target}),env);assert.equal(sent.status,200);assert.ok((await sent.json()).sentAt>0);
    const again=await worker.fetch(req('anna',{action:'push_test',endpoint:subscription.endpoint}),env);assert.equal(again.status,429);assert.equal((await again.json()).error,'TEST_RATE_LIMITED');
    assert.ok((await(await worker.fetch(req('anna',{action:'push_status',endpoint:subscription.endpoint}),env)).json()).lastTestAt>0);
    assert.equal(delivered,1);assert.deepEqual(JSON.parse(values.get('anna')),legacy);
  }finally{globalThis.fetch=originalFetch;}
});
