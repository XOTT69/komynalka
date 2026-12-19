import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
test('calculator handles two zones, decimal commas, gas, water, zero and erroneous entries locally',()=>{
 const {window:w}=new JSDOM(source('guides/calculator.html'),{url:'https://example.org/guides/calculator.html',runScripts:'outside-only'});
 try{
  w.eval(source('guides/calculator.js'));
  const d=w.document,f=d.querySelector('form');
  const calc=(a,b,c,extra={})=>{
   for(const [key,value] of Object.entries({before:a,after:b,rate:c,...extra}))f.elements[key].value=value;
   f.dispatchEvent(new w.Event('input'));f.dispatchEvent(new w.Event('submit',{cancelable:true}));
   return d.querySelector('output').textContent;
  };
  assert.match(calc(100,120,'4,32',{zones:'2',previousNight:10,currentNight:20,rateNight:'2.16'}),/30 кВт·год · 108,00/);
  for(const id of ['water','gas']){
   w.location.hash=id;w.dispatchEvent(new w.Event('hashchange'));
   assert.match(calc('0','1,2','10.5'),/1,2 м³ · 12,60/);
   assert.match(calc(1,1,5),/0,00/);assert.match(calc(10,2,1),/менший/);
   assert.match(calc('',2,1),/Введіть/);
  }
  assert.equal(w.localStorage.length,0);
 }finally{w.close();}
});
test('sharing always uses the public landing URL',async()=>{
 const {window:w}=new JSDOM(source('landing.html'),{url:'https://example.org/landing.html?address=test#family=x',runScripts:'outside-only'});
 try{
   let url;w.navigator.share=async value=>{url=value.url;};
   w.eval(source('guides/calculator.js'));w.document.querySelector('#shareSite').click();
   assert.equal(url,'https://mykomunalka.pp.ua/landing.html');
 }finally{w.close();}
});
