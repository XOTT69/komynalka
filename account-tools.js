(function(){
  'use strict';
  let pendingImport=null,sessionRequest=0;
  const open=dialog=>typeof dialog.showModal==='function'?dialog.showModal():dialog.setAttribute('open','');
  const close=dialog=>typeof dialog.close==='function'?dialog.close():dialog.removeAttribute('open');
  function importedState(){
    const local={addresses,currentAddressId,accountSettings:activeSettings};
    return KomunalkaData.merge(undefined,local,pendingImport.data);
  }
  $('importFileInput')?.addEventListener('change',async event=>{
    const file=event.target.files[0];event.target.value='';if(!file||!requireEdit())return;
    const owner=sessionLogin;
    try{
      if(file.size>5*1024*1024)throw new Error('Завеликий файл. Максимум 5 МБ.');
      const original=JSON.parse(await file.text()),data=normalizeImportData(original);if(!data||data.addresses.length>10)throw new Error('Непідтримуваний формат або більше 10 адрес.');
      if(owner!==sessionLogin)return;syncCurrentAddress();KomunalkaModel.validateSnapshot(data,accountSnapshot());KomunalkaModel.checkSize(data);pendingImport={owner,data,drafts:Array.isArray(original.localDrafts)?original.localDrafts:[]};
      const records=data.addresses.flatMap(address=>address.records||[]),merged=importedState();
      $('importPreviewSummary').textContent=`${data.addresses.length} адрес · ${records.length} записів · нараховано ${fmt.format(records.reduce((sum,r)=>sum+Math.round(r.total*100),0)/100)} ₴.`;
      $('importPreviewConflicts').textContent=merged.conflicts.length?`Є ${merged.conflicts.length} відмінностей у наявних даних. При об’єднанні зберігаємо ваші поточні значення; нові адреси й записи додаємо. Для повного відновлення копії оберіть заміну.`:'Нові дані можна додати без заміни наявних записів.';
      $('importStrategy').value='merge';open($('importPreviewDialog'));
    }catch(error){pendingImport=null;showToast(/^[A-Z_]+$/.test(error.message)?KomunalkaModel.message(error.message):error.message||'Не вдалося прочитати файл','⚠️');}
  });
  $('importPreviewCancel')?.addEventListener('click',()=>{pendingImport=null;close($('importPreviewDialog'));});
  $('importPreviewDialog')?.addEventListener('cancel',()=>{pendingImport=null;});
  $('importPreviewConfirm')?.addEventListener('click',async()=>{
    if(!pendingImport||pendingImport.owner!==sessionLogin||!canEditData())return;
    const owner=sessionLogin,button=$('importPreviewConfirm');button.disabled=true;
    try{
      syncCurrentAddress();const data=$('importStrategy').value==='replace'?pendingImport.data:importedState().value;
      if(data.addresses.length>10)throw new Error('Після об’єднання буде більше 10 адрес.');
      KomunalkaModel.validateSnapshot(data,accountSnapshot());KomunalkaModel.checkSize(data);
      if(!saveDraft()||!backupCurrentState(PRE_IMPORT_BACKUP_KEY))return;
      activeStore.stage(data);
      for(const draft of pendingImport.drafts){const match=typeof draft.key==='string'&&draft.key.match(/^([^:]+):(\d{4}-(?:0[1-9]|1[0-2]))$/);if(!match||!draft.value||typeof draft.value!=='object')continue;const address=decodeURIComponent(match[1]);if(data.addresses.some(item=>String(item.id)===address)&&!activeStore.draft(address,match[2]))activeStore.saveDraft(address,match[2],draft.value);}
      applySnapshot(data);addChangeLog('json_imported',{addresses:addresses.length,records:addresses.reduce((sum,a)=>sum+a.records.length,0)});
      close($('importPreviewDialog'));pendingImport=null;await syncToCloud();
      if(owner!==sessionLogin)return;showActionToast('Дані імпортовано','Відновити попередні',()=>{if(owner!==sessionLogin)return;if(restoreFromLocalBackup(PRE_IMPORT_BACKUP_KEY))showToast('Попередні дані відновлено');});
    }catch(error){showToast(/^[A-Z_]+$/.test(error.message)?KomunalkaModel.message(error.message):error.message||'Імпорт не завершено','⚠️');}finally{button.disabled=false;}
  });
  async function loadSessions(){
    const owner=sessionLogin,token=sessionToken,request=++sessionRequest,list=$('accountSessionsList');if(!list)return;
    const current=()=>owner===sessionLogin&&token===sessionToken&&request===sessionRequest&&!isGuest;
    $('revokeOtherSessionsBtn').disabled=true;
    list.textContent='Перевіряємо пристрої…';
    try{
      const response=await secureFetch('POST',{}, {action:'session_list'}),data=await response.json();if(!current())return;
      if(!response.ok||!data.success)throw new Error();
      list.innerHTML=(data.sessions||[]).map(item=>`<div class="session-row"><span><strong>${escapeHtml(item.current?'Цей пристрій':item.deviceName||'Інший пристрій')}</strong><small>Вхід ${escapeHtml(new Date(item.createdAt).toLocaleString('uk-UA'))} · до ${escapeHtml(new Date(item.expiresAt).toLocaleDateString('uk-UA'))}</small></span>${item.current?'<span class="session-current">Активний</span>':`<button type="button" data-session-revoke="${escapeAttr(item.id)}">Завершити</button>`}</div>`).join('')||'<p>Для входу через Google доступом також керує ваш Google-акаунт.</p>';
      $('revokeOtherSessionsBtn').disabled=!(data.sessions||[]).some(item=>!item.current)||!sessionToken;
    }catch{if(current())list.textContent='Не вдалося перевірити сесії. Натисніть «Оновити».';}
  }
  $('refreshSessionsBtn')?.addEventListener('click',loadSessions);
  async function revoke(button,id){
    const owner=sessionLogin,token=sessionToken,request=sessionRequest;
    const current=()=>owner===sessionLogin&&token===sessionToken&&request===sessionRequest&&!isGuest;
    if(!token||button.disabled)return;
    const question=id?'На вибраному пристрої потрібно буде ввійти знову.':'Інші пристрої втратять доступ. Поточна сесія залишиться.';
    if(!await showAppConfirm(question,{title:id?'Завершити сесію?':'Завершити інші сесії?',confirmLabel:'Завершити'})||!current())return;
    button.disabled=true;
    try{
      const response=await secureFetch('POST',{},id?{action:'session_revoke',id}:{action:'session_revoke_others'});
      if(!response.ok||!(await response.json()).success)throw new Error();
      if(!current())return;
      showToast(id?'Сесію завершено':'Інші сесії завершено');
      await loadSessions();
    }catch{
      if(current()){button.disabled=false;showToast('Не вдалося завершити сесію','⚠️');}
    }
  }
  $('accountSessionsList')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-session-revoke]');
    if(button?.dataset.sessionRevoke)void revoke(button,button.dataset.sessionRevoke);
  });
  $('revokeOtherSessionsBtn')?.addEventListener('click',event=>revoke(event.currentTarget));
  window.KomunalkaAccountTools=Object.freeze({loadSessions});
})();

for(const name of ['Rent','Energy']){
  const id=name.toLowerCase();
  $(id+'Open')?.addEventListener('click',async()=>{
    try{
      if(!window['Komunalka'+name])await import('./'+id+'.js');
      window['Komunalka'+name].open();
    }catch{showToast('Не вдалося відкрити розділ.','⚠️');}
  });
}
$('dashEnergy')?.addEventListener('click',()=>$('energyOpen').click());
$('dashSavings')?.addEventListener('click',async()=>{
  const owner=sessionLogin,address=currentAddressId;
  switchTab('tabAnalytics');
  try{await loadOptionalModule('analytics');}catch{return;}
  if(owner===sessionLogin&&address===currentAddressId)window.KomunalkaAnalytics.openSavings();
});
$('settingsSearch')?.addEventListener('input',()=>import('./settings-search.js').then(m=>m.search()));
import('./settings-search.js').then(m=>m.appearance()).catch(()=>{});
if(location.hash==='#register')document.getElementById('authModeRegister')?.click();
