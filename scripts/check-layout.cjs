const checkText=require('./text-bounds.cjs'),overflow=[];
const {chromium}=require(process.env.KOMUNALKA_PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{fs.mkdirSync('test-results',{recursive:true});const browser=await chromium.launch({executablePath:process.env.KOMUNALKA_BROWSER_EXECUTABLE || undefined,headless:true});const results=[];
try{for(const [width,theme] of [[320,'light'],[320,'dark'],[390,'light'],[390,'dark'],[768,'light'],[768,'dark'],[1440,'light'],[1440,'dark']]){
 const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:1,colorScheme:theme});const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__copied=text;}}}));
 await p.goto(process.env.KOMUNALKA_TEST_URL||'http://127.0.0.1:4174/',{waitUntil:'domcontentloaded'});await p.locator('#monthlyTasksList .month-task').first().waitFor();await p.locator('#splashScreen').waitFor({state:'hidden'});await p.waitForTimeout(350);
 const audit=async name=>{await p.waitForTimeout(230);await checkText(p,name+' '+theme,overflow);};
 await audit('overview');
 await p.locator('#inboxBell').click();
 await audit('inbox');
 await p.locator('#inboxCalendar').click();
 await p.locator('#inboxDay').selectOption('31');
 await p.locator('#inboxNext').click();
 await audit('payment-calendar');
 await p.locator('#inboxPrev').click();
 await p.locator('#inboxAgenda').evaluate(list=>{
   const li=document.createElement('li');
   for(const text of ['ДужеДовгаНазваПостачальникаБезПробілівДляПеревірки','Частково сплачено','До 31.12.2026 · Залишок 123 456 789,99 ₴']){
     const el=document.createElement('span');el.textContent=text;li.append(el);
   }
   list.prepend(li);
 });
 await audit('calendar-long');
 assert.ok(await p.locator('#inboxDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await p.locator('#inboxDay').selectOption('0');
 await p.locator('#inboxMessages').click();
 await p.locator('#inboxClose').click();
 await p.evaluate(()=>{for(const [id,value] of [['currentAddressDisplay','Житловий комплекс «Південний» · квартира 1234567890'],['dashBalance','12 345 678,99 ₴'],['dashCurrentMonth','12 345 678,99 ₴']]){
   const e=document.getElementById(id);e.dataset.previous=e.textContent;e.textContent=value;
 }});
 await audit('long-address');
 await p.evaluate(()=>document.querySelectorAll('[data-previous]').forEach(e=>{e.textContent=e.dataset.previous;delete e.dataset.previous;}));
 const nav=await p.locator('#bottomNav').boundingBox();if(width<1000){assert.ok(Math.abs(nav.y+nav.height-844)<2);const scroll=await p.locator('#swipeContainer').boundingBox();assert.ok(scroll.y+scroll.height<=nav.y+1,'Bottom navigation overlaps the scrolling area');}else assert.equal(nav.x,0);
 await p.locator('#swipeContainer').evaluate(e=>e.scrollTop=e.scrollHeight);assert.deepEqual(await p.locator('#bottomNav').boundingBox(),nav);
 await p.locator('#swipeContainer').evaluate(e=>e.scrollTop=0);if(width===390||width===1440)await p.screenshot({path:`test-results/overview-${width}-${theme}.png`});
 assert.equal(await p.locator('#bottomNav .nav-btn:visible').count(),5);
 if(await p.locator('#receiptDetails').isVisible()){
   await p.locator('#receiptDetails summary').click();
   assert.ok(await p.locator('#dashReceipt').isVisible());await audit('receipt');
   await p.locator('#receiptDetails summary').click();
 }
 await p.locator('#btnTabCalc').click();await p.waitForTimeout(350);
 assert.ok(await p.locator('#entryJump').isVisible());
 await audit('meters');
 const service=p.locator('#customServicesContainer>div>span').first();
 if(await service.count()){
   const name=await service.textContent();
   await service.evaluate(e=>e.textContent='Обслуговування прибудинкової території та місць загального користування');
   await audit('long-service');
   await service.evaluate((e,value)=>e.textContent=value,name);
 }
 const bounds=await p.locator('#utilityForm input[type=number]:visible').evaluateAll(els=>els.map(e=>({id:e.id,x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})));
 assert.ok(bounds.every(b=>b.width>=55&&b.x>=0&&b.right<=width+1),JSON.stringify({width,bounds}));
 if(width===390)await p.screenshot({path:`test-results/entry-${theme}.png`});
 const saveDock=await p.locator('#entrySaveDock').boundingBox();
 if(width<1000)assert.ok(saveDock && saveDock.y+saveDock.height<=nav.y+1,'Save dock must stay above mobile tabs');
 assert.equal(await p.locator('#stickySaveBtn').getAttribute('form'),'utilityForm');
 const savedReading=await p.locator('#wCur').inputValue();await p.locator('#collapseCompleted').click();assert.ok(!await p.locator('#wCur').isVisible());await p.locator('#expandReadings').click();assert.equal(await p.locator('#wCur').inputValue(),savedReading);await p.locator('#wCur').press('Enter');assert.equal(await p.evaluate(()=>document.activeElement.id),'dCur');await p.locator('#wCur').fill('1');await p.locator('#paymentStatusInput').selectOption('partial');assert.equal(await p.locator('#entryReviewTotal').textContent(),'—');await p.locator('#wCur').fill(savedReading);
 await p.locator('#entryReviewTitle').scrollIntoViewIfNeeded();assert.ok(await p.locator('#submitFormBtn').isVisible());
 await p.locator('#btnTabSettings').click();await p.waitForTimeout(350);if(width===390)await p.screenshot({path:`test-results/settings-${theme}.png`});
 await audit('settings');
 const query=p.locator('#settingsSearch');
 await query.fill('нічний тариф');
 await p.locator('#settingsMatches').filter({hasText:'· 2'}).waitFor();
 assert.equal(await p.locator('.settings-link:visible').count(),2);
 await audit('settings-search');
 await query.fill('абракадабра');
 await p.locator('#settingsMatches').filter({hasText:'Збігів немає'}).waitFor();
 await audit('settings-empty');
 await p.locator('#settingsClear').click();
 assert.equal(await query.inputValue(),'');
 assert.ok(await p.locator('#profileHomes').isVisible());
 for(const id of ['energy','rent']){
   await p.locator('#'+id+'Open').click();
   await p.locator('#'+id+'Dialog').waitFor();
   if(id==='energy')await p.locator('#energyAdd').click();
   await audit(id);
   if(id==='energy')p.once('dialog',d=>d.accept());
   await p.locator('#'+id+'Close').click();
 }
 await p.locator('#profileHomes').click();
 await p.locator('#addressModalContent:not(.translate-y-full)').waitFor();
 await p.waitForTimeout(400);
 await audit('address-list');
 const addressName=p.locator('#addressListModal .address-card-copy strong').first();
 const originalName=await addressName.textContent();
 await addressName.evaluate(e=>e.textContent='Житловий комплекс «Південний» · квартира 1234567890');
 await audit('address-long');
 await addressName.evaluate((e,name)=>e.textContent=name,originalName);
 const edit=p.locator('.addr-edit').first();
 await edit.click();
 const addressInput=p.locator('#addressName');
 const previous=await addressInput.inputValue();
 await audit('address-editor');
 await addressInput.fill('  ');
 await p.locator('#addressSubmit').click();
 assert.match(await p.locator('#addressError').textContent(),/назву/);
 assert.ok(await p.locator('#addressEditor').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 await p.locator('#addressCancel').click();
 await edit.click();
 assert.equal(await addressInput.inputValue(),previous);
 await p.locator('#addressCancel').click();
 await p.locator('#closeAddressModalBtn').click();
 await p.locator('#addressModal').waitFor({state:'hidden'});
 await p.locator('[data-settings-open=account]').click();
 const look=p.locator('#appearance');
 await look.locator('[data-option=iris]').click();
 await look.locator('[data-option=tinted]').click();
 await look.locator('#listTools').check();
 await look.locator('#quietUI').check();
 await look.locator('#toolChoices input').first().uncheck();
 await audit('appearance');
 await p.locator('#btnTabDashboard').click();
 assert.equal(await p.locator('.home-tools.tool-list button:visible').count(),3);
 assert.equal(await p.locator('html.quiet-ui').getAttribute('data-accent'),'iris');
 await audit('custom-overview');
 await p.locator('#btnTabAnalytics').click();
 await p.locator('#analyticsPlotButtons button').first().waitFor();
 assert.deepEqual(await p.evaluate(()=>{
   document.querySelector('#trendRange [data-months="3"]').click();
   return document.querySelector('#analyticsChartCanvas').getAnimations().map(a=>[a.constructor.name,a.transitionProperty,a.effect.getTiming().duration]);
 }),[]);
 await p.locator('#trendRange [data-months="6"]').click();
 await p.locator('#btnTabSettings').click();
 await p.locator('[data-settings-open=account]').click();
 await look.locator('#resetLook').click();
 assert.equal(await p.locator('html').getAttribute('data-accent'),'blue');
 await p.locator('#settings-account [data-settings-back]').click();
 for(const name of ['home','account','data','reports','family']){await p.locator(`[data-settings-open=${name}]`).click();assert.ok(!await p.locator('#tabSettings>.page-heading').isVisible());await audit(name);const fits=await p.locator('#swipeContainer').evaluate(e=>e.scrollWidth<=e.clientWidth+2);assert.ok(fits,`settings overflow ${name} ${width} ${theme}`);if(width===390&&['home','account'].includes(name))await p.screenshot({path:`test-results/${name}-${theme}.png`});await p.locator(`#settings-${name} [data-settings-back]`).click();}await p.locator('[data-settings-open=providers]').click();await audit('providers');await p.locator('[data-provider-edit=water]').click();await audit('provider-edit');await p.locator('#providerName').fill('Водоканал · демо');await p.locator('#providerAccount').fill('001239');await p.locator('#providerWebsite').fill('javascript:alert(1)');await p.locator('#providerSave').click();assert.match(await p.locator('#providerError').textContent(),/https/);await p.locator('#providerWebsite').fill('example.org/cabinet');await p.locator('#providerContact').fill('Контакт із квитанції');await p.locator('#providerSave').click();await p.locator('#providerDialog').waitFor({state:'hidden'});assert.match(await p.locator('#providersList').textContent(),/001239/);assert.equal(await p.locator('#providersList a').first().getAttribute('href'),'https://example.org/cabinet');await p.locator('[data-provider-copy=account][data-provider-id=water]').click();assert.equal(await p.evaluate(()=>window.__copied),'001239');await p.locator('[data-provider-copy=readings][data-provider-id=water]').click();assert.match(await p.evaluate(()=>window.__copied),/Вода: .* м³/);const current=await p.locator('#providerMonth').inputValue();await p.locator('#providerMonth').fill('2099-01');assert.ok(await p.locator('[data-provider-copy=readings][data-provider-id=water]').isDisabled());await p.locator('#providerMonth').fill(current);await p.locator('#swipeContainer').evaluate(e=>e.scrollTop=0);if(width===390)await p.screenshot({path:`test-results/providers-${theme}.png`});assert.ok(await p.locator('#swipeContainer').evaluate(e=>e.scrollWidth<=e.clientWidth+2));if(width===390&&theme==='light'){await p.evaluate(()=>navigator.clipboard.writeText=async()=>{throw new Error('denied')});await p.locator('[data-provider-copy=account][data-provider-id=water]').click();await p.locator('#providerCopyDialog').waitFor({state:'visible'});assert.equal(await p.locator('#providerCopyText').inputValue(),'001239');await p.locator('#providerCopyClose').click();await p.locator('#providerCopyDialog').waitFor({state:'hidden'});}await p.locator('#settings-providers [data-settings-back]').click();await p.locator('[data-settings-open=help]').click();await audit('help');await p.locator('#aiFabBtn').click();await p.locator('#aiChatPanel').waitFor({state:'visible'});assert.ok(!await p.locator('#aiRetryBtn').isVisible());await p.locator('#aiMessagesList .ai-suggestion').first().waitFor();await audit('help-chat');await p.locator('#aiCloseBtn').click();await p.locator('#aiChatPanel').waitFor({state:'hidden'});await p.locator('#settings-help [data-settings-back]').click();await p.locator('[data-settings-open=reminders]').click();assert.ok(!await p.locator('#testPushBtn').isVisible());assert.ok(!await p.locator('#disablePushBtn').isVisible());if(!await p.locator('#prefReminders').isChecked())await p.locator('label[for="prefReminders"]').click();await p.locator('#customRemindersList').scrollIntoViewIfNeeded();
 await audit('reminders');
 const dates=await p.locator('.reminder-period input').evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})));
 assert.ok(dates.length>0);assert.ok(dates.every(b=>b.width>=55&&b.x>=0&&b.right<=width+1),JSON.stringify({width,dates}));
 await p.locator('#btnTabAnalytics').click();
 await p.locator('#analyticsPlotButtons button').first().waitFor();
 for(const months of [3,12,6]){
   const range=p.locator('#trendRange [data-months="'+months+'"]');
   await range.click();
   assert.equal(await range.getAttribute('aria-pressed'),'true');
   assert.ok(await p.locator('#analyticsPlotButtons button').count()<=months);
   const stats=await p.locator('#trendStats').boundingBox();
   assert.ok(stats.x>=0 && stats.x+stats.width<=width+1);
 }
 for(const metric of ['electro','water','hotWater','gas']){
   const option=p.locator('#usageMetrics [data-metric='+metric+']');
   await option.click();
   assert.equal(await option.getAttribute('aria-pressed'),'true');
   assert.equal(await p.locator('#trendStats [aria-pressed=true]').count(),0);
   await p.locator('#analyticsPlotButtons button').last().click();
   assert.match(await p.locator('#analyticsMonthTotal').textContent(),/м³|кВт·год|немає показників/);
 }
 await audit('consumption');
 for(const metric of ['paid','due','total']){
   const b=p.locator('[data-metric='+metric+']');await b.click();assert.equal(await b.getAttribute('aria-pressed'),'true');
 }
 const slice=p.locator('#trendServices button').last();
 await slice.click();assert.equal(await slice.getAttribute('aria-pressed'),'true');
 await p.locator('#planMonths summary').click();
 await audit('analytics');
 await p.evaluate(()=>{for(const id of ['trendTotal','trendPaid','trendDue','forecastValue']){
  const el=document.getElementById(id);el.textContent='12 345 678,99 ₴';
 }});
 await audit('analytics-large');
 await p.locator('#btnTabHistory').click();
 assert.ok(await p.locator('#historyResults').isVisible());
 await p.locator('#openPayments').click();
 await p.locator('#paymentsView').waitFor();
 await p.locator('#paymentReport summary').click();
 const options=await p.locator('#paymentFrom option').count();
 if(options>1){
   await p.locator('#paymentFrom').selectOption({index:1});
   await p.locator('#paymentTo').selectOption({index:1});
   assert.equal(await p.locator('#paymentTotals dd').count(),3);
   if(width===390&&theme==='light'){
     const [download]=await Promise.all([p.waitForEvent('download'),p.locator('#paymentCSV').click()]);
     assert.match(fs.readFileSync(await download.path(),'utf8'),/Разом/);
   }
   await audit('period-report');
   if(width===390){
     const zoom=await p.addStyleTag({content:'html{font-size:32px!important}'});
     await audit('report-200-percent');
     await zoom.evaluate(e=>e.remove());
   }
   await p.locator('#paymentClear').click();
 }
 await p.locator('#paymentReport summary').click();
 const firstPayment=p.locator('#paymentRows summary').first();
 if(await firstPayment.count()){
   await firstPayment.click();
   await firstPayment.evaluate(el=>el.parentElement.lastElementChild.textContent='UA'+'1234567890'.repeat(12));
 }
 await audit('payments');
 await p.locator('#paymentQuery').fill('NO_MATCH_987654321');
 assert.equal(await p.locator('#paymentRows details').count(),0);
 assert.ok(await p.locator('#paymentCSV').isDisabled());
 await p.locator('#paymentQuery').fill('');
 for(const mode of ['part','ref','full']){
   const button=p.locator('#paymentModes [data-mode='+mode+']');
   await button.click();assert.equal(await button.getAttribute('aria-pressed'),'true');
 }
 await p.locator('#paymentsView header button').click();
 await p.locator('#paymentsView').waitFor({state:'hidden'});
 await p.locator('[data-toggle-details]').first().click();await p.locator('[data-compare]').first().click();await p.locator('.record-compare select').waitFor();await audit('history');await p.locator('.rec-del').first().click();await p.locator('#recordActionDialog').waitFor({state:'visible'});await audit('record-action');assert.ok(await p.locator('#recordActionCancel').isVisible());await p.locator('#recordActionCancel').click();await p.locator('#recordActionDialog').waitFor({state:'hidden'});await p.locator('.rec-del').first().click();await p.keyboard.press('Escape');assert.ok(!await p.locator('#recordActionDialog').isVisible());
 if(width===390){
 await p.addStyleTag({content:'html{font-size:32px!important}body{font-size:1rem!important}'});await p.locator('#btnTabDashboard').click();await p.waitForTimeout(350);
 await audit('200-percent');
 const large=await p.locator('#bottomNav').boundingBox();assert.ok(Math.abs(large.y+large.height-844)<2);
 const buttons=await p.locator('#bottomNav .nav-btn:visible').evaluateAll(es=>es.map(e=>({x:e.getBoundingClientRect().x,right:e.getBoundingClientRect().right})));assert.ok(buttons.every(b=>b.x>=0&&b.right<=width+1));
 const amounts=await p.locator('.summary-split>div').evaluateAll(es=>es.map(e=>({top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom})));assert.ok(amounts[0].bottom<=amounts[1].top);
 await p.screenshot({path:'test-results/text-200-percent.png'});
 await p.setViewportSize({width,height:420});await p.waitForTimeout(150);const short=await p.locator('#bottomNav').boundingBox();assert.ok(Math.abs(short.y+short.height-420)<2);
 }
 if(width===320||width===1440){
   for(const file of ['landing','guides/calculator','demo','admin']){
     await p.goto(new URL('/'+file+'.html',p.url()).href);
     await audit(file);
     if(file==='guides/calculator'){
       await p.locator('[name=zones]').selectOption('2');
       for(const [field,value] of Object.entries({before:'100',after:'120',rate:'4,32',previousNight:'10',currentNight:'20',rateNight:'2.16'})){
         await p.locator('[name='+field+']').fill(value);
       }
       await p.locator('#cost button').click();
       assert.match(await p.locator('#result').textContent(),/108,00/);
       await audit('two-zone-calculator');
     }
     if(file==='admin'){
       const toast=p.locator('#adminToast');
       assert.ok(await toast.isHidden());
       await toast.evaluate(e=>{
         e.textContent='Не вдалося завантажити дані за вибраний період. Перевірте з’єднання та повторіть спробу.';
         e.classList.add('show','error');
       });
       await audit('admin-notice');
       assert.ok(await toast.isVisible());
     }
   }
 }
 const guest=await browser.newContext({viewport:{width,height:width===320?568:844},colorScheme:theme});
 const auth=await guest.newPage();
 auth.on('pageerror',e=>errors.push(e.message));
 // Retain the demo Firebase implementation, but start with no saved account.
 await auth.route('**/__demo/bootstrap.js',async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:await response.text()+";localStorage.removeItem('k_login');localStorage.removeItem('k_session');"});
 });
 await auth.goto(new URL('/index.html#register',p.url()).href,{waitUntil:'domcontentloaded'});
 await auth.locator('#splashScreen').waitFor({state:'hidden'});
 await auth.locator('#authLogin').waitFor();
 await auth.locator('#authPassConfirm').waitFor();
 for(const mode of ['Login','Register']){
   await auth.locator('#authMode'+mode).click();
   await auth.waitForTimeout(300);
   assert.equal(await auth.locator('#authPassConfirm').isVisible(),mode==='Register');
   assert.ok(await auth.locator('#authScreen').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
   await checkText(auth,mode+' '+theme,overflow);
 }
 const eye=auth.locator('#togglePassBtn');
 const size=await eye.boundingBox();
 assert.ok(size.width>=44&&size.height>=44);
 await auth.locator('#authPass').fill('Example123!');
 await eye.click();
 assert.equal(await auth.locator('#authPass').getAttribute('type'),'text');
 await eye.click();
 assert.equal(await auth.locator('#authPass').getAttribute('type'),'password');
 if(width===320||width===390){
   await auth.emulateMedia({reducedMotion:'reduce'});
   await auth.addStyleTag({content:'html{font-size:32px!important}'});
   await auth.waitForTimeout(250);
   await checkText(auth,'register-200-percent '+theme,overflow);
   assert.ok(await auth.locator('#authScreen').evaluate(e=>e.scrollWidth<=e.clientWidth+2));
 }
 await auth.locator('#authModeLogin').click();
 assert.ok(await auth.locator('#authPassConfirm').isHidden());
 await guest.close();
 assert.deepEqual(errors,[]);results.push({width,theme,menuFixed:true,readingsFit:true,reminderDatesFit:true});await context.close();
}console.log(JSON.stringify(results));assert.equal(overflow.length,0,'Text overflow detected. See TEXT_BOUNDS');}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
