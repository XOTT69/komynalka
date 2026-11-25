import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import vm from 'node:vm';
const source=await readFile(new URL('../sw.js',import.meta.url),'utf8');
function runtime(failInstall=false){const handlers={},deleted=[],requests=[];let waited,responded,claimed=false;const cache={addAll:async entries=>{requests.push(...entries.map(r=>r.url));if(failInstall)throw new Error('missing asset');},match:async path=>path==='./index.html'?'release HTML':undefined};const ctx={URL,Request:class{constructor(url){this.url=url;}},caches:{open:async()=>cache,keys:async()=>['komunalka-old','unrelated-cache','komunalka-dev'],delete:async key=>{deleted.push(key);}},fetch:async()=>{throw new Error('offline');},self:{location:{origin:'https://komynalka.vercel.app'},addEventListener:(name,fn)=>{handlers[name]=fn;},clients:{claim:async()=>{claimed=true;}},skipWaiting(){}}};vm.runInNewContext(source,ctx);return{handlers,deleted,requests,event:{waitUntil:p=>{waited=p;},respondWith:p=>{responded=p;}},wait:()=>waited,response:()=>responded,claimed:()=>claimed};}
test('an incomplete offline bundle cannot replace the installed release',async()=>{const failed=runtime(true);failed.handlers.install(failed.event);await assert.rejects(failed.wait());const good=runtime();good.handlers.install(good.event);await good.wait();assert.ok(good.requests.includes('./data-store.js'));});
test('activation only removes app caches; offline navigation retains its matching HTML',async()=>{const r=runtime();r.handlers.activate(r.event);await r.wait();assert.deepEqual(r.deleted,['komunalka-old']);assert.equal(r.claimed(),true);r.handlers.fetch({...r.event,request:{method:'GET',url:'https://komynalka.vercel.app/?share=abc',mode:'navigate'}});assert.equal(await r.response(),'release HTML');const external=runtime();external.handlers.fetch({...external.event,request:{method:'GET',url:'https://api.example/account',mode:'cors'}});assert.equal(external.response(),undefined);});
test('reminder notification exposes useful actions and routes them into the installed app',async()=>{
 const handlers={},notifications=[],navigations=[];let waited;
 const client={url:'https://komynalka.vercel.app/',navigate:async url=>navigations.push(url),focus:async()=>true};
 const ctx={URL,Request:class{},caches:{},fetch:async()=>{},self:{location:{origin:'https://komynalka.vercel.app'},addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,options)=>notifications.push({title,options})},clients:{matchAll:async()=>[client],openWindow:async url=>navigations.push(url)},skipWaiting(){}}};
 vm.runInNewContext(source,ctx);
 handlers.push({data:{json:()=>({title:'Комуналка',body:'Час передати воду'})},waitUntil:p=>waited=p});await waited;
 assert.deepEqual(Array.from(notifications[0].options.actions,a=>a.action),['readings','reminders']);assert.equal(notifications[0].options.data.url,'./index.html#reminders');
 handlers.notificationclick({action:'readings',notification:{close(){}},waitUntil:p=>waited=p});await waited;assert.deepEqual(navigations,['./index.html#calc']);
});

test('OAuth helpers bypass offline HTML and query-insensitive caching',()=>{
 for(const path of ['/__/auth/iframe?eventId=123','/__/auth/handler?state=secret-state','/__/auth/handler.js','/__/firebase/init.json']){
  const r=runtime();r.handlers.fetch({...r.event,request:{method:'GET',url:'https://komynalka.vercel.app'+path,mode:'navigate'}});assert.equal(r.response(),undefined,path);
 }
});

test('address-aware push routes stay on the app origin and ignore supplied URLs',async()=>{
 const handlers={},notifications=[],opened=[];let waited;
 const ctx={URL,Request:class{},caches:{},self:{location:{origin:'https://mykomunalka.pp.ua'},addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,options)=>notifications.push(options)},clients:{matchAll:async()=>[],openWindow:async target=>opened.push(target)}}};
 vm.runInNewContext(source,ctx);
 const addressId='home & / # ?';handlers.push({data:{json:()=>({addressId,url:'https://attacker.example/'})},waitUntil:p=>waited=p});await waited;
 handlers.notificationclick({action:'readings',notification:{close(){},data:notifications[0].data},waitUntil:p=>waited=p});await waited;
 const target=new URL(opened[0],'https://mykomunalka.pp.ua/');assert.equal(target.origin,'https://mykomunalka.pp.ua');assert.equal(target.pathname,'/index.html');assert.equal(target.searchParams.get('address'),addressId);assert.equal(target.hash,'#calc');
});

test('tapping a current push carries the exact service and saved cycle, including while the admin tab is open',async()=>{
 const notifications=[],opened=[];
 const administrator={url:'https://komynalka.vercel.app/admin.html',navigate:async()=>assert.fail('Admin cannot be reused')};
 let waited;
 const handlers={};
 const ctx={URL,self:{location:{origin:'https://komynalka.vercel.app'},addEventListener:(name,fn)=>handlers[name]=fn,
   registration:{showNotification:async(_title,options)=>notifications.push(options)},
   clients:{matchAll:async()=>[administrator],openWindow:async target=>opened.push(target)}}};
 vm.runInNewContext(source,ctx);
 handlers.push({data:{json:()=>({addressId:'home',reminder:{id:'electro',cycle:'2026-12'}})},waitUntil:p=>waited=p});
 await waited;
 for(const action of ['', 'reminders']){
   handlers.notificationclick({action,notification:{close(){},data:notifications[0].data},waitUntil:p=>waited=p});
   await waited;
 }
 assert.deepEqual(opened,['./index.html?address=home&reminder=electro&month=2026-12#calc','./index.html?address=home#reminders']);
});
