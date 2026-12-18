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
