'use strict';

// The production history card: all persisted text is untrusted.
function createRecordCard(rec) {
  const card = document.createElement('div');
  const recPaid = isRecordPaid(rec), paymentStatus = getPaymentStatus(rec), paidAmount = getPaidAmount(rec), outstanding = getOutstandingAmount(rec);
  const paymentDateLabel=formatPaymentDate(rec.paymentDate),paymentReference=String(rec.paymentReference||'').trim().slice(0,120);
  card.className = `premium-card swipe-card p-5 relative overflow-hidden cursor-pointer select-none ${recPaid ? '' : 'ring-1 ring-orange-400/20'}`;
  const dStr = new Date(rec.month+'-01T12:00:00Z').toLocaleString('uk-UA',{month:'long',timeZone:'UTC'});
  const [rY, rM] = rec.month.split('-');

  // Рахуємо лише активні послуги
  const showW  = (rec._filled?.water    || rec.waterCost > 0);
  const showHW = (rec._filled?.hotWater || rec.hotWaterCost > 0);
  const showE  = (rec._filled?.electro  || rec.electroCost > 0);
  const showG  = (rec._filled?.gas      || rec.gasCost > 0);
  const showC  = rec.customCost > 0;

  const filled=[showW,showHW,showE,showG,showC].filter(Boolean).length;
  const expected=[prefs.showWater,prefs.showHotWater,prefs.showElectro,prefs.showGas,activeCustomServices().length].filter(Boolean).length;
  const partialBadge=filled&&filled<expected?'<span>Не всі послуги</span>':'';
  const yearAgo=(Number(rY)-1)+'-'+rM;
  const prior=records.filter(r=>r.month===yearAgo);
  const percent=prior.length===1&&prior[0].total>0&&rec.total>0?Math.round((rec.total/prior[0].total-1)*100):0;
  const yoy=percent?`<span>За рік ${percent>0?'+':''}${percent}%</span>`:'';

  // Доля тільки активних
  const costs=[rec.waterCost,rec.hotWaterCost,rec.electroCost,rec.gasCost,rec.customCost].map(n=>Math.max(0,Number(n)||0));
  const activeTotal=costs.reduce((a,b)=>a+b,0);
  const [pW,pHW,pE,pG]=costs.map(n=>activeTotal?n/activeTotal*100:0);
  const conic = `conic-gradient(#3b82f6 0% ${pW}%,#ef4444 ${pW}% ${pW+pHW}%,#eab308 ${pW+pHW}% ${pW+pHW+pE}%,#f97316 ${pW+pHW+pE}% ${pW+pHW+pE+pG}%,#a855f7 ${pW+pHW+pE+pG}% 100%)`;
  const recId = rec.id;
  card.dataset.providerRecordMonth=rec.month;
  const mailServices=isGuest?[]:providerMailServices({...currentAddressSnapshot(),records:[rec]},rec.month,rec.id);

  // Перевірка зміни тарифу
  let tariffChangedBadge = '';
  if (rec.tariffSnapshot) {
    const changed = [];
    if (showW  && Math.abs((rec.tariffSnapshot.water||0)      - tariffs.water)       > 0.001) changed.push('💧');
    if (showHW && Math.abs((rec.tariffSnapshot.hotWater||0)   - tariffs.hotWater)    > 0.001) changed.push('🌡️');
    if (showE  && Math.abs((rec.tariffSnapshot.electroBase||0)- tariffs.electroBase) > 0.001) changed.push('⚡');
    if (showG  && Math.abs((rec.tariffSnapshot.gas||0)        - tariffs.gas)         > 0.001) changed.push('🔥');
    if (changed.length) tariffChangedBadge = `<span class="text-[9px] font-bold text-violet-600 bg-violet-50 dark:bg-violet-500/10 px-2 py-0.5 rounded-md ml-1" title="Тариф змінився з часу запису">⚠️ тариф ${changed.join('')}</span>`;
  }

  card.innerHTML = `
    <div class="record-summary flex justify-between items-center relative z-10" data-toggle-details="${escapeAttr(recId)}" role="button" tabindex="0" aria-expanded="false">
      <div>
        <h4 class="font-bold text-xl capitalize text-slate-900 dark:text-white mb-1.5">${escapeHtml(dStr)} <small>${escapeHtml(rY)}</small></h4>
        <div class="record-tags">
          <span data-payment="${paymentStatus}">${getPaymentLabel(rec)}</span>
          ${partialBadge}${yoy}${tariffChangedBadge}
        </div>
      </div>
      <div class="flex items-center gap-3">
        <div class="record-amount"><span class="font-black text-2xl text-slate-900 dark:text-white">${fmt.format(rec.total)} ₴</span><small class="record-balance">${recPaid?'Сплачено':'Залишок '+fmt.format(outstanding)+' ₴'}</small></div>
        <div class="w-8 h-8 flex items-center justify-center bg-slate-50 dark:bg-white/5 rounded-full text-slate-400"><i class="chevron-icon fa-solid fa-chevron-down transition-transform duration-300"></i></div>
      </div>
    </div>
  ${mailServices.length?`<div class="history-mail-actions">${mailServices.map(service=>`<button type="button" data-history-mail="${escapeAttr(service.id)}"><i class="fa-solid fa-envelope" aria-hidden="true"></i> Лист · ${escapeHtml(service.label)}</button>`).join('')}</div>`:''}
    <div class="details-panel hidden">
      <div class="record-compare"><button type="button" data-compare>Порівняти місяці</button></div>
      <div class="border-t border-slate-100 dark:border-white/5 pt-5 mt-5">
        ${rec.total > 0 ? `<div class="flex items-center gap-4 bg-slate-50 dark:bg-black/50 p-4 rounded-2xl border border-slate-100 dark:border-white/5 mb-5"><div class="w-14 h-14 rounded-full shrink-0 shadow-sm border border-slate-200 dark:border-white/10" style="background:${conic}"></div><div class="flex flex-col gap-1 text-[10px] font-bold text-slate-500 w-full">${pW>0?`<div class="flex justify-between"><span>💧 Вода</span><span>${Math.round(pW)}%</span></div>`:''}${pHW>0?`<div class="flex justify-between"><span>🌡️ Гаряча вода</span><span>${Math.round(pHW)}%</span></div>`:''}${pE>0?`<div class="flex justify-between"><span>⚡ Світло</span><span>${Math.round(pE)}%</span></div>`:''}${pG>0?`<div class="flex justify-between"><span>🔥 Газ</span><span>${Math.round(pG)}%</span></div>`:''}${(100-pW-pHW-pE-pG)>1?`<div class="flex justify-between"><span>📦 Інше</span><span>${Math.round(100-pW-pHW-pE-pG)}%</span></div>`:''}</div></div>` : ''}
        <div class="space-y-3">
          ${Object.keys(rec._meterEvents||{}).length?'<p class="meter-replacement-note">У цьому місяці враховано заміну лічильника: споживання до й після заміни.</p>':''}${showW ? `<div class="flex justify-between"><span class="font-bold">💧 Вода</span><span class="font-black">${fmt.format(rec.waterCost)} ₴</span></div><div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl"><span>${escapeHtml(rec.wPrev)}→${escapeHtml(rec.wCur)}</span><span class="text-blue-500">+${recordUsage(rec,'wPrev','wCur')} м³</span></div>` : ''}
          ${showHW ? `<div class="flex justify-between"><span class="font-bold">🌡️ Гаряча вода</span><span class="font-black">${fmt.format(rec.hotWaterCost)} ₴</span></div><div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl"><span>${escapeHtml(rec.hwPrev)}→${escapeHtml(rec.hwCur)}</span><span class="text-red-500">+${recordUsage(rec,'hwPrev','hwCur')} м³</span></div>` : ''}
          ${showE ? `<div class="flex justify-between"><span class="font-bold">⚡ Світло</span><span class="font-black">${fmt.format(rec.electroCost)} ₴</span></div><div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl"><span>Д:${escapeHtml(rec.dPrev)}→${escapeHtml(rec.dCur)}</span><span class="text-yellow-600">+${recordUsage(rec,'dPrev','dCur')}</span></div>${(rec.nCur||rec.nPrev)?`<div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl mt-1"><span>Н:${escapeHtml(rec.nPrev)}→${escapeHtml(rec.nCur)}</span><span class="text-indigo-500">+${recordUsage(rec,'nPrev','nCur')}</span></div>`:''}` : ''}
          ${showG ? `<div class="flex justify-between"><span class="font-bold">🔥 Газ</span><span class="font-black">${fmt.format(rec.gasCost)} ₴</span></div><div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl"><span>${escapeHtml(rec.gPrev)}→${escapeHtml(rec.gCur)}</span><span class="text-orange-500">+${recordUsage(rec,'gPrev','gCur')} м³</span></div>` : ''}
          ${showC ? `<div class="flex justify-between"><span class="font-bold">📦 Інше</span><span class="font-black">${fmt.format(rec.customCost)} ₴</span></div>${rec.customData ? Object.values(rec.customData).filter(s=>s.val>0).map(s=>`<div class="flex justify-between text-[11px] font-bold text-slate-500 bg-slate-50 dark:bg-black/50 px-3 py-2 rounded-xl"><span>${escapeHtml(s.name)}</span><span class="text-purple-500">${fmt.format(s.val)} ₴</span></div>`).join('') : ''}` : ''}
          ${paymentStatus === 'partial' ? `<div class="flex justify-between text-[11px] font-bold text-yellow-700 dark:text-yellow-300 bg-yellow-50 dark:bg-yellow-500/10 px-3 py-2 rounded-xl"><span>💳 Сплачено частково</span><span>${fmt.format(paidAmount)} ₴ / борг ${fmt.format(outstanding)} ₴</span></div>` : ''}
          ${paymentStatus !== 'charged' && (paymentDateLabel || paymentReference) ? `<div class="payment-history-meta"><i class="fa-solid fa-receipt" aria-hidden="true"></i><div><strong>Підтвердження оплати</strong>${paymentDateLabel?`<span>${escapeHtml(paymentDateLabel)}</span>`:''}${paymentReference?`<span>${escapeHtml(paymentReference)}</span>`:''}</div></div>` : ''}
          ${rec.note ? `<div class="mt-3 p-3 bg-slate-50 dark:bg-black/50 rounded-xl text-xs text-slate-500 italic"><i class="fa-solid fa-sticky-note mr-1"></i>${escapeHtml(rec.note)}</div>` : ''}
        </div>
      </div>

      ${canEditData()&&outstanding>0&&KomunalkaProviders.periodRecords(currentAddressSnapshot(),rec.month).length===1?`<button type="button" class="history-partial-action" data-history-partial>Внести суму оплати</button>`:''}
      <div class="flex gap-2.5 mt-4 pt-3 border-t border-slate-100 dark:border-white/5">
        <button type="button" class="rec-pay flex-1 py-3.5 rounded-2xl font-bold text-xs border active:scale-[0.96] transition-all ${recPaid ? 'bg-slate-50 dark:bg-[#2c2c2e] text-slate-500 border-slate-200 dark:border-white/10' : 'bg-gradient-to-r from-brand to-blue-600 text-white shadow-lg border-brand'}" data-rec-id="${escapeAttr(recId)}">${recPaid ? '↩ Нараховано' : '✓ Оплачено'}</button>
        <button type="button" aria-label="Поділитися записом" class="rec-share w-12 bg-blue-50 dark:bg-blue-500/10 rounded-2xl text-blue-500 active:scale-[0.90] transition-transform" data-rec-id="${escapeAttr(recId)}"><i class="fa-solid fa-share-nodes"></i></button>
        <button type="button" aria-label="Редагувати запис" class="rec-edit w-12 bg-slate-50 dark:bg-white/5 rounded-2xl text-slate-400 active:scale-[0.90] transition-transform" data-rec-id="${escapeAttr(recId)}"><i class="fa-solid fa-pen"></i></button>
        <button type="button" aria-label="Видалити запис" class="rec-del w-12 bg-red-50 dark:bg-red-500/10 rounded-2xl text-red-400 active:scale-[0.90] transition-transform" data-rec-id="${escapeAttr(recId)}"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;

  initSwipe(card, recId);
  card.querySelector('[data-toggle-details]')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click();}});

  card.addEventListener('click', (e) => {
    const toggleTarget = e.target.closest('[data-toggle-details]');
    if (toggleTarget) { const panel = card.querySelector('.details-panel'), chevron = card.querySelector('.chevron-icon'); if (panel) { panel.classList.toggle('hidden'); toggleTarget.setAttribute('aria-expanded',String(!panel.classList.contains('hidden'))); if (chevron) chevron.style.transform = panel.classList.contains('hidden') ? 'rotate(0deg)' : 'rotate(180deg)'; } return; }
    if(e.target.closest('[data-compare]')){
      import('./history-compare.js').then(m=>m.open(card,rec,records)).catch(()=>showToast('Не вдалося відкрити порівняння','⚠️'));
      return;
    }
    const emailButton=e.target.closest('[data-history-mail]');
    if(emailButton){openProviderEmail(emailButton.dataset.historyMail,rec.month,rec.id);return;}
    if(e.target.closest('[data-history-partial]')){
      if(!requireEdit())return;
      editRecordById(recId);
      $('paymentStatusInput')?.focus();
      return;
    }
    const payBtn = e.target.closest('.rec-pay');     if (payBtn)   { e.stopPropagation(); togglePaidById(recId); return; }
    const shareBtn = e.target.closest('.rec-share'); if (shareBtn) { e.stopPropagation(); shareRecordById(recId); return; }
    const editBtn = e.target.closest('.rec-edit');   if (editBtn)  { e.stopPropagation(); editRecordById(recId); return; }
    const delBtn = e.target.closest('.rec-del');     if (delBtn)   { e.stopPropagation(); requestRecordDeletion(recId); return; }
  });
  return card;
}

document.getElementById('searchRecords')?.addEventListener('focus',()=>{
  const years=[...new Set(records.map(r=>r.month.slice(0,4)))].sort().reverse();
  $('historyYears').replaceChildren(...years.map(y=>new Option(y,y)));
});
