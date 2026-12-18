import test from 'node:test';
import assert from 'node:assert/strict';
import '../meter-readings.js';
import '../consumption-insights.js';
import {previousUsage,describe} from '../entry-comparison.js';

const month='2026-01';
const water={month:'2025-12',wPrev:7,wCur:11};
const prior=rows=>previousUsage(rows,month,'water');
test('previous calendar month only, without fabricated zero or ambiguous records',()=>{
  assert.equal(prior([water]).value,4);
  assert.equal(prior([{...water,month:'2025-11'}]).value,undefined);
  assert.ok(prior([water,water]).duplicate);
  assert.equal(prior([{...water,wPrev:0}]).value,null);
  assert.equal(prior([{...water,_filled:{water:false}}]).value,null);
  assert.equal(prior([{...water,wPrev:0,_enteredPrevious:{wPrev:true}}]).value,11);
  assert.equal(describe(prior([]),3,'м³').change,undefined);
});
test('month delta handles real zero, empty entries, rounding and changed meters',()=>{
  assert.equal(describe({value:0},3,'м³').change,'+3 м³');
  assert.equal(describe({value:2},0,'м³').change,'-2 м³ (-100%)');
  assert.equal(describe({value:0.3},0.1+0.2,'м³').change,'Без змін');
  assert.equal(describe({value:2},null,'м³').change,undefined);
  const replacement={...water,wPrev:0,wCur:2,_enteredPrevious:{wPrev:true},_meterEvents:{wPrev:{date:'2025-12-10',oldPrevious:8,oldFinal:11,newInitial:0}}};
  assert.equal(prior([replacement]).value,5);
});
test('two-zone baseline needs both readings, one-zone ignores inactive fields',()=>{
  const bill={month:'2025-12',calculationMode:{twoZone:true},dPrev:50,dCur:60,nPrev:2,nCur:6};
  const usage=b=>previousUsage([b],month,'electro').value;
  assert.equal(usage(bill),14);
  assert.equal(usage({...bill,nCur:null}),null);
  assert.equal(usage({...bill,calculationMode:{twoZone:false}}),10);
});
