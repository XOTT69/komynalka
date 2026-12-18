import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../data-model.js';
import '../meter-readings.js';
import '../consumption-insights.js';
const {serviceReview,forecastReview}=globalThis.KomunalkaInsights;
const water=(month,n)=>({month,wPrev:10,wCur:10+n,waterCost:30*n,tariffSnapshot:{water:30}});
test('service comparison uses recent median, skips duplicate and future months, keeps last year separate',()=>{
 const current=water('2026-06',20);
 const rows=[current,water('2026-01',10),water('2026-02',11),water('2026-03',75),
 water('2026-04',3),water('2026-04',5),water('2026-07',400),water('2025-06',14)];
 const saved=JSON.stringify(rows);
 const [r]=serviceReview(rows,current);
 assert.equal(r.typical,11);assert.equal(r.year,14);assert.equal(r.tone,'high');
 assert.equal(r.saving,6000);assert.equal(serviceReview(rows,current,20)[0].saving,12000);
 assert.deepEqual(serviceReview([...rows,current],current),[]);
 assert.equal(JSON.stringify(rows),saved);
});
test('no fabricated savings from partial readings, absent or inconsistent prices',()=>{
 const r=water('2026-04',5);
 for(const row of [{...r,tariffSnapshot:{}},{...r,waterCost:20}]){
   assert.equal(serviceReview([row],row)[0].saving,null);
 }
 r._enteredPrevious={wPrev:false};assert.deepEqual(serviceReview([r],r),[]);
});
test('two zones crossing winter limit recalculate marginal price',()=>{
 const row={month:'2026-12',dPrev:10,dCur:70,nPrev:20,nCur:70,
 tariffSnapshot:{electroBase:4,electroWinter:2,winterLimit:100,nightCoef:0.5},
 isWinter:true,calculationMode:{winter:true,twoZone:true},electroCost:185.45};
 const [r]=serviceReview([row],row,10);
 assert.equal(r.value,110);assert.equal(r.saving,3245);
 row._enteredCurrent={nCur:false};assert.deepEqual(serviceReview([row],row),[]);
});
test('replacement counts old and new meters, explicit zero remains usable',()=>{
 const r={...water('2026-02',5),wPrev:0,wCur:2,_enteredPrevious:{wPrev:true},
 _meterEvents:{wPrev:{date:'2026-02-12',oldPrevious:8,oldFinal:11,newInitial:0}}};
 assert.equal(serviceReview([r],r)[0].value,5);
});
test('backtest predicts each month using only older records',()=>{
 const rows=[10,20,30,40,60,900].map((total,i)=>({month:'2026-0'+(i+1),total}));
 assert.equal(forecastReview(rows,'2026-05'),null);
 assert.deepEqual(forecastReview(rows,'2026-06'),{count:2,error:500});
});

import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
test('calculator follows selected month, resets on address change and leaves records untouched',()=>{
 const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const dom=new JSDOM(source('index.html'),{runScripts:'outside-only'});
 const w=dom.window,$=id=>w.document.getElementById(id);
 try{
   const records=[10,10,20].map((n,i)=>({...water('2025-0'+(i+1),n),total:n*30,id:String(i+1)}));
   const original=JSON.stringify(records);
   Object.assign(w,{$,records,sessionLogin:'demo',currentAddressId:1,isGuest:false,
     providerPeriodLabel:String,fmt:new Intl.NumberFormat('uk-UA'),escapeHtml:String,getPaidAmount:()=>0,
     SmartForecast:class{predict(){return null} compareYearOverYear(){return null} detectAnomalies(){return []} getMovingAverage(){return 0}}});
   for(const name of ['data-model','meter-readings','consumption-insights','analytics-workspace'])w.eval(source(name+'.js'));
   w.KomunalkaAnalytics.render();
   const sum=()=>$('usageResults').querySelector('.bill-total strong').textContent;
   assert.match(sum(),/^60 /);assert.match($('usageResults').textContent,/крани/);
   assert.match($('usageOutlook').textContent,/Прогноз/);
   assert.match($('usageResults').querySelector('.usage-after').textContent,/540/);
   $('usageChoices').querySelector('input').click();
   assert.match($('usageResults').textContent,/Оберіть хоча б одну/);
   assert.equal($('usageResults').querySelector('.usage-after'),null);
   $('usageChoices').querySelector('input').click();
   $('usageRates').querySelector('[data-rate="20"]').click();assert.match(sum(),/^120 /);
   $('billSelectedPeriod').value='1';$('billSelectedPeriod').dispatchEvent(new w.Event('change'));
   assert.match(sum(),/^60 /);assert.doesNotMatch($('usageResults').textContent,/крани/);
   w.records=[...records,{...water('2024-01',8),total:240,id:'past'}];
   w.KomunalkaAnalytics.render();
   assert.match($('usageOutlook').textContent,/Зміна за рік.*60.*Торік 240/);
   w.currentAddressId=2;w.records=[];w.KomunalkaAnalytics.render();
   assert.equal($('usageReview').hidden,true);assert.equal($('usageResults').textContent,'');
   assert.equal(JSON.stringify(records),original);
 }finally{w.close();}
});
