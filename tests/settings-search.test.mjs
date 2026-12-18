import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import {search} from '../settings-search.js';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
test('settings search handles keywords, keyboard and clearing without changing hidden access',()=>{
 const {window:w}=new JSDOM(source);
 try{
   const d=w.document,input=d.querySelector('#settingsSearch');
   const find=q=>{
     input.value=q;search(d);
     return [...d.querySelectorAll('.settings-link:not([data-no-match]):not([hidden])')].map(b=>b.id||b.dataset.settingsOpen);
   };
   assert.equal(find('').length,11);
   assert.deepEqual(find('  тариф НІЧНИЙ '),['home','energyOpen']);
   assert.deepEqual(find("сім'я"),['family']);
   assert.deepEqual(find('пароль'),['account']);
   let clicked=0;d.querySelector('[data-settings-open=account]').onclick=()=>clicked++;
   input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter'}));assert.equal(clicked,1);
   d.querySelector('#rentOpen').hidden=true;
   assert.deepEqual(find('оренда'),[]);
   assert.match(d.querySelector('#settingsMatches').textContent,/Збігів немає/);
   input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
   assert.equal(d.activeElement,input);assert.equal(input.value,'');
   assert.ok(d.querySelector('#rentOpen').hidden);
   assert.equal(d.querySelectorAll('[data-no-match]').length,0);
 }finally{w.close();}
});

test('device appearance survives reload, hides only selected tools and resets independently of theme',async()=>{
 const {appearance}=await import('../settings-search.js');
 const mount=()=>new JSDOM(source,{url:'https://example.org'}).window;
 const a=mount(),b=mount();
 try{
   a.localStorage.setItem('themeMode','dark');
   appearance(a.document);
   const click=(w,selector)=>w.document.querySelector(selector).click();
   click(a,'[data-option="sea"]');click(a,'[data-option="flat"]');
   click(a,'#toolChoices input');click(a,'#listTools');click(a,'#quietUI');
   for(const key of Object.keys(a.localStorage))b.localStorage.setItem(key,a.localStorage.getItem(key));
   appearance(b.document);
   const doc=b.document;
   assert.equal(doc.documentElement.dataset.accent,'sea');
   assert.equal(doc.documentElement.dataset.cards,'flat');
   assert.ok(doc.documentElement.classList.contains('quiet-ui'));
   assert.equal(doc.querySelectorAll('.home-tools.tool-list button[hidden]').length,1);
   for(const box of doc.querySelectorAll('#toolChoices input:checked'))box.click();
   assert.ok(doc.querySelector('.home-tools').hidden);
   click(b,'#resetLook');
   assert.equal(doc.querySelectorAll('.home-tools button:not([hidden])').length,4);
   assert.ok(!doc.querySelector('.home-tools').hidden);
   assert.equal(b.localStorage.length,1);
   assert.equal(b.localStorage.getItem('themeMode'),'dark');
 }finally{a.close();b.close();}
});
