'use strict';

(function(){
const money=cents=>cents===null?'—':fmt.format(cents/100)+' ₴';
const signed=cents=>cents===null?'—':(cents>0?'+':'')+money(cents);
const nameMonth=month=>providerPeriodLabel(month);
const periodEntries=()=>[...records].filter(record=>/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month))
  .sort((a,b)=>b.month.localeCompare(a.month));
let viewOwner='', selectedId='', baseId='', chartId='';
let monthEntries=[];
let chartState, rangeMonths=6, plotted=[],metric='total';
const metrics={total:'Нараховано',paid:'Сплачено',due:'Залишок',electro:'Світло',water:'Холодна вода',hotWater:'Гаряча вода',gas:'Газ'};
const units={electro:'кВт·год',water:'м³',hotWater:'м³',gas:'м³'};
const quantityLabel=value=>value.toLocaleString('uk-UA',{maximumFractionDigits:3});
function metricValue(r){
  if(units[metric])return KomunalkaInsights.recordedUsage(r,metric);
  const cents=Math.round(Number(r.total)*100),paid=Math.round(getPaidAmount(r)*100);
  return (metric==='paid'?paid:metric==='due'?Math.max(0,cents-paid):cents)/100;
}
function pointLabel(r){
  const value=metricValue(r);
  const amount=value===null?'немає показників':units[metric]?quantityLabel(value)+' '+units[metric]:fmt.format(value)+' ₴';
  return periodLabel(r)+' · '+metrics[metric].toLowerCase()+' · '+amount;
}
$('usageMetrics').onclick=$('trendStats').onclick=e=>{
  const button=e.target.closest('button[data-metric]');
  if(!button||!chartState||viewOwner!==ownerKey())return;
  metric=button.dataset.metric;
  renderMonthChart(chartState);
};
function monthIndex(month){
  const [year,number]=month.split('-').map(Number);
  return year*12+number-1;
}

function rangeSummary(){
  const latest=monthEntries[0];
  const end=latest?monthIndex(latest.month):0;
  const start=end-rangeMonths+1;
  const rows=monthEntries.filter(r=>monthIndex(r.month)>=start).reverse();
  const counts=new Map();
  for(const r of rows)counts.set(r.month,(counts.get(r.month)||0)+1);
  // Duplicate bills can be imports of the same month. Keep them in the
  // comparison picker but never silently count them twice.
  const valid=rows.filter(r=>counts.get(r.month)===1);
  const duplicates=[...counts.values()].filter(n=>n>1).length;
  const first=String(Math.floor(start/12)).padStart(4,'0')+'-'+String(start%12+1).padStart(2,'0');
  $('trendPeriod').textContent=latest?nameMonth(first)+' — '+nameMonth(latest.month):'Додайте перший запис, щоб побачити витрати.';
  $('trendCoverage').textContent=latest?'Місяців з даними: '+valid.length+' із '+rangeMonths+
    (duplicates?' · Пропущено місяців із кількома записами: '+duplicates+'. Перевірте їх в історії.':''):'';
  const sum=read=>valid.reduce((total,r)=>total+Math.round(Number(read(r)||0)*100),0);
  const total=sum(r=>r.total),paid=sum(getPaidAmount);
  for(const [key,value] of [['Total',total],['Paid',paid],['Due',total-paid]]){
    $('trend'+key).textContent=valid.length?money(value):'—';
  }
  const parts=[['Електроенергія','electroCost'],['Холодна вода','waterCost'],
    ['Гаряча вода','hotWaterCost'],['Газ','gasCost'],['Інші послуги','customCost']]
    .map(([name,key],i)=>[name,sum(r=>r[key]),i]).filter(([,value])=>value>0);
  const rest=total-parts.reduce((s,[,v])=>s+v,0);
  if(rest>0)parts.push(['Без розподілу',rest]);
  $('trendBreakdown').hidden=total<=0||rest<0;
  const ring=$('serviceRing'),list=$('trendServices');
  list.replaceChildren();
  ring.style.backgroundImage='';
  ring.querySelector('b').textContent=ring.querySelector('span').textContent='';
  if(total>0&&rest>=0){
    const segments=[];
    let offset=0;
    const share=n=>(100*n/total).toLocaleString('uk-UA',{maximumFractionDigits:1})+'%';
    const highlight=i=>{
      const [name,value,shade=5]=parts[i];
      ring.style.setProperty('--segment','var(--slice-'+shade+')');
      ring.querySelector('b').textContent=share(value);
      ring.querySelector('span').textContent=name;
      Array.from(list.children).forEach((li,k)=>li.firstChild.setAttribute('aria-pressed',String(i===k)));
    };
    parts.sort((a,b)=>b[1]-a[1]).forEach(([name,value,shade=5],i)=>{
      const color='var(--slice-'+shade+')';
      segments.push(color+' '+100*offset/total+'% '+100*(offset+value)/total+'%');
      offset+=value;
      const li=document.createElement('li'),button=document.createElement('button');
      li.style.setProperty('--segment',color);
      button.type='button';
      button.innerHTML='<span></span><strong></strong><progress aria-hidden="true"></progress>';
      button.querySelector('span').textContent=name+' · '+share(value);
      button.querySelector('strong').textContent=money(value);
      const bar=button.querySelector('progress');
      bar.max=total;bar.value=value;
      button.onclick=()=>highlight(i);
      li.append(button);list.append(li);
    });
    ring.style.backgroundImage='conic-gradient('+segments.join(',')+')';
    highlight(0);
  }
  return valid;
}
$('trendRange').addEventListener('click',event=>{
  const button=event.target.closest('[data-months]');
  if(!button||!chartState||viewOwner!==ownerKey())return;
  rangeMonths=Number(button.dataset.months);
  renderMonthChart(chartState);
});
const ownerKey=()=>JSON.stringify([sessionLogin,currentAddressId]);
const entry=id=>monthEntries.find(record=>String(record.id)===id);

function periodLabel(record){
  const duplicates=monthEntries.filter(item=>item.month===record.month);
  return nameMonth(record.month)+(duplicates.length>1?' · запис '+(duplicates.indexOf(record)+1):'');
}
function fillPeriodOptions(control,entries,value){
  control.replaceChildren(...entries.map(record=>new Option(periodLabel(record),String(record.id))));
  control.value=value;
  control.disabled=entries.length<1;
}
function selection(){
  return {current:entry(selectedId),previous:entry(baseId)};
}
function billFactors(row){
  const notes=[];
  if(row.usageFrom!=null&&row.usageTo!=null&&Math.abs(row.usageFrom-row.usageTo)>0.000001){
    const format=new Intl.NumberFormat('uk-UA',{maximumFractionDigits:3});
    notes.push('Споживання: '+format.format(row.usageFrom)+' → '+format.format(row.usageTo)+' '+row.unit);
  }
  if(row.tariffChanged)notes.push('Тариф змінився');
  if(row.modeChanged)notes.push('Змінився режим оплати світла');
  return notes;
}
const review=document.createElement('section');
review.className='analytics-forecast';
review.id='usageReview';
review.setAttribute('aria-labelledby','usageTitle');
review.innerHTML=`
  <h3 id="usageTitle">Розумна економія</h3>
  <p id="usagePeriod"></p>
  <div id="usageOutlook"></div>
  <fieldset id="usageChoices"><legend>Що хочете скоротити?</legend><div></div></fieldset>
  <div id="usageRates" role="group" aria-label="Зменшити споживання на">
    ${[5,10,15,20].map(rate=>'<button type="button" data-rate="'+rate+'">−'+rate+'%</button>').join('')}
  </div>
  <div id="usageResults" aria-live="polite"></div>
  <details class="forecast-guide"><summary>Як рахуємо економію</summary>
    <p>Зменшуємо споживання вибраних послуг на вибраний відсоток за тарифами цього місяця. Для світла зберігаємо пропорцію дня й ночі та враховуємо зимовий ліміт. Фіксовані платежі не змінюємо. Це сценарій, фактичний рахунок може відрізнятися.</p>
    <p>Звичний рівень — медіана останніх двох або трьох повних вимірів за попередні пів року. Виділяємо зростання від 35% і спад від 25%. Сезонність також впливає на споживання.</p>
  </details>`;
$('billComparisonCard').after(review);
const accuracy=document.createElement('p');
accuracy.id='forecastAccuracy';
$('forecastConfidence').after(accuracy);
let reduction=10;
const excluded=new Set();
let choicePeriod='';
function renderOutlook(current){
  const [year,m]=current.month.split('-').map(Number);
  const next=String(year+(m===12?1:0))+'-'+String(m%12+1).padStart(2,'0');
  const past=monthEntries.filter(r=>r.month===String(year-1)+'-'+current.month.slice(5));
  const unique=monthEntries.filter(r=>r.month===current.month).length===1;
  const bill=r=>r?.total!=null&&String(r.total).trim()!==''&&Number.isFinite(+r.total)&&+r.total>=0?Math.round(+r.total*100):null;
  const now=unique?bill(current):null;
  const prev=past.length===1?bill(past[0]):null;
  const prediction=KomunalkaModel.forecast(monthEntries,next);
  const grid=$('usageOutlook');
  grid.replaceChildren();
  function tile(label,value,note){
    const item=document.createElement('div');
    for(const [tag,text] of [['span',label],['b',value],['small',note]]){
      const part=document.createElement(tag);part.textContent=text;item.append(part);
    }
    grid.append(item);
  }
  if(now!==null){
    tile('Нараховано',money(now),nameMonth(current.month));
    if(prev!==null)tile('Зміна за рік',signed(now-prev),'Торік '+money(prev));
    if(prediction)tile('Прогноз · '+nameMonth(next),'≈ '+money(Math.round(prediction.predicted*100)),'За '+prediction.sampleMonths+' міс. історії');
  }
  return now;
}
function chooseServices(priced,period){
  if(choicePeriod!==period){excluded.clear();choicePeriod=period;}
  const group=$('usageChoices'),list=group.querySelector('div');
  group.hidden=!priced.length;
  const active=document.activeElement;
  const restore=list.contains(active)?active.value:null;
  list.replaceChildren();
  for(const r of priced){
    const label=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.value=r.id;box.checked=!excluded.has(r.id);
    label.append(box,r.label);list.append(label);
    if(restore===r.id)box.focus({preventScroll:true});
  }
}
$('usageChoices').onchange=e=>{
  if(ownerKey()!==viewOwner||!e.target.matches('input'))return;
  if(e.target.checked)excluded.delete(e.target.value);else excluded.add(e.target.value);
  renderUsage(selection().current);
};
const tips={
  water:'Перевірте, чи рухається лічильник, коли всі крани закриті.',
  hotWater:'Перевірте, чи не підтікає змішувач гарячої води.',
  gas:'Порівняйте з опалювальним сезоном торік і перевірте налаштування термостата.',
  electro:'Перевірте графік роботи бойлера, обігрівача й інших потужних приладів.'
};
function renderUsage(current){
  review.hidden=!current;
  if(!current){$('usageResults').replaceChildren();$('usageOutlook').replaceChildren();chooseServices([],'');return;}
  $('usagePeriod').textContent=nameMonth(current.month)+' · змініть місяць у порівнянні вище';
  const rows=KomunalkaInsights.serviceReview(monthEntries,current,reduction);
  const bill=renderOutlook(current);
  const eligible=rows.filter(r=>r.saving!==null);
  chooseServices(eligible,current.month);
  const priced=eligible.filter(r=>!excluded.has(r.id));
  $('usageRates').hidden=!eligible.length;
  for(const button of $('usageRates').children)button.setAttribute('aria-pressed',String(Number(button.dataset.rate)===reduction));
  const target=$('usageResults');
  if(!rows.length){
    target.textContent=monthEntries.filter(r=>r.month===current.month).length>1?
      'Є кілька рахунків за цей місяць. Перевірте дублікати в історії.':
      'Для аналізу потрібні попередні й поточні показники лічильника.';
    return;
  }
  const quantity=n=>n.toLocaleString('uk-UA',{maximumFractionDigits:3});
  const total=priced.reduce((sum,r)=>sum+r.saving,0);
  const best=priced.slice().sort((a,b)=>b.saving-a.saving)[0];
  const after=bill!==null&&total<=bill&&priced.length?amountBars('Нараховано',bill,'За сценарієм −'+reduction+'%',bill-total,'lower usage-after'):'';
  const summary=priced.length?`<div class="bill-total"><div>Можлива економія за місяць<p>Вибрані послуги · −${reduction}%</p></div><strong>${money(total)}</strong></div>`:eligible.length?'<p>Оберіть хоча б одну послугу для розрахунку.</p>':'';
  const goal=best?.saving>0?`<p class="usage-goal">Найбільша економія · ${best.label.toLowerCase()}. Ціль на місяць — ${quantity(best.value*(1-reduction/100))} ${best.unit} замість ${quantity(best.value)} ${best.unit}.</p>`:'';
  const alerts=rows.filter(r=>r.tone==='high'||r.tone==='low');
  const flags=alerts.length?'<div class="usage-alert">'+alerts.map(r=>'<p><b>'+r.label+' · '+(r.change>0?'+':'')+r.change+'%</b> від звичного рівня. '+(r.tone==='high'?tips[r.id]:'Звірте показники, якщо споживання не зменшувалося.')+'</p>').join('')+'</div>':'';
  target.innerHTML=summary+after+goal+flags+rows.map(r=>{
    const difference=r.change===null?'':(r.change>0?'+':'')+r.change+'%';
    const baseline=r.typical===null?'Замало попередніх вимірів':`Звично ${quantity(r.typical)} ${r.unit} за ${r.count} міс.`;
    const year=r.year===null?'':' · торік '+quantity(r.year)+' '+r.unit;
    const tip=r.id===best?.id&&r.tone==='normal'&&r.typical!==null&&r.saving>0?tips[r.id]:'';
    return `<article class="bill-line"><h4>${r.label} · ${quantity(r.value)} ${r.unit}</h4><strong data-tone="${r.tone}">${difference}</strong>
      <p class="bill-factors">${baseline}${year}</p>
      ${tip?'<p class="bill-factors">'+tip+'</p>':''}
       ${priced.includes(r)?'<p class="bill-factors">Економія · '+money(r.saving)+' за '+quantity(r.value*reduction/100)+' '+r.unit+'</p>':''}</article>`;
  }).join('')+(rows.some(r=>r.saving===null&&r.value>0)?'<p class="usage-note">Без підтвердженого тарифу послуга не входить у суму економії.</p>':'');
}
$('usageRates').onclick=event=>{
  const button=event.target.closest('button[data-rate]');
  if(!button||ownerKey()!==viewOwner)return;
  reduction=Number(button.dataset.rate);
  renderUsage(selection().current);
};
// Compare amounts on a shared zero-based scale, retaining exact amounts in text.
function amountBars(labelA,a,labelB,b,tone=''){
  const max=Math.max(1,a,b);
  const line=(label,value)=>`<div><span>${escapeHtml(label)}</span><b>${money(value)}</b></div><progress aria-hidden="true" max="${max}" value="${value}"></progress>`;
  return `<div class="amount-bars ${tone}">${line(labelA,a)}${line(labelB,b)}</div>`;
}
function renderComparison(){
  const target=$('billComparisonResult');
  const {current,previous}=selection();
  renderUsage(current);
  const bill=KomunalkaInsights.billComparison(previous,current);
  $('billExplainAI').hidden=isGuest||!bill;
  if(!bill){
    target.textContent=monthEntries.length<2?'Додайте записи за два місяці, щоб побачити різницю.':'Виберіть два різні місяці зі збереженими сумами.';
    return;
  }
  const status=bill.delta===0?'Сума без змін':bill.delta>0?'Нараховано більше':'Нараховано менше';
  const change=bill.before>0?Math.abs(bill.delta/bill.before)*100:0;
  const percent=change?' · '+(change<0.1?'менше 0,1':change.toLocaleString('uk-UA',{maximumFractionDigits:1}))+'%':'';
  const bars=amountBars(nameMonth(previous.month),bill.before,nameMonth(current.month),bill.after,bill.delta<0?'lower':bill.delta>0?'higher':'');
  const rows=bill.rows.map(row=>{
    const notes=billFactors(row);
    const items=row.items?.map(item=>`<li>${escapeHtml(item.name)} · ${item.from===0?'нове нарахування · ':item.to===0?'нарахування зникло · ':''}${signed(item.to-item.from)}</li>`).join('')||'';
    return `<article class="bill-line"><div><h4>${escapeHtml(row.label)}</h4><p>${money(row.from)} → ${money(row.to)}</p></div><strong>${signed(row.delta)}</strong>
      ${notes.length?`<p class="bill-factors">${notes.map(escapeHtml).join(' · ')}</p>`:''}${items?`<ul class="bill-factors">${items}</ul>`:''}</article>`;
  });
  target.innerHTML=`<div class="bill-total"><div><strong>${status}${percent}</strong></div><strong>${signed(bill.delta)}</strong></div>
    ${bars}<div class="bill-lines">${rows.join('')}${bill.residual?`<article class="bill-line"><div><h4>Різниця без розбивки</h4><p>У старих записах деталізація може бути неповною.</p></div><strong>${signed(bill.residual)}</strong></article>`:''}</div>`;
}
function renderPeriods(){
  const current=entry(selectedId)||monthEntries[0];
  selectedId=current?String(current.id):'';
  const alternatives=monthEntries.filter(record=>record.month!==current?.month);
  if(!alternatives.some(record=>String(record.id)===baseId)){
    const baseline=alternatives.find(record=>record.month<current.month)||alternatives[0];
    baseId=baseline?String(baseline.id):'';
  }
  fillPeriodOptions($('billSelectedPeriod'),monthEntries,selectedId);
  fillPeriodOptions($('billBasePeriod'),alternatives,baseId);
  renderComparison();
}
function applyChartSelection(record){
  chartId=record?String(record.id):'';
  $('analyticsMonthDetail').hidden=!record;
  $('analyticsMonthTotal').textContent=record?pointLabel(record):'';
  for(const button of $('analyticsPlotButtons').children)button.setAttribute('aria-pressed',String(button.dataset.recordId===chartId));
  if(chartState)renderAnalyticsChart(...chartState);
}
function renderMonthChart(state){
  chartState=state;
  for(const b of [...$('trendStats').children,...$('usageMetrics').children])b.setAttribute('aria-pressed',String(b.dataset.metric===metric));
  $('analyticsChartCanvas').setAttribute('aria-label',metrics[metric]+' за місяцями'+(metric==='total'&&state[1]?'. Пунктир показує тренд.':''));
  const canvas=$('analyticsChartCanvas');
  if(!document.documentElement.classList.contains('quiet-ui')&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)canvas.animate?.([{opacity:.5,transform:'scaleY(.94)'},{opacity:1,transform:'scaleY(1)'}],{duration:240,easing:'ease-out'});
  plotted=rangeSummary();
  if(units[metric]&&plotted.length){
    const count=plotted.filter(r=>metricValue(r)!==null).length;
    $('trendCoverage').textContent+=' · '+metrics[metric]+' ('+units[metric]+') · '+count+' із '+plotted.length+' рахунків мають показники. Перерва в даних позначена рискою.';
  }
  for(const button of $('trendRange').children)button.setAttribute('aria-pressed',String(Number(button.dataset.months)===rangeMonths));
  const buttons=$('analyticsPlotButtons');
  buttons.replaceChildren(...plotted.map(record=>{
    const button=document.createElement('button');
    button.type='button';
    button.dataset.recordId=String(record.id);
    button.setAttribute('aria-label',pointLabel(record));
    button.addEventListener('click',()=>{
      selectedId=String(record.id);baseId='';
      renderPeriods();
      applyChartSelection(record);
    });
    return button;
  }));
  $('analyticsPlot').style.minWidth=plotted.length?String(60+plotted.length*44)+'px':'';
  const selected=plotted.find(record=>String(record.id)===chartId)||plotted.at(-1);
  applyChartSelection(selected);
  if($('analyticsChartCanvas').clientWidth > $('analyticsPlot').parentElement.clientWidth&&selected===plotted.at(-1)){
    const scroll=$('analyticsPlot').parentElement;
    scroll.scrollLeft=scroll.scrollWidth;
  }
}
$('billSelectedPeriod').addEventListener('change',event=>{
  selectedId=event.currentTarget.value;baseId='';renderPeriods();
  const record=entry(selectedId);
  if([...$('analyticsPlotButtons').children].some(button=>button.dataset.recordId===selectedId))applyChartSelection(record);
});
$('billBasePeriod').addEventListener('change',event=>{baseId=event.currentTarget.value;renderComparison();});
$('analyticsOpenHistory').addEventListener('click',()=>{
  const record=entry(chartId);
  if(!record||ownerKey()!==viewOwner||!saveDraft())return;
  $('searchRecords').value=record.month;
  switchTab('tabHistory');
  document.querySelector('#filterButtons [data-filter="all"]')?.click();
  const trigger=[...$('recordsList').querySelectorAll('[data-toggle-details]')].find(button=>button.dataset.toggleDetails===chartId);
  if(trigger){
    if(trigger.getAttribute('aria-expanded')==='false')trigger.click();
    requestAnimationFrame(()=>{trigger.scrollIntoView?.({block:'nearest',behavior:'instant'});trigger.focus({preventScroll:true});});
  }
});
$('billExplainAI').addEventListener('click',async event=>{
  const button=event.currentTarget;
  if(isGuest||ownerKey()!==viewOwner)return;
  const {current,previous}=selection(),bill=KomunalkaInsights.billComparison(previous,current);
  if(!bill||window.komunalkaAI?.isLoading)return;
  const owner=viewOwner,chosen=selectedId,baseline=baseId;
  button.disabled=true;
  try{
    const accepted=await showAppConfirm('AI-провайдер отримає тільки місяці, розраховані суми й узагальнені зміни за послугами. Адреса, примітки та історія чату не передаються.',{title:'Пояснити рахунок в AI?',confirmLabel:'Надіслати розбивку'});
    if(!accepted||owner!==ownerKey()||chosen!==selectedId||baseline!==baseId
        ||!$('tabAnalytics').classList.contains('tab-active')
        ||!records.includes(current)||!records.includes(previous))return;
    await loadOptionalModule('ai');
    if(owner!==ownerKey()||chosen!==selectedId||baseline!==baseId
        ||!$('tabAnalytics').classList.contains('tab-active')
        ||!records.includes(current)||!records.includes(previous))return;
    window.initAI();
    window.komunalkaAI.open();
    const context={
      month:current.month,previousMonth:previous.month,currency:'UAH',
      previousTotal:bill.before/100, currentTotal:bill.after/100, delta:bill.delta/100,
      services:bill.rows.map(row=>({service:row.label,previous:row.from===null?null:row.from/100,current:row.to===null?null:row.to/100,factors:billFactors(row)})),
      unexplainedDifference:bill.residual/100,
    };
    void window.komunalkaAI.sendMessage('Поясни рахунок за '+nameMonth(current.month),{billContext:JSON.stringify(context)});
  }catch{showToast('Не вдалося відкрити AI. Спробуйте ще раз.','⚠️');}
  finally{button.disabled=false;}
});
window.addEventListener('resize',()=>{
  if(chartState&&$('tabAnalytics').classList.contains('tab-active'))renderAnalyticsChart(...chartState);
});

const planCard=document.createElement('section');
planCard.className='analytics-forecast';
planCard.id='financialPlan';
planCard.hidden=true;
planCard.setAttribute('aria-labelledby','planHeading');
$('analyticsCard').firstElementChild.after(planCard);
let planOwner='',planYear='',planDirty=false;
function drawPlan(){
  if(isGuest||typeof addressPlan!=='function'){
    planCard.hidden=true;planCard.replaceChildren();planOwner='';planDirty=false;return;
  }
  const today=getMonthKey(),year=today.slice(0,4);
  if(planOwner!==ownerKey()){planOwner=ownerKey();planYear=year;planDirty=false;}
  if(planDirty)return;
  const plan=addressPlan(),summary=KomunalkaBudget.summary(plan,planYear,records,today);
  const outlook=KomunalkaBudget.outlook(plan,records,today);
  const custom=plan.years[planYear]?.months||{};
  const editable=canEditData();
  const years=[...new Set([String(Number(year)-1),year,String(Number(year)+1),...Object.keys(plan.years).filter(y=>/^\d{4}$/.test(y))])].sort();
  const input=(id,value,placeholder='0')=>`<input id="${id}" type="number" inputmode="decimal" step="0.01" min="0" max="999999999" value="${Number(value)||''}" placeholder="${Number(placeholder)||'0'}">`;
  const percent=summary.goal?Math.max(0,Math.min(100,summary.saved/summary.goal*100)):0;
  planCard.hidden=false;
  planCard.innerHTML=`
    <div class="plan-head"><h3 tabindex="-1" id="planHeading">Фінансовий план</h3>
      <select id="planYear" aria-label="Рік плану">${years.map(y=>'<option'+(y===planYear?' selected':'')+'>'+y+'</option>').join('')}</select></div>
    <p id="planHome"></p>
    <div class="plan-stats">
      <div>Заплановано · ${summary.covered}/12 міс.<strong>${summary.covered?money(summary.planned):'—'}</strong></div>
      <div>Нараховано · ${summary.count} міс.<strong>${summary.count?money(summary.spent):'—'}</strong></div>
    </div>
    ${summary.count?`<p class="plan-delta" data-over="${summary.saved<0}">${summary.saved<0?'Понад ліміти':'У межах лімітів залишилося'} · ${money(Math.abs(summary.saved))}</p>`:''}
    ${summary.goal?`<p>Річна ціль · ${money(summary.goal)} · ${Math.floor(percent)}%</p><progress aria-label="Виконання цілі економії" max="100" value="${percent}"></progress>
    <p>${summary.saved>=summary.goal?'Ціль досягнуто':summary.count?'До цілі ще '+money(summary.goal-summary.saved):'Очікуємо перший рахунок із лімітом'}</p>`:''}
    <p class="plan-note">Економія — різниця між лімітами й нарахуваннями за місяці з одним рахунком і бюджетом. Перевитрати зменшують результат.</p>
    ${outlook&&outlook.month.startsWith(planYear)?`<p class="plan-forecast" data-over="${outlook.excess>0}">Прогноз · ${nameMonth(outlook.month)} · ${money(outlook.expected)}<br>${outlook.excess>0?'Можливе перевищення на '+money(outlook.excess):'Запас у бюджеті · '+money(-outlook.excess)}</p>`:''}
    <form id="planForm">
      <fieldset ${editable?'':'disabled'}>
        <div class="plan-inputs">
          <label>Базовий ліміт, ₴/міс.${input('planBase',plan.base)}</label>
          <label>Ціль економії, ₴/рік${input('planGoal',summary.goal/100)}</label>
        </div>
        <p class="plan-note">Базовий ліміт діє для всіх років цієї адреси. Щоб задати інший ліміт на місяць, заповніть його поле нижче. Порожнє поле або 0 повертає базовий ліміт.</p>
        <details id="planMonths"><summary>План за місяцями · ${planYear}</summary>
          <div class="plan-row"><span>Місяць</span><span>Ліміт, ₴</span><span>Нараховано</span></div>
          ${summary.months.map((m,i)=>`<div class="plan-row">
          <label for="planM${i}">${new Date(m.month+'-01T12:00Z').toLocaleDateString('uk-UA',{month:'long',timeZone:'UTC'})}</label>
          ${input('planM'+i,custom[m.month],plan.base)}
          <span data-over="${m.delta!==null&&m.delta<0}">${m.duplicate?'Дублікати':m.actual===null?'—':money(m.actual)}</span></div>`).join('')}
        </details>
        ${editable?'<button type="submit" class="bill-action">Зберегти план</button><button type="button" id="cancelPlan" hidden>Скасувати зміни</button>':''}
      </fieldset>
      <p id="planStatus" role="status"></p>
    </form>`;
  $('planHome').textContent=currentAddressSnapshot().name;
  $('planYear').onchange=e=>{planYear=e.target.value;drawPlan();};
  const form=$('planForm');
  if($('cancelPlan'))$('cancelPlan').onclick=()=>{planDirty=false;drawPlan();};
  form.oninput=()=>{
    $('cancelPlan').hidden=false;
    planDirty=true;
    $('planYear').disabled=true;
    $('planStatus').textContent='Є незбережені зміни. Збережіть план перед зміною року.';
    for(let i=0;i<12;i++)$('planM'+i).placeholder=$('planBase').value||'0';
  };
  form.onsubmit=event=>{
    event.preventDefault();
    if(planOwner!==ownerKey()||!requireEdit()||!form.reportValidity())return;
    if(!KomunalkaData.equal(plan,addressPlan())){
      $('planStatus').textContent='План змінився під час редагування. Скасуйте зміни й перевірте оновлені ліміти.';
      $('cancelPlan').hidden=false;
      return;
    }
    const base=Number($('planBase').value),goal=Number($('planGoal').value),months={};
    summary.months.forEach(({month},i)=>{
      const value=Number($('planM'+i).value);
      if(value>0)months[month]=value;
    });
    const next=KomunalkaBudget.write(activeSettings,currentAddressId,base,planYear,goal,months);
    const total=KomunalkaBudget.summary(KomunalkaBudget.read(next,currentAddressId),planYear,records,getMonthKey()).planned;
    if(Math.round(goal*100)>total){$('planStatus').textContent='Ціль перевищує річний бюджет. Зменште ціль або уточніть ліміти.';return;}
    const previous=activeSettings;
    activeSettings=next;
    syncCurrentAddress();
    if(!saveToLocal()){activeSettings=previous;$('planStatus').textContent='Не вдалося зберегти план. Спробуйте ще раз.';return;}
    setSyncState('pending');void flushSync();
    $('budgetInput').value=base||'';
    planDirty=false;
    drawPlan();
    renderBudgetProgress(records.find(r=>r.month===getMonthKey()));
    $('planStatus').textContent='План збережено на пристрої.';
  };
}
function openPlan(){
  if(!$('tabAnalytics').classList.contains('tab-active')||planCard.hidden)return;
  if(!planDirty){
    const outlook=KomunalkaBudget.outlook(addressPlan(),records,getMonthKey());
    planYear=(outlook?.excess>0?outlook.month:getMonthKey()).slice(0,4);
    drawPlan();
  }
  $('planHeading').focus({preventScroll:true});planCard.scrollIntoView?.({block:'start'});
}
function renderAnalytics(comparisonPair) {
  drawPlan();
  const owner=ownerKey();
  if(owner!==viewOwner){reduction=10;excluded.clear();choicePeriod='';viewOwner=owner;selectedId=baseId=chartId='';rangeMonths=6;metric='total';}
  monthEntries=periodEntries();
  if(comparisonPair&&entry(comparisonPair.current)&&entry(comparisonPair.previous)){
    selectedId=comparisonPair.current;
    baseId=comparisonPair.previous;
    chartId=selectedId;
  }
  renderPeriods();
  const sf = new SmartForecast(records);
  const now = new Date();
  const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2,'0')}`;
  const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2,'0')}`;

  const prediction = sf.predict(nextMonth);
  $('forecastPeriod').textContent = nextDate.toLocaleDateString('uk-UA',{month:'long',year:'numeric'});
  $('forecastValue').hidden = !prediction;
  $('forecastValue').textContent = prediction ? `≈ ${Math.round(prediction.predicted).toLocaleString('uk-UA')} ₴` : '';
  const delta=$('forecastDelta'),last=monthEntries.find(r=>r.month<nextMonth);
  delta.hidden=true;delta.textContent='';
  $('forecastBars').replaceChildren();
  if(prediction&&last&&monthEntries.filter(r=>r.month===last.month).length===1&&Number.isFinite(last.total)){
    const difference=Math.round(prediction.predicted*100)-Math.round(last.total*100);
    $('forecastBars').innerHTML=amountBars(nameMonth(last.month),Math.round(last.total*100),'Прогноз · '+nameMonth(nextMonth),Math.round(prediction.predicted*100));
    delta.hidden=false;
    delta.textContent=(difference?signed(difference):'Без змін')+' проти останнього рахунку · '+nameMonth(last.month);
  }
  $('forecastConfidence').textContent = prediction
    ? `Оцінка за ${prediction.sampleMonths} міс. історії`
    : 'Для прогнозу потрібно щонайменше 3 місяці з одним записом за кожен місяць.';
  $('forecastCard').querySelector('details').hidden = !prediction;

  const check=prediction&&KomunalkaInsights.forecastReview(monthEntries,nextMonth);
  accuracy.hidden=!prediction;
  accuracy.textContent=check?'Перевірено прогнозів на історичних даних — '+check.count+'. Середня абсолютна похибка — '+money(check.error)+'. Для кожного розрахунку взято лише давніші записи.':
    prediction?'Для перевірки точності потрібно ще кілька місяців історії.':'';

  // YoY порівняння
  const yoy = sf.compareYearOverYear(curMonth);
  if (yoy && $('yoyCard')) {
    $('yoyCard')?.classList.remove('hidden');
    const icon = yoy.change < 0 ? '📉' : '📈';
    const color = yoy.change < 0 ? 'text-green-500' : yoy.change > 5 ? 'text-red-500' : 'text-slate-500';
    if ($('yoyContent')) $('yoyContent').innerHTML = `
      <div class="flex justify-between items-center">
        <span class="text-xs font-bold text-slate-500">${icon} ${new Date(curMonth+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'})}</span>
        <span class="text-lg font-black">${fmt.format(yoy.current)} ₴</span>
      </div>
      <div class="flex justify-between items-center mt-2">
        <span class="text-xs font-bold text-slate-500">vs ${new Date((parseInt(curMonth.split('-')[0])-1)+'-'+curMonth.split('-')[1]+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'})}</span>
        <span class="text-lg font-black ${color}">${yoy.change > 0 ? '+' : ''}${yoy.change}%</span>
      </div>
    `;
  } else {
    $('yoyCard')?.classList.add('hidden');
  }

  // Аномалії
  const anomalies = sf.detectAnomalies();
  if (anomalies.length > 0 && $('anomaliesCard')) {
    $('anomaliesCard')?.classList.remove('hidden');
    if ($('anomaliesList')) $('anomaliesList').innerHTML = anomalies.map(a => `
      <div class="flex justify-between items-center p-2 bg-red-50 dark:bg-red-500/10 rounded-xl">
        <span class="text-xs font-bold text-slate-600">${new Date(a.month+'-01').toLocaleString('uk-UA',{month:'long',year:'numeric'})}</span>
        <span class="text-xs font-black text-red-500">${fmt.format(a.total)} ₴ (${a.reason})</span>
      </div>
    `).join('');
  } else {
    $('anomaliesCard')?.classList.add('hidden');
  }

  // Ковзне середнє
  const ma12 = sf.getMovingAverage(12);
  const ma3 = sf.getMovingAverage(3);
  if ($('movingAvgContent')) $('movingAvgContent').innerHTML = `
    <div class="flex justify-between"><span class="text-xs font-bold text-slate-500">Останні ${Math.min(records.length,12)} зап.</span><span class="text-sm font-black">${records.length?fmt.format(ma12)+' ₴':'—'}</span></div>
    <div class="flex justify-between mt-2"><span class="text-xs font-bold text-slate-500">Останні ${Math.min(records.length,3)} зап.</span><span class="text-sm font-black">${records.length?fmt.format(ma3)+' ₴':'—'}</span></div>
  `;

  // Графік з прогнозом
  renderMonthChart([curMonth,prediction,nextDate]);
}

