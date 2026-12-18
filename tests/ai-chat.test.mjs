import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const source=await readFile(new URL('../ai-chat.js',import.meta.url),'utf8');

test('legacy AI history is migrated once and never copied into a second account',()=>{
  const dom=new JSDOM('<!doctype html><body><div id="aiMessagesList"></div><button id="aiFabBtn"></button><button id="aiCloseBtn"></button><button id="aiClearBtn"></button><div id="aiChatPanel" class="hidden"><div id="aiPanelInner"></div></div><button id="aiSendBtn"></button><textarea id="aiInput"></textarea></body>',{url:'https://komynalka.vercel.app/',runScripts:'outside-only'});
  const {window}=dom;window.requestAnimationFrame=callback=>callback();window.sessionLogin='anna';window.localStorage.setItem('k_login','anna');window.localStorage.setItem('k_ai_history',JSON.stringify([{role:'user',content:'Стара історія'}]));window.eval(source);window.initAI();
  assert.equal(window.komunalkaAI.history.length,1);assert.equal(window.localStorage.getItem('k_ai_history_migrated_v2'),'anna');
  window.sessionLogin='bob';window.localStorage.setItem('k_login','bob');window.komunalkaAI.open();
  assert.equal(window.komunalkaAI.history.length,0);assert.equal(window.localStorage.getItem('k_ai_history_v2:anna').includes('Стара історія'),true);assert.equal(window.localStorage.getItem('k_ai_history_v2:bob'),null);dom.window.close();
});

test('AI system prompt allows general questions while retaining utility context',()=>{
  const {ai,close}=chatPage();
  try{
    const prompt=ai._buildSystemPrompt();
    assert.match(prompt,/будь-які запитання/);
    assert.match(prompt,/мовою запиту/);
    assert.match(prompt,/прямої відповіді/);
    assert.match(prompt,/Комунальні дані не надано/);
    assert.match(ai._buildSystemPrompt('Дані тестового рахунку'),/Поясни різницю.*Дані тестового рахунку/);
  }finally{close();}
});

function chatPage(){
  const dom=new JSDOM('<body><div id="aiMessagesList"></div><button id="aiFabBtn"></button><button id="aiCloseBtn"></button><button id="aiClearBtn"></button><div id="aiChatPanel" class="hidden"><div id="aiPanelInner"></div></div><button id="aiSendBtn"></button><textarea id="aiInput"></textarea><input type="checkbox" id="aiUseContext"><button id="aiCancelBtn"></button><button id="aiRetryBtn"></button></body>',{url:'https://komynalka.vercel.app',runScripts:'outside-only'});
  const w=dom.window;w.requestAnimationFrame=fn=>fn();w.sessionLogin='anna';w.localStorage.setItem('k_login','anna');w.eval(source);w.initAI();return {w,ai:w.komunalkaAI,close:()=>w.close()};
}
test('late AI responses never cross owners or restore a cleared conversation',async()=>{
  for(const mode of ['switch','clear']){const p=chatPage();try{let resolve;p.w.secureFetch=()=>new Promise(r=>resolve=r);const request=p.ai.sendMessage('Приватне питання A');if(mode==='switch'){p.w.sessionLogin='bob';p.ai._refreshOwner();}else p.ai.clearHistory();resolve({ok:true,status:200,json:async()=>({success:true,choices:[{message:{content:'Приватна відповідь A'}}]})});await request;assert.equal(p.ai.history.length,0);assert.equal(p.w.localStorage.getItem('k_ai_history_v2:bob'),null);assert.equal(p.ai.isLoading,false);}finally{p.close();}}
});
test('stored history outlives API context and general questions exclude utility data',async()=>{
  const p=chatPage();try{let payload;p.w.secureFetch=async(_method,_headers,body)=>{payload=body;return {ok:true,status:200,json:async()=>({success:true,choices:[{message:{content:'Готово'}}]})};};p.w.records=[{month:'2026-10',total:12345,paidAmount:10}];p.w.addresses=[{id:'home',name:'PRIVATE_ADDRESS',tariffs:{water:0}}];p.w.currentAddressId='home';for(let i=0;i<12;i++)await p.ai.sendMessage('Запит '+i);assert.equal(p.ai.history.length,24);assert.equal(JSON.parse(p.w.localStorage.getItem('k_ai_history_v2:anna')).length,24);assert.ok(payload.messages.length<=11);assert.doesNotMatch(payload.messages[0].content,/PRIVATE_ADDRESS|12345/);p.w.localStorage.setItem('k_ai_context_v1:anna','yes');p.w.localStorage.setItem('k_ai_consent_v1:anna','yes');p.w.getOutstandingAmount=()=>12335;const context=p.ai._buildSystemPrompt();assert.match(context,/PRIVATE_ADDRESS/);assert.match(context,/"water":0/);assert.match(context,/12\s?335,00/);}finally{p.close();}
});
test('declined AI consent and network failures retain the typed question',async()=>{
  const p=chatPage();try{p.w.localStorage.setItem('k_ai_context_v1:anna','yes');p.w.confirm=()=>false;p.w.document.getElementById('aiInput').value='Моє питання';await p.ai._handleSend();assert.equal(p.w.document.getElementById('aiInput').value,'Моє питання');p.w.localStorage.setItem('k_ai_context_v1:anna','no');p.w.secureFetch=async()=>{throw new Error('Network offline');};await p.ai._handleSend();assert.equal(p.w.document.getElementById('aiInput').value,'Моє питання');assert.equal(p.ai.isLoading,false);}finally{p.close();}
});

