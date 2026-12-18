import test from 'node:test';
import assert from 'node:assert/strict';
import '../meter-scan.js';
const {read,format}=globalThis.MeterScan;
function sample(light=false){
 const width=600,height=100,data=new Uint8ClampedArray(width*height*4).fill(light?22:220);
 const bars=[[14,4,32,10],[45,13,10,31],[45,56,10,31],[14,86,32,10],[5,56,10,31],[5,13,10,31],[14,45,32,10]];
 ['abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg'].forEach((letters,i)=>{
   for(const ch of letters){
     const [x,y,w,h]=bars[ch.charCodeAt(0)-97];
     for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++){
       const k=(v*width+i*60+u)*4;
       data.fill((light?210:30)+(u*v)%12,k,k+3);
     }
   }
 });
 return {width,height,data};
}
test('seven segment readout preserves zeros and both polarities',()=>{
 for(const light of [false,true]){
   assert.equal(read(sample(light),10,light),'0123456789');
   assert.equal(read(sample(light),10,!light),null);
 }
});
test('reject blank, low contrast, incomplete and undersized displays',()=>{
 const image=sample();image.data.fill(205,0,image.width*image.height*4);
 assert.equal(read(image,10),null);
 assert.equal(read({...sample(),height:15},10),null);
 assert.equal(read(sample(),0),null);
 const damaged=sample();
 for(let y=0;y<100;y++)damaged.data.fill(220,y*2400,y*2400+240);
 assert.equal(read(damaged,10),null);
});
test('decimal placement requires an explicit whole digit',()=>{
 assert.equal(format('00280',0),'00280');assert.equal(format('00280',2),'002,80');
 assert.equal(format('123',3),'');assert.equal(format('1?2',1),'');
});
