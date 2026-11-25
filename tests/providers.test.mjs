import {test} from 'node:test';import assert from 'node:assert/strict';import '../providers.js';import '../data-store.js';
const P=globalThis.KomunalkaProviders,D=globalThis.KomunalkaData;
test('provider links allow web URLs, preserve leading-zero accounts and reject executable or credential URLs',()=>{
 assert.equal(P.website('cabinet.example.org/path'),'https://cabinet.example.org/path');
 for(const value of ['javascript:alert(1)','data:text/html,test','file:///private/test','https://user:password@example.org','https://good.example/\nwrong','https:\\evil.example'])assert.throws(()=>P.website(value));
 const settings={k_budget:'1000',providerCards:{'address:home':{'service:water':{legacy:{keep:true},name:'Old'}}}},before=structuredClone(settings);
 const next=P.update(settings,'home','water',{name:'Water',account:'00123',website:'https://example.org',contact:'Телефон'});
 assert.equal(P.get(next,'home','water').account,'00123');assert.deepEqual(P.get(next,'home','water').legacy,{keep:true});assert.deepEqual(P.get(next,'other','water'),{});assert.deepEqual(settings,before);assert.equal(next.k_budget,'1000');
 assert.throws(()=>P.update({providerCards:'corrupt'},'home','water',{}));
});
test('provider changes on independent addresses and concurrent history edits merge without data loss',()=>{
 const base={addresses:[{id:'home',records:[{id:1,total:10,note:'old'}]}],accountSettings:{}};
 const local=structuredClone(base);local.accountSettings=P.update(local.accountSettings,'home','water',{account:'123'});
 const remote=structuredClone(base);remote.accountSettings=P.update(remote.accountSettings,'other','gas',{account:'456'});remote.addresses[0].records[0].note='updated';
 const merged=D.merge(base,local,remote);assert.deepEqual(merged.conflicts,[]);assert.equal(merged.value.addresses[0].records[0].note,'updated');assert.equal(P.get(merged.value.accountSettings,'home','water').account,'123');assert.equal(P.get(merged.value.accountSettings,'other','gas').account,'456');
});
test('delivery confirmation is additive, month-specific and preserves provider settings',()=>{
 const settings=P.update({futureField:{keep:true}},'home','water',{name:'Водоканал',account:'00123',email:'water@example.org'}),before=structuredClone(settings),sentAt='2026-09-29T12:30:00.000Z';
 const next=P.markDelivered(settings,'home','water','2026-09',sentAt);
 assert.deepEqual(P.delivery(next,'home','water','2026-09'),{sentAt});
 assert.equal(P.delivery(next,'home','water','2026-08'),null);
 assert.equal(P.get(next,'home','water').account,'00123');assert.deepEqual(next.futureField,{keep:true});assert.deepEqual(settings,before);
 assert.throws(()=>P.markDelivered(settings,'home','water','bad-month',sentAt));
 assert.throws(()=>P.markDelivered({providerDeliveries:'corrupt'},'home','water','2026-09',sentAt));
});
test('copying readings uses only the selected saved month and retains explicit zeros',()=>{
 const a={prefs:{showWater:true,showElectro:true,electroTwoZone:true},records:[{month:'2026-09',wCur:0,dCur:14,nCur:8,_filled:{water:true,electro:false}}]};const before=structuredClone(a);
 assert.equal(P.readings(a,'water','2026-09'),'Вода: 0 м³');assert.equal(P.readings(a,'water','2026-08'),null);assert.equal(P.readings(a,'electro','2026-09'),null);assert.equal(P.readings(a,'custom:s1','2026-09'),null);assert.deepEqual(a,before);
 a.records[0]._filled.electro=true;assert.equal(P.readings(a,'electro','2026-09'),'День: 14 кВт·год\nНіч: 8 кВт·год');
});
test('the sample water email uses saved readings, account and address without changing history',()=>{
 const address={id:'home',name:'Чабани Покровська 306 кв 7',prefs:{showWater:true},records:[{month:'2026-09',wPrev:267,wCur:280,_filled:{water:true},note:'Особисте'}]};
 const before=structuredClone(address),settings=P.update({},'home','water',{name:'Водоканал',account:'6037',website:'',contact:'',email:'water@example.org',emailSubject:'О/р {account}. {address}',emailBody:'Показники ліч. Поточні {current}. Попередні {previous}. Різниця {difference}'});
 const card=P.get(settings,'home','water'),service=P.services(address).find(item=>item.id==='water'),draft=P.emailDraft(address,service,card,'2026-09');
 assert.deepEqual(draft,{to:'water@example.org',subject:'О/р 6037. Чабани Покровська 306 кв 7',body:'Показники ліч. Поточні 280. Попередні 267. Різниця 13',needsReview:false});
 const link=new URL(P.mailto(draft));assert.equal(link.protocol,'mailto:');assert.equal(link.searchParams.get('subject'),draft.subject);assert.equal(link.searchParams.get('body'),draft.body);
 const gmail=new URL(P.gmail(draft));assert.equal(gmail.origin,'https://mail.google.com');assert.equal(gmail.searchParams.get('to'),draft.to);assert.equal(gmail.searchParams.get('su'),draft.subject);assert.equal(gmail.searchParams.get('body'),draft.body);
 assert.equal(P.emailDraft(address,service,card,'2026-08'),null);assert.deepEqual(address,before);
});
test('email drafts retain explicit zero, separate electricity zones and flag missing previous readings',()=>{
 const address={id:'home',name:'Дім',prefs:{showWater:true,showElectro:true,electroTwoZone:true},records:[{month:'2026-09',wPrev:0,wCur:0,dPrev:100,dCur:108,nPrev:10,nCur:12,_filled:{water:true,electro:true},_enteredPrevious:{wPrev:true,dPrev:true,nPrev:true}},{month:'2026-10',wPrev:0,wCur:280,_filled:{water:true},_enteredPrevious:{wPrev:false}}]};
 const service=P.services(address);const card={email:'me@example.org',account:'0007'};
 const water=P.emailDraft(address,service.find(item=>item.id==='water'),card,'2026-09');assert.match(water.body,/Поточні 0\. Попередні 0\. Різниця 0/);
 const electro=P.emailDraft(address,service.find(item=>item.id==='electro'),card,'2026-09');assert.match(electro.body,/День: поточні 108, попередні 100, різниця 8/);assert.match(electro.body,/Ніч: поточні 12, попередні 10, різниця 2/);
 const missing=P.emailDraft({...address,records:[address.records[1]]},service.find(item=>item.id==='water'),card,'2026-10');assert.equal(missing.needsReview,true);assert.equal(missing.body.includes('Попередні 0'),false);
 const legacyZero=P.emailDraft({name:'Дім',prefs:{showWater:true},records:[{month:'2026-11',wPrev:0,wCur:5,_filled:{water:true}}]},service.find(item=>item.id==='water'),card,'2026-11');assert.equal(legacyZero.needsReview,true);assert.equal(legacyZero.body.includes('Попередні 0'),false);
 assert.throws(()=>P.email('wrong@'),/INVALID_EMAIL/);assert.throws(()=>P.email('a@example.org\r\nBcc:other@example.org'),/INVALID_EMAIL/);
});

