import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import '../consumption-insights.js';
import {choices,open} from '../history-compare.js';

const bill=(month,total)=>({month,total,waterCost:total,paidAmount:0});
test('comparison defaults to nearest earlier month and excludes ambiguous or incomplete bills',()=>{
 const target=bill('2026-01',100),prior=bill('2025-10',80),later=bill('2026-02',0),duplicate=bill('2025-12',1);
 const rows=[later,duplicate,prior,bill('2025-11',null),duplicate,target];
 assert.deepEqual(choices(rows,target),[prior,later]);
 assert.deepEqual(choices(rows,duplicate),[]);
 assert.deepEqual(choices(rows,prior),[target,later]);
});
test('history comparison is read-only, reflects selected period, supports zero and returns focus',()=>{
 const {window}=new JSDOM('<article><div class="details-panel"><div class="record-compare"><button data-compare></button></div></div></article>');
 try{
  const doc=window.document,card=doc.querySelector('article'),current=bill('2026-01',120);
  const rows=[current,bill('2025-12',100),bill('2025-11',0)];
  const before=JSON.stringify(rows);
  open(card,current,rows);
  const picker=card.querySelector('select');
  assert.equal(picker.value,'2025-12');
  assert.match(card.textContent,/\+20%/);
  assert.match(card.textContent,/Вода/);
  picker.value='2025-11';picker.dispatchEvent(new window.Event('change'));
  assert.doesNotMatch(card.textContent,/%|NaN|Infinity/);
  card.querySelector('button').click();
  assert.equal(doc.activeElement,card.querySelector('[data-compare]'));
  assert.equal(JSON.stringify(rows),before);
 }finally{window.close();}
});

test('payment archive searches beyond the first page, preserves cents and omits unpaid bills',async()=>{
 const {paymentIndex,paymentMatches}=await import('../history-compare.js');
 const rows=Array.from({length:50},()=>bill('2025-10',18));
 rows.push({...bill('2025-11',2000),paidAmount:1234.56,paymentReference:'UA 123-A',paymentDate:'2025-12-02'},
   {...bill('2025-12',20),paidAmount:20});
 const index=paymentIndex(rows,r=>r.paidAmount);
 assert.equal(index.length,2);
 for(const q of ['ua123-a','02.12.2025','1 234,56','1234.56','листопад']){
   const matches=paymentMatches(index,'part',q);
   assert.equal(matches.length,1);
   assert.equal(matches[0].total-matches[0].amount,76544);
 }
 assert.equal(paymentMatches(index,'full','')[0].amount,2000);
 assert.equal(paymentMatches(index,'ref','').length,1);
});

test('report filters by billed month, sums all pages and quotes CSV references',async()=>{
 const {paymentIndex,paymentReport,paymentCSV}=await import('../history-compare.js');
 const rows=Array.from({length:27},()=>({...bill('2026-01',1.23),paidAmount:1.01,paymentReference:'=A1;"x"',paymentDate:'2026-02-02'}));
 rows.push({...bill('2026-02',20),paidAmount:20});
 const index=paymentIndex(rows,r=>r.paidAmount);
 const report=paymentReport(index,'part','A1','2026-01','2026-01');
 assert.deepEqual([report.rows.length,report.paid,report.total,report.due],[27,2727,3321,594]);
 const csv=paymentCSV(report);
 assert.ok(csv.includes(`"'=A1;""x"""`));
 assert.ok(csv.includes('"Разом";"";"33,21";"27,27";"5,94"'));
 assert.equal(paymentReport(index,'all','','2026-02','2026-01').invalid,true);
 assert.equal(paymentReport(index,'full','','','').paid,2000);
});