test('address and context switches isolate outgoing chat and late answers',async()=>{
 const p=chatPage(),w=p.w;
 try{
   let payload,finish;
   w.currentAddressId='A';
   w.secureFetch=()=>new Promise(resolve=>finish=resolve);
   const request=p.ai.sendMessage('private A');
   w.currentAddressId='B';
   finish({ok:true,json:async()=>({success:true,choices:[{message:{content:'late A'}}]})});
   await request;p.ai.open();
   assert.doesNotMatch(w.document.getElementById('aiMessagesList').textContent,/private A|late A/);
   w.secureFetch=async(m,h,b)=>{payload=b;return {ok:true,json:async()=>({success:true,choices:[{message:{content:'answer B'}}]})}};
   await p.ai.sendMessage('question B');
   assert.doesNotMatch(JSON.stringify(payload),/private A|late A/);
   w.localStorage.setItem('k_ai_context_v1:anna','yes');
   w.localStorage.setItem('k_ai_consent_v1:anna','yes');
   await p.ai.sendMessage('with data');
   assert.doesNotMatch(JSON.stringify(payload),/question B|answer B/);
   w.localStorage.setItem('k_ai_context_v1:anna','no');
   await p.ai.sendMessage('general question');
   assert.doesNotMatch(JSON.stringify(payload),/with data/);
 }finally{p.close();}
});

test('spending preview excludes ambiguous months and identifiers, checks stale figures, sends only the approved summary',async()=>{
 const dom=new JSDOM('<body><div class="ai-tools"></div><div id="aiMessagesList"></div><textarea id="aiInput"></textarea></body>',{url:'https://example.org',runScripts:'outside-only'});
 const w=dom.window,el=id=>w.document.getElementById(id);
 try{
   const calls=[];
   Object.assign(w,{sessionLogin:'anna',currentAddressId:'privateAddress',isGuest:false,requestAnimationFrame:fn=>fn(),
     getMonthKey:()=>'2026-12',getOutstandingAmount:r=>r.total-r.paidAmount,
     currentAddressSnapshot:()=>({name:'Secret Street'}),addressPlan:()=>({base:100,years:{}}),
     records:[{month:'2026-12',total:130,waterCost:130,paidAmount:50,note:'Secret note',paymentReference:'Private ID'},
       {month:'2026-10',total:90,waterCost:90,paidAmount:90},{month:'2026-11',total:9999},{month:'2026-11',total:9999},
       {month:'2027-01',total:7777},{month:'2025-12',total:8888}],
     secureFetch:async(m,h,b)=>{calls.push(b);return {ok:true,json:async()=>({success:true,choices:[{message:{content:b.messages[0].content.includes('Нараховано 230')?'AI reply':'Other reply'}}]})}}});
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   w.HTMLDialogElement.prototype.close=function(){this.open=false};
   for(const file of ['data-model','monthly-tasks','consumption-insights'])w.eval(await readFile(new URL('../'+file+'.js',import.meta.url),'utf8'));
   w.eval(source);w.initAI();
   await w.komunalkaAI.sendMessage('secret chat');calls.length=0;
   el('aiBrief').click();el('briefSpan').firstElementChild.click();
   assert.match(el('briefFigures').textContent,/Нараховано 220,00.*сплачено 140,00.*залишок 80,00/);
   assert.match(el('briefFigures').textContent,/перевищення 30,00/);
   w.records[0].total=140;el('briefSend').click();assert.equal(calls.length,0);
   assert.match(el('briefStatus').textContent,/змінилися/);
   el('briefSend').click();assert.equal(calls.length,1);
   assert.equal(calls[0].messages.length,2);
   assert.match(calls[0].messages[0].content,/Нараховано 230,00/);
   assert.doesNotMatch(JSON.stringify(calls),/Secret|Private ID|privateAddress|secret chat|9999|7777|8888/);
   await new Promise(resolve=>setTimeout(resolve,0));
   await w.komunalkaAI.sendMessage('hello');
   assert.doesNotMatch(JSON.stringify(calls[1]),/AI reply|Нараховано 230/);
 }finally{w.close();}
});
