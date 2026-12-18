import test from 'node:test';
import assert from 'node:assert/strict';
import '../reminders.js';
import '../monthly-tasks.js';
import '../notifications.js';
const row={month:'2028-01',total:100,paid:40};
const run=(opts={})=>globalThis.KomunalkaInbox.collect({
 address:{id:1,records:[row]},settings:{},now:new Date('2028-02-28T22:10Z'),
 day:31,events:[],paid:r=>r.paid,balance:r=>r.total-r.paid,...opts});
test('Kyiv midnight and leap day, partial balance',()=>{
 const [bill,payment]=run();
 assert.match(bill.title,/сьогодні.*60/);assert.match(bill.detail,/29.02.2028/);
 assert.match(payment.title,/Часткова.*40/);
 assert.match(run({now:new Date('2028-03-01')})[0].title,/Прострочено/);
 assert.match(run({day:0})[0].title,/До сплати/);
});
test('family events are scoped, no duplicate payment',()=>{
 const events=[{addressId:2,type:'reading'},{addressId:'1',type:'paid',month:row.month,total:100,at:1}];
 const result=run({events,address:{id:1,records:[{...row,paid:100}]}});
 assert.deepEqual(result.map(i=>i.to),['family']);
});
test('snoozed and completed reminders stay quiet',()=>{
 const address={id:1,records:[],prefs:{remindersEnabled:true,showWater:false,showGas:false,showElectro:true}};
 assert.equal(run({address}).length,1);
 assert.equal(run({address,settings:{reminderSnoozes:{'address:1':'2028-03-01'}}}).length,0);
 address.prefs.reminderCompletions={electro:'2028-02'};
 assert.equal(run({address}).length,0);
});

import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
test('bell, read filter, address isolation and delayed family response',async()=>{
 const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const dom=new JSDOM(source('index.html'),{url:'https://example.org',runScripts:'outside-only'});
 const w=dom.window,el=id=>w.document.getElementById('inbox'+id);
 try{
   let resolve;
   const late=new Promise(done=>{resolve=done;});
   Object.assign(w,{isGuest:false,sessionLogin:'owner',currentAddressId:1,activeSettings:{},
     currentAddressSnapshot:()=>({id:w.currentAddressId,name:'Home',records:[row]}),
     getPaidAmount:r=>r.paid,getOutstandingAmount:r=>r.total-r.paid,
     secureFetch:async method=>method==='GET'?{json:async()=>({familyVersion:1})}:late});
   el('Dialog').showModal=function(){this.open=true;};
   el('Dialog').close=function(){this.open=false;};
   for(const file of ['reminders.js','monthly-tasks.js','notifications.js'])w.eval(source(file));
   w.KomunalkaInbox.refresh();el('Bell').click();
   assert.ok(el('Dialog').open);assert.ok(el('List').childElementCount);
   el('Day').value='20';el('Day').dispatchEvent(new w.Event('change'));
   el('Calendar').click();
   assert.equal(el('Schedule').hidden,false);
   assert.equal(el('Feed').hidden,true);
   const month=el('Month').textContent;
   el('Next').click();assert.notEqual(el('Month').textContent,month);
   el('Prev').click();assert.equal(el('Month').textContent,month);
   el('Messages').click();assert.equal(el('Feed').hidden,false);
   el('Read').click();el('Filter').click();
   assert.equal(el('List').childElementCount,0);
   await new Promise(done=>setTimeout(done,1));
   w.currentAddressId=2;w.KomunalkaInbox.refresh();assert.ok(!el('Dialog').open);
   el('Bell').click();assert.equal(el('Day').value,'0');assert.ok(!el('Read').disabled);
   resolve({ok:true,json:async()=>({success:true,events:[{type:'reading',meter:'wCur',name:'Private',addressId:1,at:1}]})});
   await new Promise(done=>setTimeout(done,5));
   assert.doesNotMatch(el('List').textContent,/Private/);
   w.isGuest=true;w.KomunalkaInbox.refresh();assert.ok(el('Bell').hidden);
 }finally{w.close();}
});

test('agenda keeps both electricity cycles and the Kyiv leap-day payment separate',()=>{
 const address={id:1,records:[row],prefs:{remindersEnabled:true,showGas:false,showWater:false,reminderCompletions:{electro:'2028-01'}}};
 const data={address,settings:{},now:new Date('2028-02-28T22:10Z'),day:31,paid:r=>r.paid,balance:r=>r.total-r.paid};
 const {agenda}=globalThis.KomunalkaInbox;
 const result=agenda(data);
 assert.equal(result.month,'2028-02');
 assert.deepEqual(result.entries.map(e=>e.status),['Передано','Час передати','Оплата сьогодні']);
 assert.match(result.entries[0].detail,/28.01.2028 – 03.02.2028/);
 assert.match(result.entries[2].detail,/29.02.2028.*Залишок 60/);
 assert.equal(agenda(data,1).entries.length,2);
 assert.match(agenda({...data,day:0}).entries.at(-1).detail,/Дату не задано/);
 const paid=agenda({...data,address:{...address,records:[{...row,paid:100}]}});
 assert.equal(paid.entries.at(-1).status,'Сплачено');
 assert.equal(agenda({...data,day:15}).entries[1].status,'Прострочено');
});
