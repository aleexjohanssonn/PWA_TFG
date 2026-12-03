/* Task-based UI. This variant never writes baseline or legacy browser records. */
(function () {
  'use strict';
  const Core = window.BatchCore;
  const I18n = window.TaskI18n;
  const Resumen = window.ResumenModule;
  const languageStorage={getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value)};
  I18n.init(languageStorage);
  // Modal dialogs make the header inert, so each has its own language controls.
  document.querySelectorAll('dialog').forEach(dialog=>{
    const controls=document.querySelector('header .language-switch').cloneNode(true);
    controls.classList.add('dialog-language'); dialog.prepend(controls);
  });
  I18n.capture(document);
  const t = I18n.t, f = I18n.fragment, h = I18n.markup, html = I18n.html;
  const errors = new Map();
  let offlineMessage='Los registros se guardan solo en este navegador.';
  let detailRecord=null, resultSale=null, storageIssue=null;
  const STORAGE_KEY = 'pwa_tfg_tasks_v1';
  const $ = id => document.getElementById(id);
  const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const money = cents => '$' + (cents / 100).toFixed(2);
  const quantity = qty => qty.toLocaleString(I18n.language, {maximumFractionDigits:6});
  const duration = seconds => { const h=Math.floor(seconds/3600), m=Math.floor(seconds%3600/60), rest=seconds%60; return [h?h+' h':'',m?m+' min':'',rest?rest+' s':''].filter(Boolean).join(' ') || '0 min'; };
  const date = iso => new Date(iso).toLocaleString(I18n.language, {year:'numeric', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'});
  let state = Core.empty(), snapshot = null, blocked = false, activeView = 'home', busy = false, productReturn = null, pendingCancel = null, editing = null, pendingEdit = null, toastTimer;
  let resumenPeriod = 'all', resumenMetric = 'hourly', resumenExpanded = false;
  const cleanForms = new Map();
  let returnToMonthly=false, monthlyReturnDraft=null;
  let cartPickerRequested=false, historyMonth="", historyLimit=5, extraMode=null, extraEditing=null, extraDue=null, pendingAction=null;
  let discardAction=null, purchaseChoice='', productionChoice='', productionSource=null, discardMessageKey='Puedes seguir editando o descartar estos cambios para continuar.';
  function records(kind) { return kind === 'batch' ? state.batches : kind === 'purchase' ? state.purchases : kind === 'expense' ? (state.expenses||[]) : state.sales; }
  function load() {
    try { snapshot = localStorage.getItem(STORAGE_KEY); state = snapshot === null ? Core.empty() : Core.validate(JSON.parse(snapshot)); }
    catch (error) {
      blocked = true; storageIssue={key:'No se pueden leer los datos. No se ha borrado nada. No registres operaciones hasta resolver el almacenamiento.',error}; $('storage-error').hidden = false;
      $('storage-error').textContent = t('No se pueden leer los datos. No se ha borrado nada. No registres operaciones hasta resolver el almacenamiento.');$('storage-recovery').hidden=false;
    }
  }
  function transact(command, input) {
    if (blocked) throw new Error(f('El almacenamiento no está disponible. No se ha cambiado nada.'));
    if (localStorage.getItem(STORAGE_KEY) !== snapshot) throw new Error(f('Los datos cambiaron en otra pestaña. Vuelve a abrir esta página antes de guardar.'));
    const change = Core.apply(state, command, input), nextSnapshot = JSON.stringify(change.state);
    try { if(!localStorage.getItem(STORAGE_KEY+'_before_v221'))localStorage.setItem(STORAGE_KEY+'_before_v221',snapshot||JSON.stringify(state));localStorage.setItem(STORAGE_KEY, nextSnapshot); }
    catch (_) { throw new Error(f('No se pudo guardar. Revisa el espacio o los permisos del navegador. No se ha cambiado nada.')); }
    snapshot = nextSnapshot; state = change.state; render(); return change.result;
  }
  function toast(message) {
    $('toast').textContent = message; $('toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5500);
  }
  function syncStickyOffset() {
    const h = document.querySelector('header')?.offsetHeight || 64;
    document.documentElement.style.setProperty('--resumen-sticky-top', h + 'px');
  }
  function renderSummary(force = false) {
    if (activeView !== 'summary' || !Resumen) return;
    const model = Resumen.computeResumenModel(state, Core, {periodDays:resumenPeriod, metric:resumenMetric, expanded:resumenExpanded});
    $('resumen-root').innerHTML = Resumen.renderResumenHTML(model, I18n, {periodDays:resumenPeriod, metric:resumenMetric, expanded:resumenExpanded});
  }
  function switchView(view) {
    if (!['home','inventory','production','purchase','cash','summary'].includes(view)) return;
    activeView = view;
    document.querySelectorAll('.view').forEach(el => { el.hidden = el.id !== 'view-' + view; });
    document.querySelectorAll('.navigation [data-view]').forEach(btn => {
      if (btn.dataset.view === view || (btn.dataset.view === 'home' && ['production','purchase'].includes(view))) btn.setAttribute('aria-current','page');
      else btn.removeAttribute('aria-current');
    });
    $('page-title').textContent = {home:f('Mi día de trabajo'),inventory:f('Mi inventario'),production:f('Registrar fabricación'),purchase:f('Registrar compra'),cash:f('Historial'),summary:f('Resumen')}[view];
    if (view === 'summary') { syncStickyOffset(); renderSummary(); }
    window.scrollTo({top:0,behavior:'instant'}); $('page-title').focus({preventScroll:true});
  }
  function options() {
    const selected = $('production-product').value;
    $('production-product').innerHTML = h('<option value="">Elige un producto</option>') + state.products.map(p => html`<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('');
    if (state.products.some(p => p.id === selected)) $('production-product').value = selected;
  }
  function renderProducts() {
    $('products-list').innerHTML = state.products.length ? state.products.map(p => {
      const qty = Core.stock(state,p.id);
      return html`<article class="item ${qty===0?'stock-empty':''}"><div class="item-fila product-head"><div><div class="item-nombre">${escape(p.name)}</div><div class="item-sub">Unidades listas para vender: ${quantity(qty)}</div></div></div><div class="item-acciones"><button class="btn btn-verde btn-sm" type="button" data-sell="${escape(p.id)}" ${!qty || blocked ? 'disabled' : ''}>Registrar venta</button><button class="btn-editar" type="button" data-produce="${escape(p.id)}">${t(Core.productionDraft(state,p.id)?.source==='production'?'Preparar otra fabricación':'Registrar fabricación')}</button></div></article>`;
    }).join('') : h('<div class="vacio"><p>Aún no has creado productos. Crea uno y registra su fabricación para añadir unidades.</p></div>');
    const ready = state.products.filter(p => Core.stock(state,p.id)>0);
    $('sale-options').innerHTML = ready.length ? ready.map(p => html`<button type="button" class="task-card" data-sell="${escape(p.id)}"><span><strong>${escape(p.name)}</strong><small>Unidades disponibles: ${quantity(Core.stock(state,p.id))}</small></span><span aria-hidden="true">→</span></button>`).join('') : h('<p>Aún no hay unidades disponibles. Registra una fabricación antes de añadir una venta.</p><button type="button" class="btn btn-verde" data-task="production">Registrar fabricación</button>');
  }
  function renderMaterials() {
    $('materials-list').innerHTML = state.materials.length ? state.materials.map(m => html`<article class="item ${m.qty===0?'stock-empty':''}"><div class="item-nombre">${escape(m.name)}</div><div class="item-sub">Disponible: ${quantity(m.qty)} ${escape(I18n.unitLabel(m.unit,m.qty))} · ${money(m.qty>0?m.valueCents/m.qty:0)} / ${escape(I18n.unitLabel(m.unit,1))}</div>${!m.qty?h('<span class="badge badge-agotado">Sin existencias</span>'):''}<div class="item-acciones"><button type="button" class="btn-editar" data-buy-again="${escape(m.id)}">Comprar de nuevo</button></div></article>`).join('') : h('<div class="vacio"><p>Aún no has registrado materiales. Añade una compra para empezar.</p></div>');
  }
  function title(e) {if(e.kind==='expense')return f('Gasto: ')+e.name+(e.dueDate?' · '+e.dueDate:''); if(e.source==='resale')return f('Compra para revender: ')+e.productName;  return e.kind === 'purchase' ? f('Compra: ')+state.materials.find(m=>m.id===e.materialId).name : (e.kind==='batch'?f('Fabricación: '):f('Venta: '))+e.productName; }
  function renderHistory() {
    const totals = Core.totals(state);
    const eventDate=e=>e.kind==='expense'?e.paidDate+'T12:00:00':e.createdAt;
    const all=[...state.purchases.map(p=>({...p,kind:'purchase'})),...state.batches.map(b=>({...b,kind:'batch'})),...state.sales.map(s=>({...s,kind:'sale'})),...(state.expenses||[]).map(e=>({...e,kind:'expense'}))].filter(e=>!e.cancelled).sort((a,b)=>eventDate(b).localeCompare(eventDate(a))||b.sequence-a.sequence);
    const chosenYear=$('history-year').value;
    $('history-year').innerHTML=h('<option value="">Todos los años</option>')+[...new Set(all.map(e=>eventDate(e).slice(0,4)))].sort().reverse().map(y=>`<option value="${y}">${y}</option>`).join('');$('history-year').value=chosenYear;
    const search=$('history-search').value.trim().toLocaleLowerCase(I18n.language),year=$('history-year').value,kind=$('history-kind').value;
    const matching=all.filter(e=>(!year||eventDate(e).startsWith(year))&&(!kind||(e.source==='resale'?'resale':e.kind)===kind)&&(title(e)+' '+(e.reference||'')).toLocaleLowerCase(I18n.language).includes(search));
    const months=[...new Set(matching.map(e=>eventDate(e).slice(0,7)))];
    if(historyMonth&&!months.includes(historyMonth))historyMonth='';
    $('history-months').innerHTML=html`<button type="button" data-history-month="" aria-pressed="${!historyMonth}">Todos los meses</button>`+months.map(key=>html`<button type="button" data-history-month="${key}" aria-pressed="${key===historyMonth}">${escape(new Date(key+'-15T12:00:00').toLocaleDateString(I18n.language,{month:'short',year:'numeric'}))}</button>`).join('');
    const entries=matching.filter(e=>!historyMonth||eventDate(e).startsWith(historyMonth));
    let month='';$('history-list').innerHTML=entries.length?entries.slice(0,historyLimit).map(e=>{
      const key=eventDate(e).slice(0,7),heading=key===month?'':`<h3 class="history-group">${escape(new Date(eventDate(e)).toLocaleDateString(I18n.language,{year:'numeric',month:'long'}))}</h3>`;month=key;
      const amount=e.kind==='expense'?e.paymentCents:e.kind==='purchase'?e.paymentCents:e.source==='resale'?e.purchaseCents:e.paymentCents;
      return heading+html`<article class="item ${e.kind==='sale'?'ingreso':e.kind==='batch'&&e.source!=='resale'?'receta':'gasto'}"><div class="item-fila"><div><div class="item-nombre">${escape(title(e))}</div><div class="item-sub">${escape(e.kind==='expense'?e.paidDate:date(e.createdAt))}${e.cancelled?f(' · ANULADO'):''}${e.editedAt?f(' · Editado'):''}${e.reference?' · '+escape(e.reference):''}</div></div><div class="item-monto">${e.kind==='batch'&&e.source!=='resale'?quantity(e.qty)+f(' uds.'):(e.kind==='sale'?'+':'−')+money(amount)}</div></div><div class="item-acciones"><button class="btn-editar" type="button" data-detail="${escape(e.id)}" data-kind="${e.kind}">Ver detalle${e.cancelled?'':f(' o editar')}</button></div></article>`;
    }).join(''):h('<div class="vacio"><p>No hay registros con esa búsqueda.</p></div>');
    $('history-more').hidden=entries.length<=historyLimit;
    const filtered=!!(year||kind||search||historyMonth);$('history-clear').hidden=!filtered;$('history-filter-state').hidden=!filtered;
    $('history-filter-state').textContent=filtered?t('Registros encontrados: {count}',{count:entries.length})+(historyMonth?' · '+historyMonth:year?' · '+year:'')+(kind?' · '+t($('history-kind').selectedOptions[0].textContent):''):'';
    renderExtras();
    $('home-cash').textContent=money(totals.cashCents);
    $('home-stock').textContent=quantity(state.products.reduce((sum,p)=>sum+Core.stock(state,p.id),0));
    $('start-guide').hidden = state.batches.some(b=>!b.cancelled);
    $('new-product-home').hidden = state.products.length>0;
  }
  function render() { options(); renderPurchaseOptions(); renderProducts(); renderMaterials(); renderHistory(); updateProductionSource(); I18n.applyStatic(document); updatePurchaseImpact();updateStorageHelp();window.refreshSelectControls?.(); renderSummary(); }
  function newProduct(origin) {
    productReturn=origin; $('product-form').reset(); $('product-error').textContent=''; $('product-dialog').showModal(); $('product-name').focus(); markClean('product-form');
  }
  function resetEditing() {
    editing=null;
    for (const prefix of ['purchase','production']) {
      $(prefix+'-form').reset(); $(prefix+'-error').textContent=''; $(prefix+'-edit-note').hidden=true; $(prefix+'-discard').hidden=true;
      $(prefix+'-heading').textContent=prefix==='purchase'?f('Registrar compra de material'):f('Registrar fabricación');
      $(prefix+'-form').querySelector('[type=submit]').textContent=prefix==='purchase'?f('Guardar compra'):f('Guardar fabricación');
    }
    for (const id of ['material-name','purchase-unit','production-product','new-product-production']) $(id).disabled=false;
    $('consumption-rows').replaceChildren(); $('consumption-rows').hidden=false; $('add-material').disabled=false;
    purchaseChoice=''; $('purchase-material').value=''; $('material-name-field').hidden=false; $('purchase-material-choice').hidden=false;
    $('purchase-paid').disabled=false;$('purchase-received').disabled=false;$('purchase-receipt-group').disabled=false;$('purchase-payment-group').disabled=false;$('purchase-arrival-field').hidden=true;
    $('purchase-reference-options').open=false;$('production-reference-options').open=false;
    productionChoice=''; productionSource=null; updateTimeField('production'); updateProductionSource();
    markClean('purchase-form'); markClean('production-form');
    $('sale-edit-note').hidden=true; $('sale-title').textContent=f('Registrar venta'); $('sale-form').querySelector('[type=submit]').textContent=f('Guardar venta');updatePurchaseImpact();
  }
  function formSnapshot(form) {
    return JSON.stringify([...form.querySelectorAll('input,select')].map(el=>[el.type,['checkbox','radio'].includes(el.type)?el.checked:el.id.endsWith('-minutes') && !el.value.trim() && !$(el.id.replace('-minutes','-time-unknown')).checked?'0':el.value]));
  }
  function markClean(id) { cleanForms.set(id,formSnapshot($(id))); }
  function formDirty(form) { return cleanForms.has(form.id) && formSnapshot(form)!==cleanForms.get(form.id); }
  function activeForm() { return ['purchase','production'].includes(activeView) ? activeView+'-form' : null; }
  function discardForm(id) {
    if (['purchase-form','production-form'].includes(id)) resetEditing();
    else { $(id).reset(); if(id==='cart-form') {$('cart-lines').replaceChildren();}  if(['sale-form','cart-form'].includes(id) && editing?.kind==='sale') editing=null; markClean(id); }
  }
  function guard(ids,action) {
    const dirty=ids.filter(id=>id && formDirty($(id)));
    if (!dirty.length) { action(); return; }
    discardMessageKey='Puedes seguir editando o descartar estos cambios para continuar.'; $('discard-description').textContent=t(discardMessageKey);
    discardAction=()=>{dirty.forEach(discardForm); action();};
    $('discard-dialog').showModal(); $('keep-draft').focus();
  }
  function startTask(task, productId, materialId) {
    guard([activeForm()],()=>{
      $('purchase-choice-dialog').close();$('sale-picker').close();
      if (task==='sell') { openCart(); return; }
      resetEditing(); switchView(task);
      if (productId) fillProductionDraft(productId);
      if (materialId) choosePurchaseMaterial(materialId);
      updateProductionSource(); markClean(task+'-form');
    });
  }
  function renderPurchaseOptions() {
    const selected=$('purchase-material').value;
    $('purchase-material').innerHTML=h('<option value="">Nuevo material</option>')+state.materials.map(m=>html`<option value="${escape(m.id)}">${escape(m.name)} (${escape(t(m.unit))})</option>`).join('');
    $('purchase-material').value=selected;
  }
  function choosePurchaseMaterial(id) {
    purchaseChoice=id; $('purchase-material').value=id;
    const material=state.materials.find(m=>m.id===id);
    $('material-name-field').hidden=!!material; $('material-name').disabled=!!material; $('purchase-unit').disabled=!!material;
    if(material) {
      $('material-name').value=material.name; $('purchase-unit').value=material.unit;
      const last=state.purchases.filter(p=>!p.cancelled&&p.materialId===id).sort((a,b)=>b.sequence-a.sequence)[0];
      $('purchase-qty').value=last?.qty??''; $('purchase-payment').value=last?(last.paymentCents/100).toFixed(2):'';
    } else { $('material-name').value=''; $('purchase-qty').value=''; $('purchase-payment').value=''; $('purchase-unit').value='kg'; }
    markClean('purchase-form');
  }
  function syncTime(prefix) {
    if($(prefix+'-time-unknown').checked)return;
    const h=Number($(prefix+'-hours').value||0),m=Number($(prefix+'-part-min').value||0);
    if(!Number.isInteger(h)||h<0||!Number.isInteger(m)||m<0||m>59)throw new Error(t('Revisa las horas y los minutos (0–59).'));
    $(prefix+'-minutes').value=h*60+m;
  }
  function updateTimeField(prefix) {
    const unknown=$(prefix+'-time-unknown').checked;
    $(prefix+'-minutes').disabled=unknown; $(prefix+'-minutes').required=false;
    const total=Number($(prefix+'-minutes').value||0); $(prefix+'-hours').value=Math.floor(total/60)||''; $(prefix+'-part-min').value=total%60||'';
    $(prefix+'-hours').disabled=unknown; $(prefix+'-part-min').disabled=unknown;
  }
  function readMaterials(container) {
    return [...$(container).children].map(el=>{
      const materialId=el.querySelector('select').value,qty=el.querySelector('input').value;
      if(!materialId || qty==='') throw new Error(t('Completa o quita cada fila de material.'));
      return {materialId,qty};
    });
  }
  function updateProductionSource() {
    $('production-suggestion').hidden=!!editing || !productionSource;
    $('production-suggestion').textContent=t(productionSource==='production'
      ? 'Datos de la última fabricación. Revisa el número de unidades, las cantidades de materiales y el tiempo. Cambiar las unidades no cambia los materiales ni el tiempo automáticamente.'
      : 'Materiales guardados para este producto. Revisa las cantidades y registra el tiempo de esta fabricación. Cambiar las unidades no cambia las otras cantidades automáticamente.');
  }
  function fillProductionDraft(id) {
    productionChoice=id; $('production-product').value=id;
    const draft=id?Core.productionDraft(state,id):null;
    productionSource=draft?.source||null;
    $('production-error').textContent=''; errors.delete('production-error');
    $('consumption-rows').replaceChildren();
    $('production-qty').value=draft?.qty??'';
    $('production-minutes').value=draft?.minutes??'';
    $('production-time-unknown').checked=draft ? !draft.timeKnown : false;
    $('no-materials').checked=draft?.noMaterials??false;
    $('consumption-rows').hidden=$('no-materials').checked; $('add-material').disabled=$('no-materials').checked;
    draft?.materials.forEach(c=>addMaterialRow(c));
    updateTimeField('production'); updateProductionSource(); markClean('production-form');
  }
  function updateMaterialAvailability(el) {
    const m=state.materials.find(m=>m.id===el.querySelector('select').value);
    let available=m?.qty||0;
    if(m && editing?.kind==='batch') available+=state.batches.find(b=>b.id===editing.id).consumptions.filter(c=>c.materialId===m.id).reduce((sum,c)=>sum+c.qty,0);
    el.querySelector('[data-availability]').textContent=m?t('Disponible para esta fabricación: {qty} {unit}',{qty:quantity(available),unit:I18n.unitLabel(m.unit,available)}):'';
  }
  function addMaterialRow(consumption=null) {
    const available = state.materials.filter(m=>m.qty>0 || consumption?.materialId===m.id || (editing?.kind==='batch' && state.batches.find(b=>b.id===editing.id).consumptions.some(c=>c.materialId===m.id)));
    if (!available.length) { toast(f('Registra una compra antes de añadir materiales.')); return; }
    const el=document.createElement('div'); el.className='material-row'; const id='consumption-'+crypto.randomUUID();
    el.innerHTML=html`<div class="campo material-select"><label for="${id}" data-row-label="Material">Material</label><select id="${id}" class="consumption-material"><option value="">Elige material</option>${available.map(m=>html`<option value="${escape(m.id)}">${escape(m.name)} (${escape(t(m.unit))})</option>`).join('')}</select></div><div class="campo material-quantity"><label for="${id}-qty" data-row-label="Cantidad">Cantidad</label><input id="${id}-qty" type="number" min="0.000001" step="any" inputmode="decimal"></div><button class="btn-peligro remove-row" type="button" aria-label="Quitar fila de material" data-row-remove="true">×</button><span class="field-help material-availability" data-availability></span>`;
    el.querySelector('button').addEventListener('click',()=>el.remove()); $('consumption-rows').appendChild(el);
    if (consumption) { el.querySelector('select').value=consumption.materialId; el.querySelector('input').value=consumption.qty; }
    else el.querySelector('select').focus();
    el.querySelector('select').addEventListener('change',()=>updateMaterialAvailability(el)); updateMaterialAvailability(el);
  }
  function cartExisting() { return editing?.kind==='sale' ? state.sales.find(s=>s.id===editing.id && s.items) : null; }
  function cartAvailability(id) { return Core.saleAvailability(state,id,cartExisting()?.id); }
  function renderCartOptions() {
    const selected=$('cart-product').value;
    const products=state.products.filter(p=>cartAvailability(p.id)>0);
    $('cart-product').innerHTML=h('<option value="">Elige un producto</option>')+products.map(p=>html`<option value="${escape(p.id)}">${escape(p.name)} (${quantity(cartAvailability(p.id))})</option>`).join('');
    $('cart-product').value=selected;
    $('cart-product').disabled=!products.length;
    $('cart-no-stock').hidden=!!products.length; $('cart-production').hidden=!!products.length;
  }
  function updateCartLanguage() {
    renderCartOptions();
    $('cart-title').textContent=t(cartExisting()?'Editar venta':'Registrar venta');
    $('cart-submit').textContent=t(cartExisting()?'Revisar cambios':'Guardar venta');
    for(const el of $('cart-lines').children) {
      for(const label of el.querySelectorAll('[data-cart-label]')) label.textContent=t(label.dataset.cartLabel);
      for(const button of el.querySelectorAll('[data-cart-aria]')) button.setAttribute('aria-label',t(button.dataset.cartAria));
      el.querySelector('.cart-qty').max=cartAvailability(el.dataset.productId);
      showCartStockLimit(el,el.dataset.stockLimit==='true');
      el.querySelector('.cart-availability').textContent=t('Unidades disponibles: {qty}',{qty:quantity(cartAvailability(el.dataset.productId))});
    }
    updateCartTotals();
  }
  function historicalCartTotal(items) {
    const previous=cartExisting();
    if(!previous || previous.paymentCents===previous.subtotalCents || items.length!==previous.items.length)return null;
    return items.every(item=>{const old=previous.items.find(old=>old.productId===item.productId);return old && Number(item.qty)===old.qty && item.unitPrice!=='' && Math.round(Number(item.unitPrice)*100)===old.unitPriceCents;})?previous.paymentCents:null;
  }
  function updateCartPicker() {
    const hasRows=$('cart-lines').children.length>0;
    if(!hasRows)cartPickerRequested=false;
    $('cart-product-field').hidden=hasRows&&!cartPickerRequested;
    $('cart-add-another').hidden=!hasRows||cartPickerRequested;
    $('cart-add-another').disabled=blocked||$('cart-product').disabled;
    $('cart-add-another').setAttribute('aria-expanded',String(cartPickerRequested));
  }
  function updateCartTotals() {
    const rows=[...$('cart-lines').children];
    updateCartPicker();
    $('cart-empty').hidden=!!rows.length; $('cart-submit').disabled=blocked||!rows.length;
    let sum=0,complete=!!rows.length;
    for(const el of rows) {
      const qty=Number(el.querySelector('.cart-qty').value),priceText=el.querySelector('.cart-price').value,price=Number(priceText);
      const valid=Number.isInteger(qty)&&qty>0&&priceText!==''&&Number.isFinite(price)&&price>=0;
      const gross=valid?qty*Math.round((price+Number.EPSILON)*100):0;
      el.querySelector('.cart-line-total').textContent=valid?money(gross):'—'; sum+=gross;complete=complete&&valid;
    }
    const historical=historicalCartTotal(rows.map(el=>({productId:el.dataset.productId,qty:el.querySelector('.cart-qty').value,unitPrice:el.querySelector('.cart-price').value})));
    $('cart-historical-total').hidden=historical===null;
    $('cart-payment').textContent=complete?money(historical??sum):'—';
  }
  function showCartStockLimit(el,show) {
    el.dataset.stockLimit=String(show);
    const message=el.querySelector('.cart-stock-error');message.hidden=!show;
    message.textContent=show?t('No quedan más unidades. Máximo disponible para esta venta: {qty}.',{qty:quantity(cartAvailability(el.dataset.productId))}):'';
  }
  function changeCartQuantity(el,value) {
    const input=el.querySelector('.cart-qty'),limit=cartAvailability(el.dataset.productId);
    input.max=limit;
    const exceeds=value!=='' && Number(value)>limit;
    input.value=exceeds?limit:value;
    showCartStockLimit(el,exceeds);updateCartTotals();
  }
  function addCartRow(id,existing=null) {
    const p=state.products.find(p=>p.id===id); if(!p)return;
    const same=[...$('cart-lines').children].find(el=>el.dataset.productId===id);
    if(same) {changeCartQuantity(same,Number(same.querySelector('.cart-qty').value||0)+1);return;}
    const el=document.createElement('article'),key='cart-'+crypto.randomUUID();
    el.className='cart-line';el.dataset.productId=id;
    el.innerHTML=html`<div class="section-heading"><h3>${escape(p.name)}</h3><button type="button" class="btn-peligro" data-cart-aria="Quitar producto" aria-label="Quitar producto">×</button></div><p class="field-help cart-availability"></p><div class="cart-fields"><div class="campo"><label for="${key}-qty" data-cart-label="Cantidad">Cantidad</label><div class="cart-stepper"><button type="button" data-cart-aria="Reducir cantidad" aria-label="Reducir cantidad">−</button><input id="${key}-qty" class="cart-qty" type="number" inputmode="numeric" min="1" step="1" required><button type="button" data-cart-aria="Aumentar cantidad" aria-label="Aumentar cantidad">+</button></div></div><div class="campo"><label for="${key}-price" data-cart-label="Precio por unidad ($)">Precio por unidad ($)</label><input id="${key}-price" class="cart-price" type="number" inputmode="decimal" min="0" step="0.01" required></div></div><div class="detail-row"><span data-cart-label="Importe de esta línea">Importe de esta línea</span><strong class="cart-line-total"></strong></div><p class="form-error cart-stock-error" role="alert" hidden></p>`;
    const price=existing?existing.unitPriceCents:Core.priceSuggestion(state,id);
    el.querySelector('.cart-qty').value=existing?.qty??1; el.querySelector('.cart-price').value=price===null?'':(price/100).toFixed(2);
    const buttons=el.querySelectorAll('button');
    buttons[0].addEventListener('click',()=>{el.remove();cartPickerRequested=false;updateCartTotals();($('cart-lines').children.length?$('cart-add-another'):$('cart-product')).focus();});
    buttons[1].addEventListener('click',()=>changeCartQuantity(el,Math.max(1,Number(el.querySelector('.cart-qty').value||1)-1)));
    buttons[2].addEventListener('click',()=>changeCartQuantity(el,Number(el.querySelector('.cart-qty').value||0)+1));
    el.addEventListener('input',event=>{if(event.target.classList.contains('cart-qty')) changeCartQuantity(el,event.target.value);else updateCartTotals();}); $('cart-lines').appendChild(el);updateCartLanguage();
  }
  function openCart(id=null,existing=null) {
    cartPickerRequested=false;
    $('sale-picker').close(); $('cart-form').reset(); $('cart-lines').replaceChildren(); $('cart-error').textContent=''; errors.delete('cart-error');
    editing=existing?{kind:'sale',id:existing.id}:null;
    if(existing) {
      existing.items.forEach(item=>addCartRow(item.productId,item));
      $('cart-minutes').value=existing.timeKnown===false?'':existing.sellingSeconds/60;
      $('cart-time-unknown').checked=existing.timeKnown===false;
    } else if(id) addCartRow(id);
    updateTimeField('cart'); updateCartLanguage(); markClean('cart-form');
    $('cart-dialog').showModal();($('cart-lines').children.length?$('cart-lines').querySelector('.cart-qty'):$('cart-product')).focus();
  }
  function cartDetails(sale) {
    if(!sale.items)return '';
    return h('<div class="cart-receipt">')+sale.items.map(item=>row(quantity(item.qty)+' × '+item.productName+(item.paymentCents===item.grossCents?' · '+money(item.unitPriceCents):''),money(item.paymentCents))).join('')+h('</div>');
  }
  function openSale(id, existing=null) {
    const p=state.products.find(p=>p.id===id); if (!p) return;
    $('sale-picker').close(); $('sale-form').reset(); $('sale-error').textContent=''; $('sale-product-id').value=id;
    $('sale-product-name').textContent=p.name; $('sale-available').textContent=t(existing?'Inventario actual, incluida esta venta: {qty}':'Unidades disponibles: {qty}',{qty:quantity(Core.stock(state,id)+(existing?existing.qty:0))});
    $('sale-qty').removeAttribute('max'); $('sale-qty').value=existing?existing.qty:1; $('sale-minutes').value=existing?existing.sellingSeconds/60:'';
    $('sale-time-unknown').checked=existing?.timeKnown===false; updateTimeField('sale');
    if (existing) $('sale-payment').value=(existing.paymentCents/100).toFixed(2);
    $('sale-edit-note').hidden=!existing; $('sale-title').textContent=existing?f('Editar venta'):f('Registrar venta');
    $('sale-form').querySelector('[type=submit]').textContent=existing?f('Revisar cambios'):f('Guardar venta');
    editing=existing?{kind:'sale',id:existing.id}:null; $('sale-dialog').showModal(); $('sale-qty').focus(); markClean('sale-form');
  }
  function row(label,value) { return html`<div class="detail-row"><span>${escape(label)}</span><strong translate="no" class="${/^\$-?[0-9.]+(?:\/h)?$/.test(String(value))?'numeric-value':''}">${escape(value)}</strong></div>`; }
  function saleDetails(sale) {
    const t=Core.saleTotals(sale,state);
    return row(f('Coste de los productos vendidos'),money(t.costCents))+row(f('Tiempo de fabricación asignado'),sale.allocations.every(a=>Core.productionTimeKnown(state.batches.find(b=>b.id===a.batchId)))?duration(t.productionSeconds):f('Tiempo incompleto'))+row(f('Tiempo adicional de venta'),sale.timeKnown===false?f('Sin tiempo registrado'):duration(sale.sellingSeconds))+row(f('Después del coste de los productos'),money(t.netCents))+row(f('Por hora, después del coste de los productos'),t.hourlyCents===null?f(t.timeComplete?'Sin duración registrada':'Tiempo incompleto'):money(t.hourlyCents)+'/h')+h('<p class="hint">No incluye alquiler, transporte, impuestos ni otros gastos. El tiempo asignado puede proceder de días anteriores; no es todo el trabajo de hoy.</p><details><summary>Origen de los productos vendidos</summary><p class="hint">Se utilizan primero las entradas de productos más antiguas con unidades disponibles.</p><ul>')+sale.allocations.map(a=>h('<li>')+quantity(a.qty)+' '+I18n.unitLabel('unidades',a.qty)+' · '+escape(date(state.batches.find(b=>b.id===a.batchId).createdAt))+' · '+money(a.costCents)+h('</li>')).join('')+h('</ul></details>');
  }
  function showSaleResult(sale) {
    resultSale=sale.id;
    $('result-title').textContent=f('Venta registrada');
    $('result-content').innerHTML=h('<div class="result-block"><h3>')+escape(sale.productName)+h('</h3>')+row(f('Total recibido'),money(sale.paymentCents))+row(f('Unidades vendidas'),quantity(sale.qty))+h('</div>')+cartDetails(sale)+(sale.items?sale.items.map(item=>row(item.productName+' · '+t('Unidades disponibles'),quantity(Core.stock(state,item.productId)))).join(''):row(f('Unidades disponibles'),quantity(Core.stock(state,sale.productId))))+h('<details><summary>Cómo se calculan estas cifras</summary>')+saleDetails(sale)+h('</details>');
    if (!$('result-dialog').open) $('result-dialog').showModal();
  }
  function showDetail(kind,id) {
    detailRecord={kind,id};
    const e=records(kind).find(e=>e.id===id); if (!e) return;
    if(kind==='expense'||e.source==='resale') {showExtraDetail(kind,e);return;}
    $('history-title').textContent=kind==='batch'?f('Fabricación'):kind==='purchase'?f('Compra de material'):f('Venta');
    const material=kind==='purchase'?state.materials.find(m=>m.id===e.materialId):null;
    let content=h('<h3>')+escape(material?material.name:e.productName)+h('</h3><p class="hint">')+escape(date(e.createdAt))+(e.cancelled?f(' · Anulado'):'')+h('</p>');
    if (kind==='batch') content+=row(f('Unidades fabricadas'),quantity(e.qty))+row(f('Unidades que quedan'),quantity(e.remainingQty))+row(f('Materiales utilizados'),money(e.costCents))+row(f('Tiempo total'),Core.productionTimeKnown(e)?duration(e.timeSeconds):f('Sin tiempo registrado'))+h('<ul>')+e.consumptions.map(c=>h('<li>')+escape(c.materialName)+': '+quantity(c.qty)+' '+escape(I18n.unitLabel(c.unit,c.qty))+h('</li>')).join('')+h('</ul>');
    else if (kind==='purchase') content+=row(f('Cantidad comprada'),quantity(e.qty)+' '+I18n.unitLabel(material.unit,e.qty))+row(f('Total pagado'),money(e.paymentCents));
    else content+=cartDetails(e)+row(f('Unidades vendidas'),quantity(e.qty))+row(f('Total recibido'),money(e.paymentCents))+saleDetails(e);
    const purchaseUsed = kind==='purchase' && e.status!=='pending' && state.batches.some(b=>!b.cancelled && b.consumptions.some(c=>c.materialId===e.materialId));
    if (purchaseUsed) content+=h('<p class="alerta-info">Este material ya se usó en una fabricación. La edición de esta compra está bloqueada para proteger los costes posteriores. Esta versión permite corregir las fabricaciones y ventas desde sus propios registros.</p>');
    else if (!e.cancelled) content=html`<div class="detail-actions"><button type="button" class="btn btn-azul" data-edit="${escape(e.id)}" data-kind="${kind}">Editar registro</button></div>`+content;
    if(e.reference)content+=row(t('Referencia'),e.reference);
    if(kind==='purchase'){content+=row(t('Entrega'),t(e.status==='pending'?'Pendiente de recibir':'Recibido'))+row(t('Importe de la compra'),money(e.costCents??e.paymentCents));if(e.expectedDate)content+=row(t('Entrega prevista'),e.expectedDate);}
    if(!e.cancelled && kind==='purchase' && !purchaseUsed) content+=html`<button type="button" class="btn-peligro" data-void-purchase="${e.id}">Eliminar registro</button>`;
    if (!e.cancelled && kind!=='purchase') content+=html`<details><summary>¿Registraste una operación que no ocurrió?</summary><button type="button" class="btn-peligro" data-cancel="${escape(e.id)}" data-kind="${kind}">Eliminar registro</button></details>`;
    if (e.revisions?.length) content+=h('<details><summary>Historial de cambios (')+e.revisions.length+h(')</summary><ol class="history-revisions">')+e.revisions.map(r=>h('<li>')+escape(date(r.changedAt))+f(' · Antes: ')+quantity(r.before.qty)+' '+(kind==='purchase'?escape(I18n.unitLabel(material.unit,r.before.qty)):I18n.unitLabel('unidades',r.before.qty))+(kind==='batch'?' · '+duration(r.before.timeSeconds)+f(' · materiales ')+money(r.before.costCents):' · '+money(r.before.paymentCents))+h('</li>')).join('')+h('</ol></details>');
    $('history-content').innerHTML=content; if (!$('history-dialog').open){$('history-dialog').showModal();$('history-title').tabIndex=-1;$('history-title').focus();}
  }
  function openEdit(kind,id) {
    const e=records(kind).find(e=>e.id===id); if (!e || e.cancelled) return;
    $('history-dialog').close(); resetEditing(); editing={kind,id};
    if(kind==='expense'||e.source==='resale'){openExtra(e.source==='resale'?'resale':'expense',e);return;}
    if (kind==='sale') { if(e.items) openCart(null,e); else openSale(e.productId,e); return; }
    const prefix=kind==='batch'?'production':'purchase'; switchView(prefix);
    $(prefix+'-heading').textContent=kind==='batch'?f('Editar fabricación'):f('Editar compra');
    $(prefix+'-edit-note').hidden=false; $(prefix+'-discard').hidden=false;
    $(prefix+'-form').querySelector('[type=submit]').textContent=f('Revisar cambios');
    if (kind==='purchase') {
      const m=state.materials.find(m=>m.id===e.materialId);
      $('material-name').value=m.name; $('material-name').disabled=true; $('purchase-unit').value=m.unit; $('purchase-unit').disabled=true;
      $('purchase-material-choice').hidden=true; $('material-name-field').hidden=false;
      $('purchase-qty').value=e.qty; $('purchase-payment').value=((e.costCents??e.paymentCents)/100).toFixed(2);
      $('purchase-received').checked=e.status!=='pending';$('purchase-pending').checked=e.status==='pending';$('purchase-paid').checked=e.paymentCents>0;$('purchase-unpaid').checked=!e.paymentCents;$('purchase-received').disabled=true;$('purchase-paid').disabled=true;$('purchase-receipt-group').disabled=true;$('purchase-payment-group').disabled=true;$('purchase-reference').value=e.reference||'';$('purchase-arrival').value=e.expectedDate||'';$('purchase-arrival-field').hidden=e.status!=='pending';$('purchase-reference-options').open=!!e.reference;
      $('purchase-edit-note').textContent=f('Corrige cantidad o importe. Si este material ya se usó en una fabricación, la corrección de la compra estará bloqueada en esta versión.');
    } else {
      const linked=state.sales.filter(s=>!s.cancelled && s.allocations.some(a=>a.batchId===id));
      $('production-product').value=e.productId; productionChoice=e.productId; productionSource=null; $('production-product').disabled=true; $('new-product-production').disabled=true;
      $('production-reference').value=e.reference||'';$('production-reference-options').open=!!e.reference;$('production-qty').value=e.qty; $('production-minutes').value=e.timeSeconds/60;
      $('production-time-unknown').checked=!Core.productionTimeKnown(e); updateTimeField('production');
      $('no-materials').checked=!e.consumptions.length; $('consumption-rows').hidden=!e.consumptions.length; $('add-material').disabled=!e.consumptions.length;
      e.consumptions.forEach(c=>addMaterialRow(c));
      $('production-edit-note').textContent=linked.length?f('Esta fabricación tiene ')+linked.length+(linked.length===1?f(' venta. No puedes'):f(' ventas. No puedes'))+f(' indicar menos unidades que las ya vendidas. Si cambias materiales o tiempo, se actualizarán sus costes y tiempos asignados.'):f('Corrige las unidades, los materiales o el tiempo sin borrar esta fabricación.');
    }
    markClean(prefix+'-form'); updateProductionSource();updatePurchaseImpact();
  }
  function reviewEdit(command,input) {
    const change=Core.apply(state,command,input), before=records(editing.kind).find(e=>e.id===input.id), after=change.result;
    let content=row(f('Cantidad'),quantity(before.qty)+' → '+quantity(after.qty));
    if (editing.kind==='batch') {
      content+=row(f('Tiempo total'),(Core.productionTimeKnown(before)?duration(before.timeSeconds):t('Sin tiempo registrado'))+' → '+(Core.productionTimeKnown(after)?duration(after.timeSeconds):t('Sin tiempo registrado')))+row(f('Coste de materiales'),money(before.costCents)+' → '+money(after.costCents));
      const affected=state.sales.filter(s=>!s.cancelled && s.allocations.some(a=>a.batchId===before.id));
      content+=h('<p>Se actualizarán las unidades disponibles y los materiales restantes.</p>');
      if (affected.length) content+=h('<p class="alerta-info">También se recalcularán el coste y el tiempo de fabricación asignados a ')+affected.length+(affected.length===1?h(' venta. El importe cobrado no cambia.</p>'):h(' ventas. Sus importes cobrados no cambian.</p>'));
      content+=h('<p class="hint">El material que se mantiene conserva su coste registrado. Si añades consumo, la parte adicional usa el valor del material disponible ahora. Otras fabricaciones conservan sus costes.</p>');
    } else content+=row(editing.kind==='sale'?f('Total recibido'):f('Total pagado'),money(before.paymentCents)+' → '+money(after.paymentCents));
    if (editing.kind==='sale') content+=row(f('Tiempo adicional'),(before.timeKnown===false?t('Sin tiempo registrado'):duration(before.sellingSeconds))+' → '+(after.timeKnown===false?t('Sin tiempo registrado'):duration(after.sellingSeconds)))+h('<p>Se actualizarán el saldo y las unidades disponibles. Las demás ventas no cambiarán.</p>');
    if(after.items) content+=h('<h3>Antes</h3>')+cartDetails(before)+h('<h3>Después</h3>')+cartDetails(after);
    content+=row(f('Saldo registrado'),money(Core.totals(state).cashCents)+' → '+money(Core.totals(change.state).cashCents));
    pendingEdit={command,input,snapshot,kind:editing.kind,origin:editing.kind==='sale'?'sale-dialog':null};
    $('edit-summary').innerHTML=content; $('edit-confirm-error').textContent='';
    // Keep the editing form underneath so Back/Escape returns without losing input.
    if (!$('edit-confirm').open) $('edit-confirm').showModal();
  }
  function submit(formId,errorId,action) {
    $(formId).addEventListener('submit',event=>{
      event.preventDefault(); if (busy) return;
      $(errorId).textContent=''; errors.delete(errorId); busy=true;
      const button=$(formId).querySelector('[type=submit]'); button.disabled=true;
      try { action(); }
      catch (error) { errors.set(errorId,error); $(errorId).textContent=I18n.errorText(error); $(errorId).setAttribute('tabindex','-1'); $(errorId).focus(); }
      finally { busy=false; button.disabled=blocked||(formId==='cart-form'&&!$('cart-lines').children.length); }
    });
  }
  function refreshLanguage() {
    const focused=document.activeElement;
    render();
    syncStickyOffset();
    $('page-title').textContent={home:f('Mi día de trabajo'),inventory:f('Mi inventario'),production:f('Registrar fabricación'),purchase:f('Registrar compra'),cash:f('Historial'),summary:f('Resumen')}[activeView];
    $('offline-status').textContent=t(offlineMessage);
    for (const prefix of ['purchase','production']) {
      const isEdit=editing?.kind===(prefix==='purchase'?'purchase':'batch');
      $(prefix+'-heading').textContent=isEdit?(prefix==='purchase'?t('Editar compra'):t('Editar fabricación')):(prefix==='purchase'?t('Registrar compra de material'):t('Registrar fabricación'));
      $(prefix+'-form').querySelector('[type=submit]').textContent=isEdit?t('Revisar cambios'):(prefix==='purchase'?t('Guardar compra'):t('Guardar fabricación'));
    }
    if (editing?.kind==='batch') {
      const linked=state.sales.filter(s=>!s.cancelled && s.allocations.some(a=>a.batchId===editing.id));
      $('production-edit-note').textContent=linked.length?f('Esta fabricación tiene ')+linked.length+f(linked.length===1?' venta. No puedes':' ventas. No puedes')+f(' indicar menos unidades que las ya vendidas. Si cambias materiales o tiempo, se actualizarán sus costes y tiempos asignados.'):t('Corrige las unidades, los materiales o el tiempo sin borrar esta fabricación.');
    }
    if (editing?.kind==='purchase') $('purchase-edit-note').textContent=t('Corrige cantidad o importe. Si este material ya se usó en una fabricación, la corrección de la compra estará bloqueada en esta versión.');
    // Change unit labels without replacing material rows or losing quantities.
    for (const select of document.querySelectorAll('.consumption-material')) {
      for (const option of select.options) {
        const material=state.materials.find(m=>m.id===option.value);
        option.textContent=material?material.name+' ('+t(material.unit)+')':t('Elige material');
      }
    }
    for (const el of $('consumption-rows').children) updateMaterialAvailability(el);
    for (const label of document.querySelectorAll('[data-row-label]')) label.textContent=t(label.dataset.rowLabel);
    for (const button of document.querySelectorAll('[data-row-remove]')) button.setAttribute('aria-label',t('Quitar fila de material'));
    if ($('sale-dialog').open) {
      const sale=editing?.kind==='sale'?state.sales.find(s=>s.id===editing.id):null;
      const id=$('sale-product-id').value;
      $('sale-title').textContent=sale?t('Editar venta'):t('Registrar venta');
      $('sale-form').querySelector('[type=submit]').textContent=sale?t('Revisar cambios'):t('Guardar venta');
      $('sale-available').textContent=t(sale?'Inventario actual, incluida esta venta: {qty}':'Unidades disponibles: {qty}',{qty:quantity(Core.stock(state,id)+(sale?sale.qty:0))});
    }
    if ($('cart-dialog').open) updateCartLanguage();
    if($('action-dialog').open){updateActionLabels();const walker=document.createTreeWalker($('action-content'),4);while(walker.nextNode()){const node=walker.currentNode;if(!node.parentElement.closest('[translate="no"]'))node.textContent=t(node.textContent);}}
    if(extraMode&&$('extra-dialog').open)updateExtraLabels();if($('hourly-help-dialog').open)renderHourlyExample();
    if ($('history-dialog').open && detailRecord) showDetail(detailRecord.kind,detailRecord.id);
    if ($('result-dialog').open && resultSale) showSaleResult(state.sales.find(s=>s.id===resultSale));
    if ($('edit-confirm').open && pendingEdit) reviewEdit(pendingEdit.command,pendingEdit.input);
    if ($('cancel-dialog').open && pendingCancel) $('cancel-description').textContent=t(pendingCancel.kind==='batch'?'Se devolverán los materiales y se retirarán las unidades. Si hay ventas activas, corrígelas primero.':'Las unidades volverán al inventario y el importe de esta venta se restará del saldo registrado.');
    for (const [id,error] of errors) if ($(id).textContent) $(id).textContent=I18n.errorText(error);
    if (storageIssue) $('storage-error').textContent=t(storageIssue.key);
    if($('discard-dialog').open) $('discard-description').textContent=t(discardMessageKey);
    $('toast').hidden=true;
    if (focused?.isConnected) focused.focus({preventScroll:true});
  }


  function updateStorageHelp(){const unreadable=blocked&&!!storageIssue?.error;$('data-recovery-warning').hidden=!unreadable;$('backup-export').textContent=t(unreadable?'Descargar registros originales':'Descargar copia de seguridad');}
  function openDuePayments() {const details=$('monthly-due-details');if(details){details.open=true;details.querySelector('summary').focus();details.scrollIntoView({block:'nearest'});}}
  function updatePurchaseImpact() {
    $('purchase-material-choice').hidden=editing?.kind==='purchase'||state.materials.length===0;
    $('purchase-first-material').hidden=state.materials.length>0||editing?.kind==='purchase';
    $('purchase-arrival-field').hidden=$('purchase-received').checked;
    $('purchase-impact').textContent=( $('purchase-received').checked?t('Inventario: se añade lo recibido.') :t('Inventario: no cambia hasta confirmar la entrega.'))+' '+($('purchase-paid').checked?t('Caja: se resta el pago confirmado.'):t('Caja: no cambia hasta confirmar el pago.'));
  }

  function renderExtraProductOptions(selected='') {$('extra-product').innerHTML=h('<option value="">Elige un producto</option>')+state.products.map(p=>html`<option value="${escape(p.id)}">${escape(p.name)}</option>`).join('');$('extra-product').value=selected;}
  function updateExtraLabels() {
    $('extra-title').textContent=t(extraMode==='resale'?'Compra de productos para revender':extraMode==='recurring'?'Nuevo gasto mensual':'Registrar un gasto');
    $('extra-intro').textContent=t(extraMode==='resale'?'Registra productos ya recibidos y pagados. No necesitas inventar una fabricación. El coste se asigna a las unidades vendidas; el tiempo de compra no está incluido.':extraMode==='recurring'?'Elige el primer vencimiento. Cada mes se pedirá confirmar el pago. Si ese día no existe, se utiliza el último día del mes.':'Registra un pago real, como alquiler o transporte. Reduce la caja, pero no se reparte automáticamente entre productos ni cambia la cifra por hora.');
    $('extra-date-label').textContent=t(extraMode==='recurring'?'Primer vencimiento':'Fecha de pago');
    $('extra-save').textContent=t(extraMode==='recurring'?'Guardar recordatorio':'Revisar');
    window.refreshSelectControls?.();
  }
  function openExtra(mode,existing=null,due=null) {
    guard([activeForm()],()=>{
      returnToMonthly=mode==='recurring'&&$('recurring-dialog').open;if(returnToMonthly)$('recurring-dialog').close();
      extraMode=mode;extraEditing=existing;extraDue=due;$('extra-form').reset();$('extra-error').textContent='';
      $('manage-monthly').hidden=returnToMonthly;
      $('extra-frequency-field').hidden=mode==='resale'||!!existing||!!due;$('extra-frequency').value=mode==='recurring'?'monthly':'once';
      renderExtraProductOptions(existing?.productId||'');$('extra-product').disabled=!!existing;$('extra-new-product').hidden=!!existing;
      $('extra-product-field').hidden=mode!=='resale';$('extra-qty-field').hidden=mode!=='resale';$('extra-reference-field').hidden=mode!=='resale';$('extra-name-field').hidden=mode==='resale';$('extra-date-field').hidden=mode==='resale';
      $('extra-name').value=existing?.name||due?.name||'';$('extra-payment').value=existing?((existing.purchaseCents??existing.paymentCents)/100).toFixed(2):due?(due.paymentCents/100).toFixed(2):'';$('extra-date').value=existing?.paidDate||Core.localDate();$('extra-qty').value=existing?.qty||'';$('extra-reference').value=existing?.reference||'';$('extra-reference-field').open=!!existing?.reference;
      updateExtraLabels();$('extra-dialog').showModal();$(due?'extra-payment':mode==='resale'?'extra-product':'extra-name').focus();markClean('extra-form');
    });
  }
  function isRemoval(command) {return ['cancelPurchase','cancelExpense','cancelProduction'].includes(command);}
  function updateActionLabels() {
    const removing=isRemoval(pendingAction?.command),button=$('action-form').querySelector('[type=submit]');
    $('action-title').textContent=t(removing?'Eliminar registro':'Confirmar registro');
    button.textContent=t(removing?'Sí, eliminar registro':'Confirmar');
    button.classList.toggle('btn-rojo',removing);button.classList.toggle('btn-verde',!removing);
    $('action-form').querySelector('[data-close]').textContent=t(removing?'Conservar registro':'Volver');
  }
  function confirmAction(command,input,content,done=null) {pendingAction={command,input,snapshot,done};updateActionLabels();$('action-content').innerHTML=content;$('action-error').textContent='';$('action-form').querySelector('[type=submit]').disabled=command==='restore'?false:blocked;$('action-dialog').showModal();$('action-title').tabIndex=-1;$('action-title').focus();}
  function renderExtras() {
    const due=Core.dueExpenses(state);$('home-due').innerHTML=due.length?html`<button type="button" class="btn btn-borde" data-view="cash">${t('Pagos mensuales por confirmar')}: ${due.length} →</button>`:'';const rules=(state.recurring||[]).filter(r=>!r.cancelled);
    const dueOpen=$('monthly-due-details')?.open;
    $('recurring-due').innerHTML=due.length?html`<details class="card due-card" id="monthly-due-details" ${dueOpen?'open':''}><summary>${t('Pagos mensuales por confirmar')}: ${due.length}</summary><p class="hint">No se han restado de la caja. Confirma solo los pagos realizados.</p>`+due.slice(0,12).map(d=>row(d.name+' · '+d.dueDate,money(d.paymentCents))+html`<button type="button" class="btn-editar" data-pay-due="${escape(d.ruleId)}" data-due-date="${d.dueDate}">Registrar pago</button> <button type="button" class="btn-editar" data-skip-due="${escape(d.ruleId)}" data-due-date="${d.dueDate}">Omitir este mes</button>`).join('')+(due.length>12?h('<p>Se muestran los 12 vencimientos más antiguos. Al resolverlos aparecerán los siguientes.</p>'):'')+h('</details>'):'';
    $('recurring-list').innerHTML=rules.map(r=>h('<article class="item">')+row(r.name,money(r.paymentCents))+row(t('Primer vencimiento'),r.startDate)+html`<button type="button" class="btn-peligro" data-stop-rule="${escape(r.id)}">Dejar de repetir</button></article>`).join('')||h('<p class="hint">No hay gastos mensuales activos.</p>');
    const orders=state.purchases.filter(p=>!p.cancelled&&(p.status==='pending'||p.paymentCents===0)),ordersOpen=$('pending-order-details')?.open;
    $('pending-orders').innerHTML=(orders.length?html`<details class="card order-queue" id="pending-order-details" ${ordersOpen?'open':''}><summary>${t('Compras por recibir o pagar')}: ${orders.length}</summary>`:'')+orders.map(p=>h('<article class="item order-card">')+row(state.materials.find(m=>m.id===p.materialId).name,quantity(p.qty))+row(t(p.status==='pending'?'Pendiente de recibir':'Recibido'),money(p.costCents??p.paymentCents))+(p.expectedDate?row(t('Entrega prevista'),p.expectedDate):'')+(p.status==='pending'?html`<button type="button" class="btn-editar" data-receive="${p.id}">Confirmar entrega completa</button>`:'')+(!p.paymentCents?html`<button type="button" class="btn-editar" data-pay-purchase="${p.id}">Confirmar pago completo</button>`:'')+html`<button type="button" class="btn-editar" data-detail="${p.id}" data-kind="purchase">Ver detalle o editar</button></article>`).join('')+(orders.length?h('</details>'):'');
  }
  function renderHourlyExample() {
    const period=Resumen.computeResumenModel(state,Core,{periodDays:resumenPeriod,metric:resumenMetric}).card2;
    $('hourly-live-example').innerHTML=period.empty?h('<p>Registra una venta para ver aquí un ejemplo con tus datos.</p>'):row(t('Periodo seleccionado'),resumenPeriod==='all'?t('Todo el tiempo'):t('Últimos {days} días',{days:resumenPeriod}))+row(t('Ventas registradas'),money(period.salesInCents))+row(t('Coste de los productos vendidos'),money(period.salesInCents-period.netCents))+row(t('Tiempo asignado a estas ventas'),period.timeState==='incomplete'?t('Tiempo incompleto'):duration(period.attributedSeconds))+row(t('Resultado por hora'),period.avgHourlyCents===null?'—':money(period.avgHourlyCents)+'/h')+h('<p>La caja puede ser negativa porque ya pagaste productos o materiales que todavía no has vendido. Esta cifra por hora solo usa las ventas realizadas y no demuestra que todo el negocio sea rentable.</p>');
  }
  function returnToHistory() {
    $('history-dialog').close(); detailRecord=null; switchView('cash');
  }
  function showExtraDetail(kind,e) {
    const resale=e.source==='resale';$('history-title').textContent=t(resale?'Compra de productos para revender':'Otro gasto');
    let content=!e.cancelled?html`<div class="detail-actions"><button type="button" class="btn btn-azul" data-edit="${e.id}" data-kind="${kind}">Editar registro</button></div>`:'';
    content+=h('<h3>')+escape(resale?e.productName:e.name)+h('</h3>')+row(t('Fecha'),resale?date(e.createdAt):e.paidDate)+row(t('Importe total'),money(resale?e.purchaseCents:e.paymentCents));if(resale)content+=row(t('Unidades recibidas'),quantity(e.qty))+row(t('Unidades que quedan'),quantity(e.remainingQty));if(e.reference)content+=row(t('Referencia'),e.reference);if(e.dueDate)content+=row(t('Vencimiento mensual'),e.dueDate);
    if(!e.cancelled)content+=html`<div class="record-removal"><button type="button" class="btn-peligro" data-void-extra="${e.id}" data-extra-kind="${kind}">Eliminar registro</button></div>`;else content+=h('<p>Registro anulado.</p>');
    $('history-content').innerHTML=content;if(!$('history-dialog').open){$('history-dialog').showModal();$('history-title').tabIndex=-1;$('history-title').focus();}
  }
  function installIterationControls() {
    $('storage-recovery').addEventListener('click',()=>{$('data-dialog').showModal();$('restore-options').open=true;$('data-title').tabIndex=-1;$('data-title').focus();});
    $('storage-help').addEventListener('click',()=>{$('backup-error').textContent='';$('data-dialog').showModal();});
    $('extra-new-product').addEventListener('click',()=>newProduct('resale'));
    $('extra-frequency').addEventListener('change',()=>{extraMode=$('extra-frequency').value==='monthly'?'recurring':'expense';updateExtraLabels();});
    $('manage-monthly').addEventListener('click',()=>{
      monthlyReturnDraft={dirty:formDirty($('extra-form')),mode:extraMode,editing:extraEditing,due:extraDue,clean:cleanForms.get('extra-form'),fields:[...$('extra-form').querySelectorAll('input,select')].map(el=>({id:el.id,value:el.value,checked:el.checked}))};
      returnToMonthly=false;$('extra-dialog').close();$('recurring-dialog').showModal();renderExtras();
    });
    $('recurring-dialog').addEventListener('close',()=>{
      if(returnToMonthly||!monthlyReturnDraft)return;
      const draft=monthlyReturnDraft;monthlyReturnDraft=null;
      openExtra(draft.mode,draft.editing,draft.due);
      for(const field of draft.fields){const el=$(field.id);el.value=field.value;if(typeof field.checked==='boolean')el.checked=field.checked;}
      cleanForms.set('extra-form',draft.clean);updateExtraLabels();$('manage-monthly').focus();
    });
    for(const id of ['purchase-received','purchase-pending','purchase-paid','purchase-unpaid','purchase-qty','purchase-payment','purchase-unit'])$(id).addEventListener('change',updatePurchaseImpact);
    $('extra-dialog').addEventListener('close',()=>{if(returnToMonthly){returnToMonthly=false;$('recurring-dialog').showModal();renderExtras();}});
    $('history-clear').addEventListener('click',()=>{$('history-search').value='';$('history-year').value='';$('history-kind').value='';historyMonth='';historyLimit=5;renderHistory();window.refreshSelectControls?.();});
    for(const prefix of ['production','sale','cart'])for(const part of ['hours','part-min'])$(prefix+'-'+part).addEventListener('input',()=>{
      const hours=$(prefix+'-hours').value,mins=$(prefix+'-part-min').value;
      $(prefix+'-minutes').value=Number(hours||0)*60+Number(mins||0);
    });
    submit('extra-form','extra-error',()=>{
      const input={name:$('extra-name').value,payment:$('extra-payment').value,paidDate:$('extra-date').value};let command='expense';
      if(extraMode==='recurring'){command='recurring';input.startDate=$('extra-date').value;}
      if(extraMode==='resale'){command=extraEditing?'editResale':'resale';input.productId=$('extra-product').value;input.qty=$('extra-qty').value;input.reference=$('extra-reference').value;}
      if(extraEditing){input.id=extraEditing.id;if(extraMode!=='resale')command='editExpense';}
      if(extraDue){input.ruleId=extraDue.ruleId;input.dueDate=extraDue.dueDate;}
      const preview=Core.apply(state,command,input);
      if(command==='recurring'){transact(command,input);markClean('extra-form');$('extra-dialog').close();renderExtras();return;}
      confirmAction(command,input,row(t('Concepto'),preview.result.name||preview.result.productName)+row(t('Importe total'),money(preview.result.purchaseCents??preview.result.paymentCents))+row(t('Saldo registrado'),money(Core.totals(state).cashCents)+' → '+money(Core.totals(preview.state).cashCents)),()=>{markClean('extra-form');$('extra-dialog').close();if(extraEditing){resetEditing();returnToHistory();}});
    });
    submit('action-form','action-error',()=>{if(!pendingAction||pendingAction.snapshot!==snapshot)throw new Error(t('Los datos cambiaron. Vuelve a abrir el registro antes de editarlo.'));const a=pendingAction;if(a.command==='restore')restoreBackup(a.input);else transact(a.command,a.input);$('action-dialog').close();a.done?.();pendingAction=null;toast(t(isRemoval(a.command)?'Registro eliminado.':'Registro guardado.'));});
    document.addEventListener('click',event=>{
      const b=event.target.closest('button');if(!b)return;
      if(b.dataset.voidPurchase)confirmAction('cancelPurchase',{id:b.dataset.voidPurchase},h('<p>Esto corrige un registro que no ocurrió. No representa una devolución ni un reembolso real. Si hay ventas vinculadas, corrígelas primero.</p>'),()=>{returnToHistory();});
      if(b.dataset.receive)confirmAction('receivePurchase',{id:b.dataset.receive},h('<p>Confirma solo si recibiste toda la cantidad. Esto añade el material al inventario; no registra otro pago.</p>'));
      if(b.dataset.payPurchase){const p=state.purchases.find(p=>p.id===b.dataset.payPurchase);confirmAction('payPurchase',{id:p.id},row(t('Importe total'),money(p.costCents))+h('<p>Confirma solo si ya pagaste el importe completo.</p>'));}
      if(b.dataset.payDue){const due=Core.dueExpenses(state).find(d=>d.ruleId===b.dataset.payDue&&d.dueDate===b.dataset.dueDate);if(due)openExtra('expense',null,due);}
      if(b.dataset.skipDue)confirmAction('skipRecurring',{ruleId:b.dataset.skipDue,dueDate:b.dataset.dueDate},h('<p>Este mes no se registrará ningún pago. La regla seguirá activa para los meses siguientes.</p>'));
      if(b.dataset.stopRule)confirmAction('stopRecurring',{id:b.dataset.stopRule},h('<p>No se mostrarán más vencimientos de este gasto. Los pagos ya registrados se conservan.</p>'));
      if(b.dataset.voidExtra)confirmAction(b.dataset.extraKind==='batch'?'cancelProduction':'cancelExpense',{id:b.dataset.voidExtra},b.dataset.extraKind==='expense'?h('<p>El importe del gasto se devolverá al saldo de caja.</p><p>El registro desaparecerá del historial. Esta acción corrige una anotación; no registra una devolución real al cliente.</p>'):h('<p>Esto corrige un registro que no ocurrió. No representa una devolución ni un reembolso real. Si hay ventas vinculadas, corrígelas primero.</p>'),()=>{returnToHistory();});
    });
    const download=()=>{const blob=new Blob([blocked?(snapshot||'null'):JSON.stringify({app:'PWA_TFG task-based',exportedAt:new Date().toISOString(),state},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='my-business-'+Core.localDate()+(blocked?'-unreadable':'')+'.json';a.click();if(blocked)toast(t('Registros originales descargados para recuperación. No es una copia validada.'));setTimeout(()=>URL.revokeObjectURL(url),1000);};$('backup-export').addEventListener('click',download);
    $('backup-import').addEventListener('change',async()=>{try{const file=$('backup-import').files[0];if(!file)return;if(file.size>5*1024*1024)throw new Error(t('El archivo es demasiado grande.'));const parsed=JSON.parse(await file.text()),data=Core.validate(parsed.state||parsed);guard([activeForm()],()=>confirmAction('restore',data,h('<p>Se sustituirán los datos actuales por esta copia. Descarga primero los datos actuales si quieres conservarlos fuera del navegador.</p>')+row(t('Productos'),String(data.products.length))+row(t('Ventas'),String(data.sales.length)),()=>{$('data-dialog').close();}));}catch(error){$('backup-error').textContent=error instanceof SyntaxError?t('El archivo no se puede leer como copia válida. Elige una copia exportada por esta app.'):I18n.errorText(error);}finally{$('backup-import').value='';}});
    $('backup-previous').addEventListener('click',()=>{try{const previous=localStorage.getItem(STORAGE_KEY+'_before_restore');if(!previous)throw new Error(t('No hay una copia anterior en este navegador.'));const data=Core.validate(JSON.parse(previous));confirmAction('restore',data,h('<p>Se recuperarán los datos guardados antes de la última restauración.</p>'),()=>{$('data-dialog').close();});}catch(error){$('backup-error').textContent=error instanceof SyntaxError?t('El archivo no se puede leer como copia válida. Elige una copia exportada por esta app.'):I18n.errorText(error);}});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){renderExtras();renderSummary();}});
  }
  function restoreBackup(data) {
    if(localStorage.getItem(STORAGE_KEY)!==snapshot)throw new Error(t('Los datos cambiaron. Vuelve a abrir el registro antes de editarlo.'));
    Core.validate(data);const next=JSON.stringify(data);try{localStorage.setItem(STORAGE_KEY+'_before_restore',snapshot??JSON.stringify(state));localStorage.setItem(STORAGE_KEY,next);}catch(_){throw new Error(t('No se pudo guardar. Revisa el espacio o los permisos del navegador. No se ha cambiado nada.'));}snapshot=next;state=data;blocked=false;storageIssue=null;$('storage-error').hidden=true;$('storage-recovery').hidden=true;document.querySelectorAll('form [type=submit]').forEach(b=>b.disabled=false);resetEditing();render();
  }

  load(); render(); installIterationControls();
  ['purchase-form','production-form','sale-form','cart-form','product-form','extra-form'].forEach(markClean);
  document.addEventListener('click',event=>{
    const btn=event.target.closest('button'); if (!btn) return;
    if (btn.dataset.language) {
      const saved=I18n.setLanguage(btn.dataset.language,languageStorage);
      refreshLanguage();
      if (!saved) toast(t('Idioma cambiado. No se pudo guardar la preferencia en este navegador.'));
      return;
    }
    if (btn.dataset.view) {
      if(btn.dataset.view!==activeView) guard([activeForm()],()=>{switchView(btn.dataset.view);if(btn.closest('#home-due'))openDuePayments();});else if(btn.closest('#home-due'))openDuePayments();
    }
    if (btn.dataset.close) {
      const dialog=$(btn.dataset.close), form=dialog.querySelector('form');
      guard(form && cleanForms.has(form.id)?[form.id]:[],()=>dialog.close());
    }
    if(btn.dataset.extra) {$('purchase-choice-dialog').close();if(btn.dataset.extra==='recurring' && !$('recurring-dialog').open) {$('recurring-dialog').showModal();renderExtras();}else openExtra(btn.dataset.extra);}
    if (btn.dataset.task) {if(btn.dataset.task==='purchase'&&btn.closest('#main-tasks'))guard([activeForm()],()=>{$('purchase-choice-dialog').showModal();$('purchase-choice-title').focus();});else startTask(btn.dataset.task);}
    if (btn.dataset.sell) openCart(btn.dataset.sell);
    if (btn.dataset.buyAgain) startTask('purchase',null,btn.dataset.buyAgain);
    if (btn.dataset.produce) startTask('production',btn.dataset.produce);
    if (btn.dataset.detail) showDetail(btn.dataset.kind,btn.dataset.detail);
    if (btn.dataset.edit) openEdit(btn.dataset.kind,btn.dataset.edit);
    if (btn.dataset.cancel) {
      pendingCancel={kind:btn.dataset.kind,id:btn.dataset.cancel};
      $('cancel-description').textContent=btn.dataset.kind==='batch'?f('Se devolverán los materiales y se retirarán las unidades. Si hay ventas activas, corrígelas primero.'):f('Las unidades volverán al inventario y el importe de esta venta se restará del saldo registrado.');
      $('cancel-error').textContent=''; $('history-dialog').close(); $('cancel-dialog').showModal();
    }
  });
  $('new-product').addEventListener('click',()=>newProduct('inventory'));
  $('new-product-home').addEventListener('click',()=>newProduct('home'));
  $('new-product-production').addEventListener('click',()=>newProduct('production'));
  $('add-material').addEventListener('click',()=>addMaterialRow());
  $('no-materials').addEventListener('change',()=>{const off=$('no-materials').checked; $('consumption-rows').hidden=off; $('add-material').disabled=off;});
  for (const prefix of ['purchase','production']) $(prefix+'-discard').addEventListener('click',()=>guard([prefix+'-form'],()=>{resetEditing(); switchView('cash');}));
  $('keep-draft').addEventListener('click',()=>{discardAction=null;$('discard-dialog').close();});
  $('discard-draft').addEventListener('click',()=>{const action=discardAction;discardAction=null;$('discard-dialog').close();action?.();});
  $('discard-dialog').addEventListener('cancel',()=>{discardAction=null;});
  for(const id of ['sale-dialog','cart-dialog','product-dialog','extra-dialog']) $(id).addEventListener('cancel',event=>{
    event.preventDefault();const form=$(id).querySelector('form'); guard([form.id],()=>$(id).close());
  });
  $('purchase-material').addEventListener('change',()=>{
    const next=$('purchase-material').value; $('purchase-material').value=purchaseChoice;
    guard(['purchase-form'],()=>choosePurchaseMaterial(next));
  });
  for(const prefix of ['production','sale','cart']) {
    $(prefix+'-time-unknown').addEventListener('change',()=>updateTimeField(prefix));
    $(prefix+'-minutes').addEventListener('blur',()=>{if(!$(prefix+'-time-unknown').checked && $(prefix+'-minutes').value==='') $(prefix+'-minutes').value='0';});
  }
  $('production-product').addEventListener('change',()=>{
    const next=$('production-product').value; $('production-product').value=productionChoice;
    guard(['production-form'],()=>fillProductionDraft(next));
  });
  $('history-search').addEventListener('input',()=>{historyLimit=5;renderHistory();});
  for(const id of ['history-year','history-kind'])$(id).addEventListener('change',()=>{historyMonth='';historyLimit=5;renderHistory();});
  $('history-months').addEventListener('click',event=>{const button=event.target.closest('[data-history-month]');if(!button)return;historyMonth=button.dataset.historyMonth;historyLimit=5;renderHistory();const active=$('history-months').querySelector('[aria-pressed="true"]');active?.focus({preventScroll:true});});
  $('history-more').addEventListener('click',()=>{historyLimit+=5;renderHistory();});

  submit('product-form','product-error',()=>{
    const p=transact('product',{name:$('product-name').value}); markClean('product-form'); $('product-dialog').close();
    if(productReturn==='resale') {renderExtraProductOptions(p.id);} else if (productReturn==='production') guard(['production-form'],()=>fillProductionDraft(p.id));
    toast(f('Producto creado. Registra su fabricación para añadir unidades.'));
  });
  submit('purchase-form','purchase-error',()=>{
    const input={qty:$('purchase-qty').value,payment:$('purchase-payment').value,reference:$('purchase-reference').value,expectedDate:$('purchase-arrival').value};
    if (editing?.kind==='purchase') { reviewEdit('editPurchase',{...input,id:editing.id}); return; }
    transact('purchase',{...input,materialId:$('purchase-material').value||undefined,name:$('material-name').value,unit:$('purchase-unit').value,received:$('purchase-received').checked,paid:$('purchase-paid').checked,expectedDate:$('purchase-arrival').value,reference:$('purchase-reference').value}); resetEditing(); switchView('home'); toast(f('Compra guardada. El inventario refleja las entregas y la caja los pagos confirmados.'));
  });
  submit('production-form','production-error',()=>{
    syncTime('production');
    const noMaterials=$('no-materials').checked;
    const materials=noMaterials?[]:readMaterials('consumption-rows');
    const input={reference:$('production-reference').value,productId:$('production-product').value,qty:$('production-qty').value,minutes:$('production-minutes').value,timeKnown:!$('production-time-unknown').checked,materials,noMaterials};
    if (editing?.kind==='batch') { reviewEdit('editProduction',{...input,id:editing.id}); return; }
    const b=transact('produce',input); resetEditing(); switchView('home'); toast(t('Fabricación guardada: {qty} {unit} de {product}.',{qty:quantity(b.qty),unit:I18n.unitLabel('unidades',b.qty),product:b.productName}));
  });
  $('cart-production').addEventListener('click',()=>guard(['cart-form'],()=>{$('cart-dialog').close();startTask('production');}));
  $('cart-add-another').addEventListener('click',()=>{
    cartPickerRequested=true;updateCartPicker();
    if(window.openSelectControl)window.openSelectControl($('cart-product'));
    else {$('cart-product').focus();$('cart-product').showPicker?.();}
  });
  $('cart-product').addEventListener('change',()=>{
    const id=$('cart-product').value;
    if(!id) {toast(t('Elige un producto para añadirlo.'));return;}
    addCartRow(id);$('cart-product').value='';cartPickerRequested=false;updateCartPicker();window.refreshSelectControls?.();const added=[...$('cart-lines').children].find(el=>el.dataset.productId===id);added?.querySelector('.cart-qty').focus();
  });
  submit('cart-form','cart-error',()=>{
    syncTime('cart');
    const input={items:[...$('cart-lines').children].map(el=>({productId:el.dataset.productId,qty:el.querySelector('.cart-qty').value,unitPrice:el.querySelector('.cart-price').value})),minutes:$('cart-minutes').value,timeKnown:!$('cart-time-unknown').checked};
    const historical=historicalCartTotal(input.items); if(historical!==null)input.payment=historical/100;
    if(cartExisting()) {reviewEdit('editCart',{...input,id:editing.id});return;}
    const sale=transact('sellCart',input);markClean('cart-form');$('cart-dialog').close();switchView('home');showSaleResult(sale);
  });
  submit('sale-form','sale-error',()=>{
    syncTime('sale');
    const input={productId:$('sale-product-id').value,qty:$('sale-qty').value,payment:$('sale-payment').value,minutes:$('sale-minutes').value,timeKnown:!$('sale-time-unknown').checked};
    if (editing?.kind==='sale') { reviewEdit('editSale',{...input,id:editing.id}); return; }
    const sale=transact('sell',input); markClean('sale-form'); $('sale-dialog').close(); switchView('home'); showSaleResult(sale);
  });
  submit('edit-confirm-form','edit-confirm-error',()=>{
    if (!pendingEdit || pendingEdit.snapshot!==snapshot) throw new Error(f('Los datos cambiaron. Vuelve a abrir el registro antes de editarlo.'));
    transact(pendingEdit.command,pendingEdit.input);
    markClean('sale-form'); markClean('cart-form'); $('edit-confirm').close(); $('sale-dialog').close(); $('cart-dialog').close(); pendingEdit=null; resetEditing(); returnToHistory(); toast(f('Cambios guardados. No se ha duplicado el registro.'));
  });
  submit('cancel-form','cancel-error',()=>{
    if (!pendingCancel) throw new Error(f('Elige un registro.'));
    transact(pendingCancel.kind==='batch'?'cancelProduction':'cancelSale',{id:pendingCancel.id}); $('cancel-dialog').close(); pendingCancel=null; returnToHistory(); toast(f('Registro eliminado. Inventario y caja actualizados.'));
  });
  window.addEventListener('storage',e=>{
    if (e.key===STORAGE_KEY || e.key===null) {
      blocked=true; storageIssue={key:'Los datos cambiaron en otra pestaña. Vuelve a abrir esta página antes de guardar.'}; $('storage-error').textContent=f('Los datos cambiaron en otra pestaña. Vuelve a abrir esta página antes de guardar.'); $('storage-error').hidden=false;
      document.querySelectorAll('form [type=submit]').forEach(b=>b.disabled=true);
    }
  });
  // Scrolling should move the page, never increment a focused numeric input.
  // Delegation also covers material and basket fields added after page load.
  document.addEventListener('wheel',event=>{
    const field=event.target.closest?.('input[type="number"]');
    if(field && document.activeElement===field) field.blur();
  },{capture:true,passive:true});
  window.addEventListener('beforeunload',e=>{
    if (monthlyReturnDraft?.dirty || (activeForm() && formDirty($(activeForm()))) || ['sale-dialog','cart-dialog','product-dialog','extra-dialog'].some(id=>$(id).open && formDirty($(id).querySelector('form')))) {e.preventDefault(); e.returnValue='';}
  });
  $('resumen-root').addEventListener('click',event=>{
    const btn=event.target.closest('button'); if (!btn) return;
    if (btn.hasAttribute('data-resumen-help')) {renderHourlyExample();$('hourly-help-dialog').showModal();}
    else if (btn.dataset.resumenPeriod) { resumenPeriod=btn.dataset.resumenPeriod==='all'?'all':Number(btn.dataset.resumenPeriod)===30?30:7; resumenExpanded=false; renderSummary(true);$('resumen-root').querySelector('[data-resumen-period="'+resumenPeriod+'"]').focus({preventScroll:true}); }
    else if (btn.dataset.resumenMetric) { resumenMetric=btn.dataset.resumenMetric; resumenExpanded=false; renderSummary(true);$('resumen-root').querySelector('[data-resumen-metric="'+resumenMetric+'"]').focus({preventScroll:true}); }
    else if (btn.hasAttribute('data-resumen-expand')) { resumenExpanded=!resumenExpanded; renderSummary(true); const target=resumenExpanded?($('resumen-root').querySelector('[data-rank="3"]')||$('resumen-root').querySelector('[data-resumen-expand]')):$('resumen-root').querySelector('[data-resumen-expand]'); target?.focus({preventScroll:true}); }
    else if (btn.dataset.resumenNav) guard([activeForm()],()=>switchView(btn.dataset.resumenNav));
  });
  syncStickyOffset();
  window.addEventListener('resize',syncStickyOffset);
  if (blocked) document.querySelectorAll('form [type=submit]').forEach(b=>b.disabled=true);
  switchView(activeView);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
    offlineMessage='Disponible sin conexión · registros guardados solo en este navegador.'; $('offline-status').textContent=t(offlineMessage);
  }).catch(()=>{offlineMessage='Registros locales · no se ha completado la preparación sin conexión.'; $('offline-status').textContent=t(offlineMessage);});
})();
