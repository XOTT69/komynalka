import test from 'node:test';
import assert from 'node:assert/strict';
import '../data-model.js';
import '../monthly-tasks.js';
const B=globalThis.KomunalkaBudget;
test('legacy budget stays intact when addresses set or clear their own defaults',()=>{
 const settings={k_budget:'1000',other:1};
 const next=B.write(settings,'a',0,'2026',100,{'2026-12':1500});
 assert.equal(B.read(next,'a').base,0);
 assert.equal(B.read(next,'b').base,1000);
 assert.equal(B.limit(B.read(B.write(next,'a',900),'a'),'2026-12'),1500);
 assert.deepEqual(settings,{k_budget:'1000',other:1});
});
test('annual progress offsets overspend and skips missing, future and duplicate bills',()=>{
 const plan=B.read(B.write({},1,100,'2026',200,{'2026-02':150}),'1');
 const rows=[['01',60.12],['02',170.14],['03',0],['04',20],['04',30],['09',1]].map(([m,total])=>({month:'2026-'+m,total}));
 const result=B.summary(plan,'2026',rows,'2026-08');
 assert.equal(result.planned,125000);assert.equal(result.count,3);assert.equal(result.saved,11974);
 assert.equal(result.spent,23026);assert.equal(result.goal,20000);assert.equal(result.months[3].duplicate,true);
});
test('December forecast uses the January override and needs three data points',()=>{
 const plan=B.read(B.write({},1,150,'2027',0,{'2027-01':80}),1);
 const records=[10,11,12].map(n=>({month:'2026-'+n,total:100}));
 assert.equal(B.outlook(plan,records.slice(1),'2026-12'),null);
 assert.deepEqual(B.outlook(plan,records,'2026-12'),{month:'2027-01',expected:10000,budget:8000,excess:2000});
});
