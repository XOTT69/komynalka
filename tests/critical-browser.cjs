const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const playwright=require('playwright');
const engine=process.env.KOMUNALKA_BROWSER||'chromium';
const base=process.env.KOMUNALKA_TEST_URL||'http://127.0.0.1:4174';
if(!['chromium','webkit','firefox'].includes(engine))throw new Error('Unsupported browser');

(async()=>{
 const browser=await playwright[engine].launch({headless:true});
 try{
  for(const width of [390,1440]){
   const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   // Clipboard permissions differ across engines. This checks our resulting UI,
   // while a manual browser check covers the actual clipboard permission flow.
   await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__testCopied=text;}}}));
   await page.goto(base+'/index.html?address=demo-other#calc');
   await page.locator('#appScreen').waitFor({state:'visible'});
   await page.locator('#splashScreen').waitFor({state:'hidden'});
   assert.match(await page.locator('#currentAddressDisplay').textContent(),/^(Будинок · Ірпінь|Тестовий будинок)$/);
   assert.equal(new URL(page.url()).search,'');
   await page.locator('#btnTabDashboard').click();await page.locator('#resumeOnboarding').click();
   await page.locator('#onboardingDialog').waitFor({state:'visible'});
   await page.locator('#onboardingFields input[name=name]').fill('Тестовий будинок');
   await page.locator('#onboardingFields input[name=showGas]').uncheck();
   await page.locator('#onboardingNext').click();
   await page.locator('#onboardingFields input[name=water]').fill('56.7');
   await page.locator('#onboardingLater').click();
   await page.locator('#resumeOnboarding').click();
   assert.equal(await page.locator('#onboardingFields input[name=water]').inputValue(),'56.7');
   await page.locator('#onboardingNext').click();
   await page.locator('#onboardingFields input[name=wPrev]').fill('267');
   await page.locator('#onboardingNext').click();
   await page.locator('#onboardingDialog').waitFor({state:'hidden'});
   assert.equal(await page.locator('#wPrev').inputValue(),'267');
   const note=page.locator('#recordNote'),oldNote=await note.inputValue();
   const period=await page.locator('#monthInput').inputValue(),payment=await page.locator('#paymentStatusInput').inputValue();
   await page.locator('#scanReceipt').click();
   if(width===390){
     const imageData=await page.evaluate(()=>{
       const canvas=document.createElement('canvas');canvas.width=1250;canvas.height=370;
       const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1250,370);
       ctx.fillStyle='#111';ctx.font='48px sans-serif';
       ['Постачальник: Водоканал','Період: 12.2026','До сплати: 1234,56 грн'].forEach((line,i)=>ctx.fillText(line,55,85+i*100));
       return canvas.toDataURL().split(',')[1];
     });
     await page.locator('#rcFile').setInputFiles({name:'bill.png',mimeType:'image/png',buffer:Buffer.from(imageData,'base64')});
     await page.waitForFunction(()=>document.querySelector('#rcText').value||document.querySelector('#rcStatus').textContent.includes('Не вдалося'),null,{timeout:95000});
     const extracted=await page.locator('#rcText').inputValue();
     assert.equal(await page.locator('#rcAmount').inputValue(),'1234,56',extracted);
     assert.equal(await page.locator('#rcPeriod').inputValue(),'2026-12',extracted);
     assert.match(await page.locator('#rcProvider').inputValue(),/Водоканал/i,extracted);
     assert.equal(await note.inputValue(),oldNote);
   }
   await page.locator('#rcText').fill('Постачальник: Водоканал\nПеріод: '+period+'\nДо сплати: 1234,56 грн');
   await page.locator('#rcParse').click();
   assert.equal(await page.locator('#rcAmount').inputValue(),'1234,56');
   assert.ok(await page.locator('#rcApply').isDisabled());
   await page.locator('#rcCheck').check();await page.locator('#rcApply').click();
   assert.equal(await note.inputValue(),oldNote+(oldNote?'\n':'')+'Квитанція · Водоканал · '+period+' · 1234,56 ₴');
   assert.equal(await page.locator('#paymentStatusInput').inputValue(),payment);
   await note.fill(oldNote);
   // A synthetic PNG exercises the same file decoder and canvas as a photo.
   await page.locator('#scanMeter').click();
   await page.locator('#scanDialog').waitFor({state:'visible'});
   const png=await page.evaluate(()=>{
     const canvas=document.createElement('canvas');canvas.width=180;canvas.height=100;
     const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,180,100);ctx.fillStyle='black';
     const bars=[[14,4,32,10],[45,13,10,31],[45,56,10,31],[14,86,32,10],[5,56,10,31],[5,13,10,31],[14,45,32,10]];
     ['abdeg','abcdefg','abcdef'].forEach((letters,i)=>{
       for(const ch of letters){const [x,y,w,h]=bars[ch.charCodeAt(0)-97];ctx.fillRect(x+i*60,y,w,h);}
     });
     return canvas.toDataURL().split(',')[1];
   });
   await page.locator('#scanFile').setInputFiles({name:'meter.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
   await page.locator('#scanCount').selectOption('3');
   await page.locator('#scanRead').click();
   assert.equal(await page.locator('#scanValue').inputValue(),'280');
   assert.ok(await page.locator('#scanApply').isDisabled());
   const original=await page.locator('#wCur').inputValue();
   await page.locator('#scanValue').fill('260');
   await page.locator('#scanConfirm').check();await page.locator('#scanApply').click();
   assert.match(await page.locator('#scanStatus').textContent(),/менший/);
   assert.equal(await page.locator('#wCur').inputValue(),original);
   await page.locator('#scanRead').click();
   await page.locator('#scanConfirm').check();await page.locator('#scanApply').click();
   await page.locator('#scanDialog').waitFor({state:'hidden'});
   assert.equal(await page.locator('#wCur').inputValue(),'280');
   await page.locator('#wCur').fill('280');await page.locator('#dPrev').fill('0');await page.locator('#dCur').fill('0');
   await page.locator('#btnTabDashboard').click();
   await page.reload();await page.locator('#appScreen').waitFor({state:'visible'});
   await page.locator('#btnTabCalc').click();assert.equal(await page.locator('#wCur').inputValue(),'280');
   await page.locator('#addressHeaderTrigger').click();
   await page.locator('[data-addr-id=demo-home]').click();
   await page.locator('#addressModal').waitFor({state:'hidden'});
   await page.locator('#btnTabDashboard').click();await page.locator('#monthlySummaryOpen').click();
   await page.locator('#monthlySummaryDialog').waitFor({state:'visible'});
   assert.match(await page.locator('#monthlySummaryText').inputValue(),/Нараховано:/);
   await page.locator('#monthlySummaryCopy').click();await page.locator('#monthlySummaryCopyStatus').filter({hasText:'скопійовано'}).waitFor();
   await page.locator('#monthlySummaryClose').click();
   await page.locator('#btnTabHistory').click();assert.ok(await page.locator('.rec-del').count()>0);
   if(width===390){const bounds=await page.locator('#bottomNav').boundingBox();assert.ok(Math.abs(bounds.y+bounds.height-844)<2);}
   assert.ok(await page.locator('#swipeContainer').evaluate(element=>element.scrollWidth<=element.clientWidth+2));
   await fs.mkdir('test-results',{recursive:true});await page.screenshot({path:`test-results/critical-${engine}-${width}.png`});
   await page.locator('#btnTabSettings').click();
   await page.locator('#energyOpen').click();
   const energy=page.locator('#energyDialog');
   const devices=energy.locator('#energyDevices > section');
   await energy.waitFor({state:'visible'});
   await energy.locator('#energyAdd').click();
   const added=devices.last();
   await added.locator('[name=name]').fill('Світло');
   await added.locator('[name=watts]').fill('26');
   await added.locator('[name=hours]').fill('4,5');
   await energy.locator('#energyAddStation').click();
   const station=energy.locator('#energyStations details').last();
   await station.locator('[name=wh]').fill('268,8');
   await station.locator('[name=limit]').fill('500');
   const comparison=energy.locator('#energyComparison section');
   assert.match(await comparison.first().textContent(),/Вистачить/);
   assert.match(await comparison.last().textContent(),/Бракує/);
   await energy.locator('#energySave').click();
   assert.match(await energy.locator('#energyStatus').textContent(),/збережено/);
   assert.ok(await energy.evaluate(d=>d.scrollWidth<=d.clientWidth+2));
   await energy.locator('#energyClose').click();
   await page.locator('#rentOpen').click();
   await page.locator('#rentDialog').waitFor({state:'visible'});
   await page.locator('#rentFee').fill('12500');
   await page.locator('#rentUtilities').fill('650,25');
   await page.locator('#rentReceived').fill('13000');
   await page.locator('#rentSave').click();
   await page.locator('#rentPreview').waitFor({state:'visible'});
   assert.match(await page.locator('#rentText').inputValue(),/До сплати · 150,25/);
   assert.ok(await page.locator('#rentDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
   await page.locator('#rentClose').click();
   await page.locator('[data-settings-open="help"]').click();
   await page.locator('#aiFabBtn').click();
   await page.locator('#aiBrief').click();
   await page.locator('#briefSpan [data-span="12"]').click();
   assert.match(await page.locator('#briefFigures').textContent(),/із 12[\s\S]*Нараховано/);
   assert.ok(await page.locator('#aiBriefDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
   await page.locator('#briefClose').click();
   await page.locator('#aiCloseBtn').click();
   await page.goto(base+'/demo.html');await page.locator('#demoCurrent').fill('281');
   await page.locator('#demoPrepare').click();assert.match(await page.locator('#demoMail').inputValue(),/Різниця 14/);
   await page.locator('#demoCopy').click();assert.match(await page.locator('#demoCopyStatus').textContent(),/скопійовано/);
   await page.request.post(base+'/__demo/api',{data:{action:'feedback_public_submit',category:'other',message:'Fictional browser regression feedback '+width}});
   await page.goto(base+'/admin.html');await page.locator('#adminPass').fill('test-only-password');await page.locator('#loginBtn').click();
   await page.locator('#usersTableBody .user-row').first().waitFor();assert.ok(Number(await page.locator('#statUsers').textContent())>=1);
   await page.locator('#searchUsers').fill('no-such-fictional-account');await page.locator('#pageInfo').filter({hasText:'Немає результатів'}).waitFor();
   assert.ok(Number(await page.locator('#statUsers').textContent())>=1);
   await page.locator('[data-admin-tab=feedback]').click();await page.locator('#feedbackList article').first().waitFor();
   assert.match(await page.locator('#feedbackList').textContent(),/Fictional browser regression/);
   await page.screenshot({path:`test-results/admin-directory-${engine}-${width}.png`});
   await page.locator('[data-admin-tab=security]').click();await page.locator('#metricsStatus').filter({hasText:'Перевірено'}).waitFor();assert.match(await page.locator('#metricsRows').textContent(),/Завантаження даних/);
   await page.locator('#metricsPeriod').selectOption('1');await page.locator('#metricsStatus').filter({hasText:'Перевірено'}).waitFor();assert.ok(await page.locator('.reliability-row').count()>0);
   assert.ok(await page.locator('body').evaluate(element=>element.scrollWidth<=window.innerWidth+2));await page.screenshot({path:`test-results/reliability-${engine}-${width}.png`});
   assert.deepEqual(errors,[]);await context.close();console.log(`${engine} ${width}: setup, drafts, address links, summary, history, demo passed`);
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
