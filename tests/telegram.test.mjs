import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../worker.js';
import {prepareBot,webhookSecret} from '../telegram.js';
import {deliverReminders} from '../push-delivery.js';
import {environment,legacyAccount} from './helpers.mjs';
const hash=createHash('sha256').update('test-password').digest('hex');
const auth=login=>`Bearer login:${Buffer.from(login).toString('base64')}:${hash}`;
const account=(login,action,fields={})=>new Request('https://test.workers.dev/',{method:'POST',headers:{Authorization:auth(login),'Content-Type':'application/json'},body:JSON.stringify({action,...fields})});
const incoming=(text,secret)=>new Request('https://test.workers.dev/telegram',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':secret,'Content-Type':'application/json'},body:JSON.stringify({message:{chat:{id:12345,type:'private'},text}})});
test('Telegram requires an authenticated account and private webhook, links once, and never changes readings',async()=>{
 const originalFetch=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url:String(url),body:JSON.parse(options.body)});const method=String(url).split('/').at(-1);return Response.json({ok:true,result:method==='getMe'?{username:'KomunalkaTestBot'}:method==='getWebhookInfo'?{url:''}:true});};
 const legacy=legacyAccount(hash),{env,stores,values}=environment({anna:legacy});env.TG_BOT_TOKEN='test-bot-token';
 try{
  const firstRequest=account('anna','telegram_status');assert.match(firstRequest.headers.get('Authorization'),/^Bearer login:/);const unavailable=await worker.fetch(firstRequest,env),initial=await unavailable.json();assert.equal(initial.connected,false,JSON.stringify(initial));
  assert.equal((await worker.fetch(new Request('https://test.workers.dev/',{method:'POST',body:JSON.stringify({action:'telegram_begin'})}),env)).status,401);
  const begin=await(await worker.fetch(account('anna','telegram_begin'),env)).json();assert.equal(begin.success,true);assert.match(begin.url,/^https:\/\/t\.me\/KomunalkaTestBot\?start=[a-f0-9]{32}$/);
  const token=new URL(begin.url).searchParams.get('start'),secret=await webhookSecret(env);
  assert.equal((await worker.fetch(incoming(`/start ${token}`,'wrong'),env)).status,403);
  assert.equal((await worker.fetch(incoming(`/start ${token}`,secret),env)).status,200);
  assert.equal((await(await worker.fetch(account('anna','telegram_status'),env)).json()).connected,true);
  assert.equal(values.has(`tg-link:${token}`),false);assert.equal(values.get('tg-chat:12345'),'anna');
  assert.deepEqual(JSON.parse(values.get('anna')),legacy);
  assert.equal((await worker.fetch(new Request('https://test.workers.dev/',{method:'POST',body:JSON.stringify({action:'telegram_test'})}),env)).status,401);
  const target={addressId:'home',id:'water',cycle:'2026-08'};
  const rejected=await worker.fetch(account('anna','telegram_test',{target:{...target,addressId:'other'}}),env);
  assert.equal(rejected.status,400);
  const tested=await worker.fetch(account('anna','telegram_test',{target}),env);assert.equal(tested.status,200);assert.ok((await tested.json()).sentAt>0);
  const reminderUrl=new URL(calls.filter(call=>call.url.endsWith('/sendMessage')).at(-1).body.text.split('\n').at(-1));
  assert.equal(reminderUrl.origin,'https://mykomunalka.pp.ua');
  assert.deepEqual(Object.fromEntries(reminderUrl.searchParams),{address:'home',reminder:'water',month:'2026-08'});
  assert.equal(reminderUrl.hash,'#calc');
  const again=await worker.fetch(account('anna','telegram_test'),env);assert.equal(again.status,429);assert.equal((await again.json()).error,'TEST_RATE_LIMITED');
  assert.ok((await(await worker.fetch(account('anna','telegram_status'),env)).json()).lastTestAt>0);
  assert.equal(calls.filter(call=>call.url.endsWith('/sendMessage')).length>=2,true);
  assert.deepEqual(JSON.parse(values.get('anna')),legacy);
  const state=stores.get('anna');state.get('account').value.addresses[0].prefs={showWater:true,showElectro:false,showGas:false,remindersEnabled:true,remWaterStart:20,remWaterEnd:25};
  const storage={get:async k=>structuredClone(state.get(k)),put:async(k,v)=>state.set(k,structuredClone(v)),setAlarm:async v=>state.set('__alarm',v),deleteAlarm:async()=>state.delete('__alarm')};
  const ctx={storage},now=new Date('2026-09-21T06:00:00Z');let delivered=0;
  await deliverReminders(ctx,env,async()=>assert.fail('No push subscription'),now,async(_env,chat,text)=>{assert.equal(chat,'12345');assert.match(text,/Вода/);assert.equal(text.includes('280'),false);delivered++;return 200;});
  await deliverReminders(ctx,env,async()=>assert.fail('No push subscription'),now,async()=>{delivered++;return 200;});assert.equal(delivered,1);
  const relink=await(await worker.fetch(account('anna','telegram_begin'),env)).json();assert.equal((await worker.fetch(incoming(`/start ${new URL(relink.url).searchParams.get('start')}`,secret),env)).status,200);
  await deliverReminders(ctx,env,async()=>assert.fail('No push subscription'),now,async()=>{delivered++;return 200;});assert.equal(delivered,1,'relinking the same chat must not duplicate today’s reminder');
  assert.equal((await worker.fetch(incoming('/stop',secret),env)).status,200);assert.equal(values.has('tg-chat:12345'),false);assert.equal((await(await worker.fetch(account('anna','telegram_status'),env)).json()).connected,false);assert.deepEqual(JSON.parse(values.get('anna')),legacy);
  assert.equal(calls.some(call=>call.url.endsWith('/setWebhook')),true);
 }finally{globalThis.fetch=originalFetch;}
});
test('bot API works when the Worker runtime has no AbortSignal.timeout',async()=>{
 const originalFetch=globalThis.fetch,originalTimeout=AbortSignal.timeout;
 Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined});
 globalThis.fetch=async(url)=>Response.json({ok:true,result:String(url).endsWith('/getMe')?{username:'KomunalkaBot'}:{url:''}});
 try{
  const result=await prepareBot({TG_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh'},'https://test.workers.dev/');
  assert.equal(result,'KomunalkaBot');
 }finally{globalThis.fetch=originalFetch;Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:originalTimeout});}
});
test('Telegram API redirects are not followed with the bot token',async()=>{
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(_url,options)=>{assert.equal(options.redirect,'manual');return new Response(null,{status:302,headers:{Location:'https://example.com/'}});};
 try{await assert.rejects(()=>prepareBot({TG_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefg2'},'https://test.workers.dev/'),/TELEGRAM_REDIRECT_BLOCKED/);}
 finally{globalThis.fetch=originalFetch;}
});
test('an existing webhook is preserved until its owner approves moving the bot',async()=>{
 const originalFetch=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{assert.equal(options.redirect,'manual');const method=String(url).split('/').at(-1);calls.push(method);return Response.json({ok:true,result:method==='getMe'?{username:'KomunProgaBot'}:{url:'https://other.example/telegram'}});};
 try{await assert.rejects(()=>prepareBot({TG_BOT_TOKEN:'123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefg3'},'https://test.workers.dev/'),/TELEGRAM_WEBHOOK_CONFLICT/);assert.deepEqual(calls,['getMe','getWebhookInfo']);}
 finally{globalThis.fetch=originalFetch;}
});
test('only the signed-in owner may repoint an existing Telegram bot',async()=>{
 const originalFetch=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{const method=String(url).split('/').at(-1);calls.push(method);return Response.json({ok:true,result:method==='getMe'?{username:'KomunProgaBot'}:method==='getWebhookInfo'?{url:'https://old.example/telegram'}:true});};
 const {env}=environment({xott69:legacyAccount(hash),anna:legacyAccount(hash)});env.TG_BOT_TOKEN='123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefg4';env.ADMIN_OWNER_LOGIN='xott69';
 try{
  const other=await worker.fetch(account('anna','telegram_begin'),env);assert.equal(other.status,503);assert.equal((await other.json()).error,'TELEGRAM_WEBHOOK_CONFLICT');assert.equal(calls.includes('setWebhook'),false);
  const owner=await worker.fetch(account('xott69','telegram_begin'),env);assert.equal(owner.status,200);assert.match((await owner.json()).url,/^https:\/\/t\.me\/KomunProgaBot\?start=/);assert.equal(calls.filter(method=>method==='setWebhook').length,1);
 }finally{globalThis.fetch=originalFetch;}
});

test('private bot requires explicit access and checks binding, selected address and single-use readings',async()=>{
 const old=globalThis.fetch,chat=[];
 globalThis.fetch=async(url,opts)=>{
   const method=String(url).split('/').at(-1);
   if(method==='sendMessage')chat.push(JSON.parse(opts.body));
   return Response.json({ok:true,result:method==='getMe'?{username:'TestBot'}:method==='getWebhookInfo'?{url:''}:true});
 };
 const data=legacyAccount(hash);
 data.addresses.push({...structuredClone(data.addresses[0]),id:'b',name:'Дім Б',records:[
   {month:'2025-01',total:100,paidAmount:30,paymentStatus:'partial'},
   {month:'2025-02',total:500,paid:true},{month:'2025-03',total:400},{month:'2025-03',total:400}
 ]},{id:'x',name:'Archived',archivedAt:123});
 const {env,stores,values}=environment({anna:data});
 env.TG_BOT_TOKEN='mock';
 const secret=await webhookSecret(env);
 const send=async text=>{assert.equal((await worker.fetch(incoming(text,secret),env)).status,200);return chat.at(-1);};
 const link=async botAccess=>{
   const result=await(await worker.fetch(account('anna','telegram_begin',{botAccess}),env)).json();
   await send('/start '+new URL(result.url).searchParams.get('start'));
 };
 try{
   await link(false);assert.match((await send('/bills')).text,/лише нагадування/);
   await link(true);
   const homes=(await send('/menu')).text;
   assert.match(homes,/Дім Б/);assert.doesNotMatch(homes,/Archived/);
   await send('/home_2');
   assert.match((await send('/report 2025-01')).text,/Залишок · 70,00/);
   assert.match((await send('/debt')).text,/70,00.*₴[\s\S]*дублікати/);
   const store=stores.get('anna'),before=structuredClone(store.get('account'));
   const request=await send('/reading w 123,5 2025-02');
   const confirmation=request.reply_markup.keyboard[0][0];
   assert.match(confirmation,/^\/confirm_/);
   await send(confirmation);await send(confirmation);
   assert.equal(store.get('family').events.length,1);
   assert.equal(store.get('family').events[0].reading,123.5);
   assert.equal(store.get('family').events[0].addressId,'b');
   assert.deepEqual(store.get('account'),before);
   const pending=(await send('/reading w 125')).reply_markup.keyboard[0][0];
   await send('/home_1');await send(pending);assert.equal(store.get('family').events.length,1);
   await send('/home_2');await send('/pay 31');await send('/auto on');
   const out=[],storage={get:async k=>structuredClone(store.get(k)),put:async(k,v)=>store.set(k,structuredClone(v)),setAlarm:async()=>{}};
   const tick=stamp=>deliverReminders({storage},env,null,new Date(stamp+'T12:00Z'),async(e,id,text)=>{out.push(text);return 200;});
   await tick('2025-02-01');await tick('2025-02-01');await tick('2025-02-28');await tick('2025-02-28');
   assert.equal(out.length,2);assert.match(out[0],/2025-01/);assert.match(out[1],/70,00/);
   await send('/stop');values.set('tg-chat:12345','anna');
   assert.doesNotMatch((await send('/bills')).text,/Дім Б|70,00/);
 }finally{globalThis.fetch=old;}
});
