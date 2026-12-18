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