function renderAnalyticsChart(curMonth, prediction, nextDate) {
  if (!$('analyticsChartCanvas')) return;
  const canvas = $('analyticsChartCanvas');
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const width = rect.width, height = rect.height;

  ctx.clearRect(0, 0, width, height);
  const visible = plotted;

  if (!visible.length) {
    ctx.fillStyle = '#8e8e93';
    ctx.font = '12px -apple-system';
    ctx.textAlign = 'center';
    ctx.fillText('Немає даних', width/2, height/2);
    return;
  }

  const padding = { top: 20, bottom: 25, left: 40, right: 20 };
  const chartW = width - padding.left - padding.right;
  const chartH = height - padding.top - padding.bottom;

  const values = visible.map(metricValue);
  const maxVal = Math.max(...values, 1);
  const barWidth = chartW / visible.length;
  const barPad = Math.max(barWidth * 0.15,(barWidth-62)/2);

  // Сітка
  const theme = getComputedStyle(canvas);
  ctx.strokeStyle = theme.getPropertyValue('--ui-line').trim();
  ctx.lineWidth = 0.5;
  for (let i = 0; i <= 3; i++) {
    const y = padding.top + (chartH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
  }

  // Стовпчики
  visible.forEach((r, i) => {
    const barH = values[i]>0?Math.max(2, (values[i] / maxVal) * chartH):0;
    const x = padding.left + i * barWidth + barPad;
    const y = padding.top + chartH - barH;
    const w = barWidth - barPad * 2;
    const color=theme.getPropertyValue(metric==='paid'?'--ui-success':metric==='due'?'--ui-warning':'--brand').trim();
    ctx.globalAlpha=String(r.id)===chartId?1:.38;

    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, w, barH, Math.min(9,barH/2,w/2)) : ctx.rect(x, y, w, barH);
    ctx.fillStyle = color;
    if(barH)ctx.fill();

    ctx.globalAlpha=1;
    // Мітка місяця
    ctx.fillStyle = theme.getPropertyValue('--ui-muted').trim();
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    const valueLabel = values[i]===null?'—':units[metric]?quantityLabel(values[i]):Math.round(values[i]).toLocaleString('uk-UA');
    if(ctx.measureText(valueLabel).width < barWidth-4)ctx.fillText(valueLabel,x+w/2,y-5);
    ctx.fillText(r.month.slice(5)+'.'+r.month.slice(2,4), x + w / 2, height - 8);
  });

  if (metric!=='total'||!prediction || visible.length<2) return;
  ctx.strokeStyle = theme.getPropertyValue('--brand').trim();
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  for (const [index, record] of visible.entries()) {
    if (record.month > curMonth) break;
    const [year, month] = record.month.split('-').map(Number);
    const monthsBefore = (nextDate.getFullYear() - year) * 12 + nextDate.getMonth() + 1 - month;
    const fitted = prediction.projection - prediction.trend * monthsBefore;
    const y = padding.top + chartH * (1 - Math.max(0, Math.min(1, fitted / maxVal)));
    const x = padding.left + (index + 0.5) * barWidth;
    if (index === 0) ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

}

function openSavings(){
  if(!$('tabAnalytics').classList.contains('tab-active'))return;
  if(!monthEntries.length){
    showToast('Додайте перший запис, щоб розрахувати економію.','ℹ️');
    return;
  }
  const period=monthEntries.find(r=>r.month===getMonthKey())||monthEntries[0];
  const picker=$('billSelectedPeriod');
  picker.value=String(period.id);
  picker.dispatchEvent(new Event('change'));
  const title=$('usageTitle');
  title.tabIndex=-1;
  review.scrollIntoView?.({block:'start',behavior:'instant'});
  title.focus({preventScroll:true});
}
function openComparison(current,previous){
  renderAnalytics({current:String(current),previous:String(previous)});
  const title=$('billComparisonTitle');
  requestAnimationFrame(()=>{
    if(!$('tabAnalytics').classList.contains('tab-active'))return;
    title.scrollIntoView?.({block:'start',behavior:'instant'});
    title.focus({preventScroll:true});
  });
}
window.KomunalkaAnalytics=Object.freeze({render:renderAnalytics,openComparison,openPlan,openSavings});
})();
