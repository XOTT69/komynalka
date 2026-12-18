import test from 'node:test';
import assert from 'node:assert/strict';
import '../rent.js';
const R=globalThis.KomunalkaRent;
const row={tenant:'Олена',rent:1500000,utilities:123456,received:1600000};
test('rent is isolated by home and month, preserves unrelated settings and overpayments',()=>{
 const settings={k_budget:'1234'};
 const next=R.write(settings,1,'2026-01',row);
 const edited=R.write(next,1,'2026-02',{...row,received:1700000});
 assert.deepEqual(R.read(edited,'1')['2026-01'],row);
 assert.deepEqual(R.read(edited,'2'),{});
 assert.equal(R.balance(row),23456);
 assert.equal(R.balance(R.read(edited,1)['2026-02']),-76544);
 assert.equal(edited.k_budget,'1234');assert.deepEqual(settings,{k_budget:'1234'});
 assert.match(R.invoice('Дім','2026-01',row),/До сплати · 234,56/);
});
test('rent rejects invalid amounts and ambiguous utility bills',()=>{
 assert.equal(R.cents('0,01'),1);
 for(const s of ['','-10','1.009','1000000000','3e4'])assert.equal(R.cents(s),null);
 assert.throws(()=>R.write({},1,'2026-13',row));
 const bill={month:'2026-01',total:1234.56,paid:true};
 assert.equal(R.utilities([bill],bill.month),123456);
 assert.equal(R.utilities([bill,bill],bill.month),null);
 assert.equal(R.utilities([],bill.month),null);
});