test('legacy water mail uses the latest unambiguous earlier reading without writing it back',()=>{
 const old={id:'old',month:'2026-08',wCur:240.1};
 const onlyElectricity={id:'other-service',month:'2026-09',wCur:0,_filled:{water:false,electro:true}};
 const current={id:'current',month:'2026-10',wPrev:0,wCur:251.5,_filled:{water:true},waterCost:350,note:'Keep'};
 const future={id:'future',month:'2026-11',wCur:300};
 const address={id:'home',records:[future,current,onlyElectricity,old]};
 const before=structuredClone(address);
 const draft=P.emailDraft(address,{id:'water',label:'Вода'},{email:'example@example.org'},current.month,current.id);
 assert.match(draft.body,/251\.5.*240\.1.*11\.4/);
 assert.equal(P.meterValues(address,'water',current.month)[0].previousFromHistory,true);
 assert.deepEqual(address,before);
 const duplicate={...address,records:[...address.records,{...old,id:'other',wCur:241}]};
 assert.equal(P.meterValues(duplicate,'water',current.month)[0].previous,'');
 const explicit={...current,_enteredPrevious:{wPrev:true}};
 assert.equal(P.meterValues({...address,records:[explicit,old]},'water',current.month)[0].previous,'0');
 const replacement={...current,_meterEvents:{wPrev:{date:'2026-10-12',oldPrevious:240,oldFinal:245,newInitial:200}}};
 assert.equal(P.meterValues({...address,records:[replacement,old]},'water',current.month)[0].previous,'');
 const reset={...current,wCur:11};
 assert.equal(P.meterValues({...address,records:[reset,old]},'water',current.month)[0].previous,'');
});

test('the saved month supplies water values even when the legacy template contains fixed readings',()=>{
 const month='2026-11',service={id:'water',label:'Вода'};
 const card={email:'provider@example.org',account:'00042',emailSubject:'О/р {account}',emailBody:'Було 120, стало 125'};
 const address={name:'Дім',records:[{id:'a',month,wPrev:120,wCur:128,_filled:{water:true}}]};
 assert.match(P.emailDraft(address,service,card,month).body,/128.*120.*8/);
 assert.equal(card.emailBody,'Було 120, стало 125');
 assert.equal(P.emailDraft(address,service,card,month).subject,'О/р 00042');
 const duplicate={...address,records:[...address.records,{...address.records[0],id:'b',wCur:131}]};
 assert.equal(P.emailDraft(duplicate,service,card,month),null);
 assert.match(P.emailDraft(duplicate,service,card,month,'b').body,/131.*120.*11/);
 const otherAddress={name:'Інша адреса',records:[{id:'c',month,wPrev:8,wCur:9,_filled:{water:true}}]};
 assert.match(P.emailDraft(otherAddress,service,card,month).body,/Поточні 9. Попередні 8. Різниця 1/);
});

test('changes to readings reopen a confirmed delivery; undo keeps another month and service',()=>{
 const month='2026-11',before=[{previous:'120',current:'128',difference:'8'}];
 const after=[{previous:'120',current:'129',difference:'9'}];
 let settings=P.markDelivered({},'home','water',month,undefined,before);
 settings=P.markDelivered(settings,'home','water','2026-10',undefined,before);
 settings=P.markDelivered(settings,'home','hotWater',month,undefined,before);
 assert.equal(P.deliveryState(settings,'home','water',month,before),'sent');
 assert.equal(P.deliveryState(settings,'home','water',month,after),'changed');
 const undone=P.clearDelivered(settings,'home','water',month);
 assert.equal(P.delivery(undone,'home','water',month),null);
 assert.ok(P.delivery(undone,'home','water','2026-10'));
 assert.ok(P.delivery(undone,'home','hotWater',month));
 assert.ok(P.delivery(settings,'home','water',month));
});
