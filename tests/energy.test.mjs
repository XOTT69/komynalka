import test from 'node:test';
import assert from 'node:assert/strict';
import '../data-model.js';
import '../energy.js';
const tariffs={electroBase:4,nightCoef:.5,winterLimit:30,electroWinter:2};
const device={watts:100,hours:20,night:6,backup:true};
const plan={devices:[device],days:30,wh:1000,charge:90,reserve:10,eff:80,idle:5,limit:200,target:10};
const run=(extra={},two=true)=>globalThis.KomunalkaEnergy.estimate({...plan,...extra},tariffs,two);
test('night hours are a subset, savings are hypothetical for single zone',()=>{
 const a=run();assert.equal(a.kwh,60);assert.equal(a.total,204);assert.equal(a.saving,36);
 assert.equal(run({},false).total,240);
 const w=run({winter:true,devices:[device,{...device,night:8,backup:false}]});
 assert.equal(w.total,346.5);assert.equal(w.rows[0].cost+w.rows[1].cost,w.total);assert.equal(w.load,100);
});
test('station accounts for reserve, losses, idle draw and output limits',()=>{
 assert.equal(run().runtime,800/130);assert.equal(run().balance,-500);
 assert.equal(run({charge:10}).runtime,0);assert.equal(run({limit:90}).runtime,null);
 assert.equal(run({devices:[]}).runtime,null);
 for(const extra of [{eff:0},{reserve:95},{days:32},{devices:[{...device,night:9}]},{devices:[{...device,hours:5}]}])assert.equal(run(extra),null);
});
test('station load budget accounts for idle draw, reserve, efficiency and output cap',()=>{
 const {station}=globalThis.KomunalkaEnergy;
 assert.equal(station(plan,60,10).budget,60);
 assert.equal(station(plan,60,10).balance,0);
 assert.equal(station(plan,60,10).runtime,10);
 assert.equal(station(plan,0,1).budget,200);
 assert.equal(station({...plan,charge:10},60,10).budget,0);
 assert.equal(station(plan,201,1).over,true);
 assert.equal(station(plan,60,0),null);
 assert.equal(station(plan,60,NaN),null);
});
