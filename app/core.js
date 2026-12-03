/* Batch production domain model. All money is stored in integer cents.
   Standalone browser/Node module; no DOM, storage or network access. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BatchCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = 1;
  const units = ['kg', 'gramos', 'litros', 'metros', 'unidades'];
  function fail(key, params = {}) {
    const message = key.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
    const error = new Error(message);
    error.translationKey = key; error.translationParams = params;
    throw error;
  }
  function number(value, label, min = 0, integer = false) {
    if (value === '' || value === null || value === undefined || typeof value === 'boolean') fail('Indica {field}.', {field:label});
    const n = Number(value);
    if (!Number.isFinite(n) || n < min || n > 1e9 || (integer && !Number.isInteger(n))) fail('Revisa {field}.', {field:label});
    return n;
  }
  function name(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) fail('Escribe un nombre de entre 1 y 100 caracteres.');
    return value.trim();
  }
  const normalize = value => value.normalize('NFKC').trim().toLocaleLowerCase('es');
  const roundQty = value => Math.round(value * 1e6) / 1e6;
  function quantity(value) {
    const n = roundQty(number(value, 'una cantidad mayor que cero', 0));
    if (n <= 0) fail('La cantidad debe ser mayor que cero.');
    return n;
  }
  function cents(value) {
    const n = number(value, 'un importe mayor que cero');
    const result = Math.round((n + Number.EPSILON) * 100);
    if (result <= 0) fail('El importe debe ser al menos 0,01.');
    return result;
  }
  // Legacy production with zero time is conservatively treated as unrecorded.
  const productionTimeKnown = batch => batch.timeKnown === undefined ? batch.timeSeconds > 0 : batch.timeKnown;
  const sellingTimeKnown = sale => sale.timeKnown !== false;
  function timeInput(input, label) {
    if (input.timeKnown !== undefined && typeof input.timeKnown !== 'boolean') fail('Revisa si el tiempo está registrado.');
    const minutes=input.minutes===undefined || input.minutes===null || (typeof input.minutes==='string' && !input.minutes.trim()) ? 0 : input.minutes;
    return {seconds:input.timeKnown===false?0:number(minutes,label,0,true)*60,known:input.timeKnown!==false};
  }
  function empty() { return {schemaVersion: VERSION, nextSequence: 1, products: [], materials: [], purchases: [], batches: [], sales: [], expenses: [], recurring: []}; }
  function validate(state) {
    const savedNumber = (value, label, min = 0, integer = false) => {
      if (typeof value !== 'number') fail('Un valor guardado no es numérico.');
      return number(value, label, min, integer);
    };
    if (!state || state.schemaVersion !== VERSION || !Number.isSafeInteger(state.nextSequence) || state.nextSequence < 1) fail('El formato de los datos no es compatible. No se ha cambiado nada.');
    const ids = new Set();
    for (const table of ['products', 'materials', 'purchases', 'batches', 'sales', ...['expenses','recurring'].filter(key=>state[key]!==undefined)]) {
      if (!Array.isArray(state[table])) fail('Los datos guardados están incompletos.');
      for (const row of state[table]) {
        if (!row || typeof row.id !== 'string' || ids.has(row.id)) fail('Hay un identificador no válido.');
        ids.add(row.id);
        if (!Number.isSafeInteger(row.sequence) || row.sequence < 1 || row.sequence >= state.nextSequence || typeof row.createdAt !== 'string' || !Number.isFinite(Date.parse(row.createdAt)) || typeof row.cancelled !== 'boolean') fail('Un registro guardado está incompleto.');
        if (table === 'products' || table === 'materials' || table === 'expenses' || table === 'recurring') name(row.name);
        if (row.reference !== undefined && (typeof row.reference !== 'string' || row.reference.length>100)) fail('Revisa la referencia.');
        if (row.timeKnown !== undefined && (typeof row.timeKnown !== 'boolean' || (row.timeKnown === false && (row.timeSeconds || row.sellingSeconds)))) fail('Revisa si el tiempo está registrado.');
        if (table === 'products' && row.template !== undefined) {
          const recipe = row.template;
          if (!recipe || !Array.isArray(recipe.materials)) fail('Revisa la plantilla del producto.');
          savedNumber(recipe.qty, 'un número entero de unidades', 1, true);
          const seen = new Set();
          for (const c of recipe.materials) {
            if (!state.materials.some(m => m.id === c.materialId) || seen.has(c.materialId)) fail('Revisa la plantilla del producto.');
            seen.add(c.materialId); savedNumber(c.qty, 'la cantidad consumida', 0.000001);
          }
        }
      }
    }
    for (const m of state.materials) {
      savedNumber(m.qty, 'el stock'); savedNumber(m.valueCents, 'el valor del stock', 0, true);
      if (!units.includes(m.unit)) fail('Unidad de material no compatible.');
    }
    for (const b of state.batches) {
      savedNumber(b.qty, 'el número de unidades', 1, true);
      savedNumber(b.remainingQty, 'las unidades disponibles', 0, true);
      savedNumber(b.costCents, 'el coste de producción', 0, true);
      savedNumber(b.remainingCostCents, 'el coste restante', 0, true);
      savedNumber(b.timeSeconds, 'el tiempo de producción', 0, true);
      savedNumber(b.remainingTimeSeconds, 'el tiempo restante', 0, true);
      if (b.remainingQty > b.qty || b.remainingCostCents > b.costCents || b.remainingTimeSeconds > b.timeSeconds || !state.products.some(p => p.id === b.productId)) fail('Una fabricación no es coherente con el stock.');
      if (!Array.isArray(b.consumptions) || b.consumptions.some(c => !state.materials.some(m => m.id === c.materialId))) fail('Falta un material de una fabricación.');
      for (const c of b.consumptions) { savedNumber(c.qty, 'la cantidad consumida'); savedNumber(c.costCents, 'el coste consumido', 0, true); }
      if (b.source==='resale' ? (b.consumptions.length || b.timeSeconds || b.timeKnown!==true || !Number.isSafeInteger(b.purchaseCents) || b.purchaseCents!==b.costCents || b.purchaseCents<1) : b.consumptions.reduce((sum, c) => sum + c.costCents, 0) !== b.costCents) fail('El coste de fabricación no coincide con los materiales.');
    }
    for (const p of state.purchases) {
      savedNumber(p.paymentCents, 'el importe de compra', 0, true);
      if(p.costCents!==undefined) {savedNumber(p.costCents,'el importe de compra',1,true); if(p.paymentCents!==0 && p.paymentCents!==p.costCents) fail('Revisa el pago.');}
      else if(p.paymentCents<1) fail('Revisa el pago.');
      if(p.status!==undefined && (typeof p.costCents!=='number'||!['pending','received'].includes(p.status))) fail('Revisa la entrega.');
      if(p.expectedDate) calendarDate(p.expectedDate);
      if(p.receivedAt!==undefined) calendarDate(p.receivedAt); savedNumber(p.qty, 'la cantidad comprada');
      if (!state.materials.some(m => m.id === p.materialId)) fail('Falta el material de una compra.');
    }
    for (const s of state.sales) {
      savedNumber(s.paymentCents, 'el importe de venta', 1, true); savedNumber(s.qty, 'el número vendido', 1, true);
      savedNumber(s.sellingSeconds, 'el tiempo de venta', 0, true);
      if (s.items !== undefined) validateCart(state,s);
      if (!Array.isArray(s.allocations) || s.allocations.reduce((sum, a) => sum + a.qty, 0) !== s.qty) fail('Una venta tiene una asignación incompleta.');
      for (const a of s.allocations) {
        const batch = state.batches.find(b => b.id === a.batchId);
        if (!batch || (s.items ? !s.items.some(item=>item.productId===batch.productId) : batch.productId !== s.productId)) fail('Falta una fabricación de una venta.');
        if (a.productionTimeKnown !== undefined && typeof a.productionTimeKnown !== 'boolean') fail('Revisa si el tiempo está registrado.');
        savedNumber(a.qty, 'la cantidad asignada', 1, true); savedNumber(a.costCents, 'el coste asignado', 0, true); savedNumber(a.productionSeconds, 'el tiempo asignado', 0, true);
      }
    }
    for (const b of state.batches) {
      const allocated = state.sales.filter(s => !s.cancelled).flatMap(s => s.allocations).filter(a => a.batchId === b.id);
      if (b.cancelled) {
        if (allocated.length || b.remainingQty || b.remainingCostCents || b.remainingTimeSeconds) fail('Una fabricación anulada conserva movimientos activos.');
      } else if (b.remainingQty + allocated.reduce((s, a) => s + a.qty, 0) !== b.qty || b.remainingCostCents + allocated.reduce((s, a) => s + a.costCents, 0) !== b.costCents || b.remainingTimeSeconds + allocated.reduce((s, a) => s + a.productionSeconds, 0) !== b.timeSeconds) fail('No coinciden la fabricación y sus ventas.');
    }
    for (const m of state.materials) {
      const purchases = state.purchases.filter(p => p.materialId === m.id && !p.cancelled && p.status!=='pending');
      const consumption = state.batches.filter(b => !b.cancelled).flatMap(b => b.consumptions).filter(c => c.materialId === m.id);
      const expectedQty = roundQty(purchases.reduce((sum, p) => sum + p.qty, 0) - consumption.reduce((sum, c) => sum + c.qty, 0));
      const expectedCents = purchases.reduce((sum, p) => sum + (p.costCents??p.paymentCents), 0) - consumption.reduce((sum, c) => sum + c.costCents, 0);
      if (expectedQty !== m.qty || expectedCents !== m.valueCents) fail('No coinciden las compras y el almacén.');
    }
    validateExpenses(state);
    return state;
  }
  function event(state, kind) {
    const sequence = state.nextSequence++;
    return {id: kind + '-' + sequence, sequence, createdAt: new Date().toISOString(), cancelled: false};
  }
  function product(state, id) { const p = state.products.find(p => p.id === id); if (!p) fail('Elige un producto.'); return p; }
  function stock(state, productId) { return state.batches.filter(b => !b.cancelled && b.productId === productId).reduce((sum, b) => sum + b.remainingQty, 0); }
  function activeRecord(rows, id, label) {
    const record = rows.find(row => row.id === id);
    if (!record || record.cancelled) fail('{record} ya no está activo.', {record:label});
    return record;
  }
  function revised(record) {
    const before = JSON.parse(JSON.stringify(record));
    delete before.revisions;
    record.revisions = [...(record.revisions || []), {changedAt: new Date().toISOString(), before}];
    record.editedAt = record.revisions[record.revisions.length - 1].changedAt;
  }
  function restoreAllocation(state, allocation) {
    const batch = state.batches.find(b => b.id === allocation.batchId);
    batch.remainingQty += allocation.qty;
    batch.remainingCostCents += allocation.costCents;
    batch.remainingTimeSeconds += allocation.productionSeconds;
  }
  function allocate(state, productId, qty, beforeSequence = Infinity) {
    const available = state.batches.filter(b => !b.cancelled && b.productId === productId && b.sequence < beforeSequence && b.remainingQty > 0).sort((a,b) => a.sequence - b.sequence);
    if (available.reduce((sum,b) => sum + b.remainingQty, 0) < qty) fail('No hay suficientes unidades disponibles de fabricaciones anteriores a esta venta. Revisa la cantidad.');
    let needed = qty;
    const allocations = [];
    for (const b of available) {
      const take = Math.min(needed, b.remainingQty);
      const costCents = take === b.remainingQty ? b.remainingCostCents : Math.min(b.remainingCostCents, Math.round(b.costCents * take / b.qty));
      const productionSeconds = take === b.remainingQty ? b.remainingTimeSeconds : Math.min(b.remainingTimeSeconds, Math.round(b.timeSeconds * take / b.qty));
      allocations.push({batchId: b.id, qty: take, costCents, productionSeconds, productionTimeKnown:productionTimeKnown(b)});
      b.remainingQty -= take; b.remainingCostCents -= costCents; b.remainingTimeSeconds -= productionSeconds;
      needed -= take;
      if (!needed) break;
    }
    return allocations;
  }
  function editSale(state, input) {
    const sale = activeRecord(state.sales, input.id, 'El registro de venta');
    if (sale.items) fail('Edita esta venta desde su cesta completa.');
    const p = product(state, input.productId);
    if (p.sequence >= sale.sequence) fail('Este producto se creó después de la venta. Anula la venta y registra la operación correcta.');
    const qty = number(input.qty, 'un número entero de unidades', 1, true);
    const paymentCents = cents(input.payment);
    const timing = timeInput(input, 'el tiempo adicional de venta en minutos');
    const sellingSeconds = timing.seconds;
    revised(sale);
    // A price/time-only edit must never silently change historical cost allocations.
    if (qty !== sale.qty || p.id !== sale.productId) {
      if (p.id !== sale.productId) {
        sale.allocations.forEach(a => restoreAllocation(state, a));
        sale.allocations = allocate(state, p.id, qty, sale.sequence);
      } else if (qty > sale.qty) {
        const added = allocate(state, p.id, qty - sale.qty, sale.sequence);
        for (const a of added) {
          const existing = sale.allocations.find(old => old.batchId === a.batchId);
          if (existing) { existing.qty += a.qty; existing.costCents += a.costCents; existing.productionSeconds += a.productionSeconds; }
          else sale.allocations.push(a);
        }
        sale.allocations.sort((a,b) => state.batches.find(x => x.id === a.batchId).sequence - state.batches.find(x => x.id === b.batchId).sequence);
      } else {
        let remove = sale.qty - qty;
        for (let i = sale.allocations.length - 1; i >= 0 && remove; i--) {
          const a = sale.allocations[i], take = Math.min(remove, a.qty);
          const restored = {batchId:a.batchId, qty:take, costCents:take === a.qty ? a.costCents : Math.round(a.costCents * take / a.qty), productionSeconds:take === a.qty ? a.productionSeconds : Math.round(a.productionSeconds * take / a.qty)};
          restoreAllocation(state, restored);
          a.qty -= take; a.costCents -= restored.costCents; a.productionSeconds -= restored.productionSeconds;
          remove -= take;
        }
        sale.allocations = sale.allocations.filter(a => a.qty > 0);
      }
    }
    Object.assign(sale, {productId:p.id, productName:p.name, qty, paymentCents, sellingSeconds, timeKnown:input.timeKnown !== false});
    return sale;
  }
  function editProduction(state, input) {
    const batch = activeRecord(state.batches, input.id, 'El registro de fabricación');
    if(batch.source==='resale')fail('Revisa la compra.');
    const p = product(state, input.productId);
    if (p.sequence >= batch.sequence) fail('Este producto se creó después de la fabricación.');
    const qty = number(input.qty, 'un número entero de unidades', 1, true);
    const timing = timeInput(input, 'el tiempo total en minutos');
    const timeSeconds = timing.seconds;
    const dependents = state.sales.filter(s => !s.cancelled && s.allocations.some(a => a.batchId === batch.id)).sort((a,b) => a.sequence - b.sequence);
    const sold = dependents.flatMap(s => s.allocations).filter(a => a.batchId === batch.id).reduce((sum,a) => sum + a.qty, 0);
    if (qty < sold) fail('Cantidad vendida de esta fabricación: {qty}. Corrige primero las ventas o indica al menos esa cantidad.', {qty:sold});
    if (dependents.length && p.id !== batch.productId) fail('No puedes cambiar el producto mientras haya ventas de esta fabricación.');
    if (!Array.isArray(input.materials) || (!input.materials.length && input.noMaterials !== true) || (input.noMaterials && input.materials.length)) fail('Revisa los materiales o marca que no se usaron materiales.');
    const grouped = new Map();
    for (const c of input.materials) grouped.set(c.materialId, roundQty((grouped.get(c.materialId) || 0) + quantity(c.qty)));
    const consumptions = [];
    for (const [id, usedQty] of grouped) {
      const m = state.materials.find(m => m.id === id);
      if (!m || m.sequence >= batch.sequence) fail('El material debe existir antes de esta fabricación.');
      const old = batch.consumptions.filter(c => c.materialId === id).reduce((a,c) => ({qty:roundQty(a.qty+c.qty), costCents:a.costCents+c.costCents}), {qty:0,costCents:0});
      const availableQty = roundQty(m.qty + old.qty);
      if (usedQty > availableQty) fail('No hay suficiente {name}: disponibles para esta corrección {qty} {unit}.', {name:m.name,qty:availableQty,unit:m.unit});
      // Keep the original valuation for unchanged consumption. Extra material uses
      // today's remaining stock value; later productions retain their own cost.
      let costCents;
      if (usedQty === availableQty) costCents = m.valueCents + old.costCents;
      else if (old.qty && usedQty <= old.qty) costCents = Math.round(old.costCents * usedQty / old.qty);
      else costCents = old.costCents + Math.round(m.valueCents * roundQty(usedQty - old.qty) / m.qty);
      consumptions.push({materialId:id, qty:usedQty, costCents, materialName:m.name, unit:m.unit});
    }
    revised(batch);
    for (const c of batch.consumptions) { const m = state.materials.find(m => m.id === c.materialId); m.qty = roundQty(m.qty + c.qty); m.valueCents += c.costCents; }
    for (const c of consumptions) { const m = state.materials.find(m => m.id === c.materialId); m.qty = roundQty(m.qty - c.qty); m.valueCents -= c.costCents; }
    const costCents = consumptions.reduce((sum,c) => sum+c.costCents, 0);
    Object.assign(batch, {reference:input.reference===undefined?(batch.reference||''):reference(input.reference),productId:p.id, productName:p.name, qty, timeSeconds, timeKnown:timing.known, costCents, consumptions, remainingQty:qty, remainingCostCents:costCents, remainingTimeSeconds:timeSeconds});
    for (const sale of dependents) {
      revised(sale);
      for (const a of sale.allocations.filter(a => a.batchId === batch.id)) {
        a.productionTimeKnown = productionTimeKnown(batch);
        a.costCents = a.qty === batch.remainingQty ? batch.remainingCostCents : Math.min(batch.remainingCostCents, Math.round(costCents * a.qty / qty));
        a.productionSeconds = a.qty === batch.remainingQty ? batch.remainingTimeSeconds : Math.min(batch.remainingTimeSeconds, Math.round(timeSeconds * a.qty / qty));
        batch.remainingQty -= a.qty; batch.remainingCostCents -= a.costCents; batch.remainingTimeSeconds -= a.productionSeconds;
      }
    }
    return batch;
  }
  function purchaseHasDependentProduction(state, purchase) {
    if (purchase.status === 'pending') return false;
    const usedQty = row => (row.consumptions || []).filter(c => c.materialId === purchase.materialId).reduce((sum,c) => sum + c.qty, 0);
    return state.batches.some(batch => {
      if (batch.cancelled || !usedQty(batch)) return false;
      if (batch.sequence > purchase.sequence) return true;
      // An older batch can consume current inventory when corrected. Its original
      // sequence alone is therefore not enough to prove the new purchase unused.
      const revisions = batch.revisions || [];
      if (!revisions.length) return !!batch.editedAt && batch.editedAt >= purchase.createdAt;
      return revisions.some((revision,index) => {
        const after = index + 1 < revisions.length ? revisions[index+1].before : batch;
        return revision.changedAt >= purchase.createdAt && usedQty(after) > usedQty(revision.before);
      });
    });
  }
  function editPurchase(state, input) {
    const purchase = activeRecord(state.purchases, input.id, 'El registro de compra');
    if(purchase.status==='pending'){const qty=quantity(input.qty),costCents=cents(input.payment);revised(purchase);Object.assign(purchase,{qty,costCents,paymentCents:purchase.paymentCents?costCents:0,reference:input.reference===undefined?(purchase.reference||''):reference(input.reference),expectedDate:input.expectedDate?calendarDate(input.expectedDate):''});return purchase;}
    if(purchase.paymentCents===0)fail('Registra la entrega y el pago antes de corregir esta compra.');
    const material = state.materials.find(m => m.id === purchase.materialId);
    if (purchaseHasDependentProduction(state, purchase)) fail('El material de esta compra ya se utilizó o pudo utilizarse en una fabricación posterior. Corrige primero la fabricación relacionada.');
    const qty = quantity(input.qty), paymentCents = cents(input.payment);
    revised(purchase);
    material.qty = roundQty(material.qty - purchase.qty + qty);
    material.valueCents += paymentCents - purchase.paymentCents;
    Object.assign(purchase, {qty, paymentCents, reference:input.reference===undefined?(purchase.reference||''):reference(input.reference), ...(purchase.costCents!==undefined?{costCents:paymentCents}:{})});
    return purchase;
  }
  // Largest remainders give exact integer totals, with stable row-order tie breaks.
  function splitAmount(total, weights) {
    const sum=weights.reduce((a,b)=>a+b,0);
    if (!sum) fail('Indica al menos un producto con precio mayor que cero.');
    const shares=weights.map((w,i)=>{const value=BigInt(total)*BigInt(w),base=value/BigInt(sum);return {i,base:Number(base),remainder:value%BigInt(sum)};});
    let left=total-shares.reduce((a,b)=>a+b.base,0);
    for(const share of [...shares].sort((a,b)=>a.remainder===b.remainder?a.i-b.i:a.remainder>b.remainder?-1:1)) if(left-->0) share.base++;
    return shares.map(x=>x.base);
  }
  function cartQuote(items, payment, minutes, timeKnown=true) {
    if (!Array.isArray(items) || !items.length || items.length>50) fail('Añade entre 1 y 50 productos a la cesta.');
    const seen=new Set();
    const lines=items.map(item=>{
      if (!item || typeof item.productId!=='string' || seen.has(item.productId)) fail('Cada producto debe aparecer una sola vez en la cesta.');
      seen.add(item.productId);
      const qty=number(item.qty,'un número entero de unidades',1,true);
      const price=number(item.unitPrice,'el precio por unidad',0);
      const unitPriceCents=number(Math.round((price+Number.EPSILON)*100),'el precio por unidad',0,true);
      const grossCents=number(qty*unitPriceCents,'el total de la cesta',0,true);
      return {productId:item.productId,qty,unitPriceCents,grossCents};
    });
    const subtotalCents=number(lines.reduce((sum,item)=>sum+item.grossCents,0),'el total de la cesta',1,true);
    const paymentCents=payment===undefined?subtotalCents:cents(payment);
    if(paymentCents>subtotalCents) fail('El total recibido supera la suma de los productos. Revisa los precios o el importe recibido.');
    const timing=timeInput({minutes,timeKnown},'el tiempo adicional de venta en minutos');
    number(timing.seconds,'el tiempo adicional de venta en minutos',0,true);
    // Both discounts and shared selling time use the pre-discount line values.
    const weights=lines.map(item=>item.grossCents),payments=splitAmount(paymentCents,weights),times=splitAmount(timing.seconds,weights);
    lines.forEach((item,i)=>Object.assign(item,{paymentCents:payments[i],sellingSeconds:times[i]}));
    return {items:lines,qty:lines.reduce((sum,item)=>sum+item.qty,0),subtotalCents,paymentCents,discountCents:subtotalCents-paymentCents,sellingSeconds:timing.seconds,timeKnown};
  }
  function validateCart(state,sale) {
    if(!Array.isArray(sale.items) || !Array.isArray(sale.allocations)) fail('La cesta guardada no es coherente.');
    const quote=cartQuote(sale.items.map(item=>({productId:item.productId,qty:item.qty,unitPrice:item.unitPriceCents/100})),sale.paymentCents/100,sale.sellingSeconds/60,sale.timeKnown!==false);
    if(quote.qty!==sale.qty || quote.subtotalCents!==sale.subtotalCents || quote.discountCents!==sale.discountCents) fail('La cesta guardada no es coherente.');
    for(let i=0;i<sale.items.length;i++) {
      const item=sale.items[i],expected=quote.items[i];
      name(item.productName);
      if(!state.products.some(p=>p.id===item.productId && p.sequence<sale.sequence) || ['qty','unitPriceCents','grossCents','paymentCents','sellingSeconds'].some(key=>item[key]!==expected[key])) fail('La cesta guardada no es coherente.');
      const allocated=sale.allocations.filter(a=>state.batches.find(b=>b.id===a.batchId)?.productId===item.productId);
      if(allocated.reduce((sum,a)=>sum+a.qty,0)!==item.qty) fail('La cesta guardada no es coherente.');
    }
  }
  function resizeCartProduct(state, original, productId, qty, beforeSequence) {
    const allocations=original.map(a=>({...a}));
    const oldQty=allocations.reduce((sum,a)=>sum+a.qty,0);
    if(qty>oldQty) {
      for(const added of allocate(state,productId,qty-oldQty,beforeSequence)) {
        const current=allocations.find(a=>a.batchId===added.batchId);
        if(current) {current.qty+=added.qty;current.costCents+=added.costCents;current.productionSeconds+=added.productionSeconds;}
        else allocations.push(added);
      }
    } else if(qty<oldQty) {
      let remove=oldQty-qty;
      for(let i=allocations.length-1;i>=0 && remove;i--) {
        const a=allocations[i],take=Math.min(a.qty,remove);
        const restored={batchId:a.batchId,qty:take,costCents:take===a.qty?a.costCents:Math.round(a.costCents*take/a.qty),productionSeconds:take===a.qty?a.productionSeconds:Math.round(a.productionSeconds*take/a.qty)};
        restoreAllocation(state,restored);a.qty-=take;a.costCents-=restored.costCents;a.productionSeconds-=restored.productionSeconds;remove-=take;
      }
    }
    return allocations.filter(a=>a.qty).sort((a,b)=>state.batches.find(x=>x.id===a.batchId).sequence-state.batches.find(x=>x.id===b.batchId).sequence);
  }
  function cartSale(state,input,existing=null) {
    if(input.timeKnown!==undefined && typeof input.timeKnown!=='boolean') fail('Revisa si el tiempo está registrado.');
    if(existing && !existing.items) fail('Esta venta antigua se edita desde su formulario original.');
    const quote=cartQuote(input.items,input.payment,input.minutes,input.timeKnown!==false);
    const beforeSequence=existing?.sequence??Infinity;
    for(const item of quote.items) {
      const p=product(state,item.productId);
      if(p.sequence>=beforeSequence) fail('Este producto se creó después de la venta.');
      item.productName=p.name;
    }
    const allIds=new Set([...(existing?.items||[]).map(item=>item.productId),...quote.items.map(item=>item.productId)]);
    const allocations=[];
    for(const id of allIds) {
      const previous=(existing?.allocations||[]).filter(a=>state.batches.find(b=>b.id===a.batchId).productId===id);
      const qty=quote.items.find(item=>item.productId===id)?.qty||0;
      allocations.push(...resizeCartProduct(state,previous,id,qty,beforeSequence));
    }
    const sale=existing||event(state,'sale');
    if(existing) revised(sale);
    Object.assign(sale,quote,{productName:quote.items.map(item=>item.productName).join(' + '),allocations});
    if(!existing) state.sales.push(sale);
    return sale;
  }
  function saleAvailability(state,productId,saleId=null) {
    if(!saleId)return stock(state,productId);
    const sale=activeRecord(state.sales,saleId,'El registro de venta');
    const remaining=state.batches.filter(b=>!b.cancelled && b.productId===productId && b.sequence<sale.sequence).reduce((sum,b)=>sum+b.remainingQty,0);
    const original=sale.allocations.filter(a=>state.batches.find(b=>b.id===a.batchId)?.productId===productId).reduce((sum,a)=>sum+a.qty,0);
    return remaining+original;
  }
  function priceSuggestion(state,productId) {
    for(const sale of state.sales.filter(s=>!s.cancelled).sort((a,b)=>b.sequence-a.sequence)) {
      if(sale.items) {const item=sale.items.find(item=>item.productId===productId);if(item)return item.unitPriceCents;}
      else if(sale.productId===productId)return Math.round(sale.paymentCents/sale.qty);
    }
    return null;
  }
  function saleLineTotals(sale,state) {
    const lines=sale.items||[{productId:sale.productId,productName:sale.productName,qty:sale.qty,paymentCents:sale.paymentCents,sellingSeconds:sale.sellingSeconds}];
    return lines.map(item=>({...item,...saleTotals({...item,timeKnown:sale.timeKnown,allocations:sale.allocations.filter(a=>state.batches.find(b=>b.id===a.batchId).productId===item.productId)},state)}));
  }
  function apply(state, command, input) {
    validate(state);
    const next = JSON.parse(JSON.stringify(state));
    next.expenses ||= []; next.recurring ||= [];
    let result;
    if (command === 'product') {
      const n = name(input.name);
      if (next.products.some(p => normalize(p.name) === normalize(n))) fail('Este producto ya existe. Elígelo en la lista.');
      result = {...event(next, 'product'), name: n}; next.products.push(result);
    } else if (command === 'saveTemplate') {
      result = product(next, input.productId);
      const qty = number(input.qty, 'un número entero de unidades', 1, true);
      if (!Array.isArray(input.materials) || (!input.materials.length && input.noMaterials !== true)) fail('Revisa la plantilla del producto.');
      const grouped = new Map();
      for (const c of input.materials) {
        if (!next.materials.some(m => m.id === c.materialId)) fail('Revisa la plantilla del producto.');
        grouped.set(c.materialId, roundQty((grouped.get(c.materialId) || 0) + quantity(c.qty)));
      }
      if (input.noMaterials && grouped.size) fail('Revisa la plantilla del producto.');
      result.template = {qty, materials:[...grouped].map(([materialId,qty])=>({materialId,qty}))};
    } else if (command === 'purchase') {
      const chosen = input.materialId ? next.materials.find(m => m.id === input.materialId) : null;
      if (input.materialId && !chosen) fail('El material ya no está disponible.');
      const n = chosen ? chosen.name : name(input.name), qty = quantity(input.qty), paymentCents = cents(input.payment);
      if (!units.includes(input.unit)) fail('Elige una unidad.');
      let material = chosen || next.materials.find(m => normalize(m.name) === normalize(n));
      if (material && material.unit !== input.unit) fail('Este material usa {unit}. Mantén esa unidad; no se convierten unidades automáticamente.', {unit:material.unit});
      if (!material) { material = {...event(next, 'material'), name: n, unit: input.unit, qty: 0, valueCents: 0}; next.materials.push(material); }
      const received=input.received!==false, paid=input.paid!==false;
      if(received) {material.qty = roundQty(material.qty + qty); material.valueCents += paymentCents;}
      result = {...event(next, 'purchase'), materialId: material.id, qty, costCents:paymentCents, paymentCents:paid?paymentCents:0, status:received?'received':'pending', expectedDate:input.expectedDate?calendarDate(input.expectedDate):'', reference:reference(input.reference)};
      if(received)result.receivedAt=localDate(); next.purchases.push(result);
    } else if (command === 'produce') {
      const p = product(next, input.productId), qty = number(input.qty, 'un número entero de unidades', 1, true);
      const timing = timeInput(input, 'el tiempo total en minutos');
    const timeSeconds = timing.seconds;
      if (!Array.isArray(input.materials)) fail('Revisa los materiales.');
      if (!input.materials.length && input.noMaterials !== true) fail('Añade los materiales usados o marca que no se usaron materiales.');
      if (input.noMaterials && input.materials.length) fail('Revisa la selección de materiales.');
      const grouped = new Map();
      for (const c of input.materials) grouped.set(c.materialId, roundQty((grouped.get(c.materialId) || 0) + quantity(c.qty)));
      const consumptions = [];
      for (const [id, usedQty] of grouped) {
        const m = next.materials.find(m => m.id === id);
        if (!m) fail('El material ya no está disponible.');
        if (usedQty > m.qty) fail('No hay suficiente {name}: tienes {qty} {unit}.', {name:m.name,qty:m.qty,unit:m.unit});
        const costCents = usedQty === m.qty ? m.valueCents : Math.round(m.valueCents * usedQty / m.qty);
        consumptions.push({materialId: id, qty: usedQty, costCents, materialName: m.name, unit: m.unit});
      }
      for (const c of consumptions) { const m = next.materials.find(m => m.id === c.materialId); m.qty = roundQty(m.qty - c.qty); m.valueCents -= c.costCents; }
      const costCents = consumptions.reduce((sum, c) => sum + c.costCents, 0);
      result = {...event(next, 'batch'), productId: p.id, productName: p.name, qty, costCents, timeSeconds, timeKnown:timing.known, remainingQty: qty, remainingCostCents: costCents, remainingTimeSeconds: timeSeconds, consumptions, reference:reference(input.reference)};
      next.batches.push(result);
    } else if (command === 'resale') {
      const p=product(next,input.productId),qty=number(input.qty,'un número entero de unidades',1,true),costCents=cents(input.payment);
      result={...event(next,'batch'),source:'resale',productId:p.id,productName:p.name,qty,costCents,purchaseCents:costCents,timeSeconds:0,timeKnown:true,remainingQty:qty,remainingCostCents:costCents,remainingTimeSeconds:0,consumptions:[],reference:reference(input.reference)};next.batches.push(result);
    } else if (command === 'cancelPurchase') {
      result=activeRecord(next.purchases,input.id,'La compra');const m=next.materials.find(m=>m.id===result.materialId);
      if(purchaseHasDependentProduction(next,result))fail('El material de esta compra ya se utilizó o pudo utilizarse en una fabricación posterior. Corrige primero la fabricación relacionada.');
      if(result.status!=='pending'){m.qty=roundQty(m.qty-result.qty);m.valueCents-=result.costCents??result.paymentCents;}result.cancelled=true;result.cancelledAt=new Date().toISOString();
    } else if (command === 'receivePurchase') {
      result=activeRecord(next.purchases,input.id,'La compra');if(result.status!=='pending')fail('La entrega ya está registrada.');
      const m=next.materials.find(m=>m.id===result.materialId);m.qty=roundQty(m.qty+result.qty);m.valueCents+=result.costCents;result.status='received';result.receivedAt=calendarDate(input.date||localDate());if(result.receivedAt>localDate())fail('La fecha de pago no puede ser futura.');
    } else if (command === 'payPurchase') {
      result=activeRecord(next.purchases,input.id,'La compra');if(result.paymentCents)fail('El pago ya está registrado.');result.paymentCents=result.costCents;result.paidAt=calendarDate(input.date||localDate());
    } else if (['expense','editExpense','cancelExpense','recurring','stopRecurring','skipRecurring'].includes(command)) {
      result=expenseCommand(next,command,input);
    } else if (command === 'editResale') {
      result=editResale(next,input);
    } else if (command === 'sellCart') {
      result=cartSale(next,input);
    } else if (command === 'editCart') {
      result=cartSale(next,input,activeRecord(next.sales,input.id,'El registro de venta'));
    } else if (command === 'sell') {
      const p = product(next, input.productId), qty = number(input.qty, 'un número entero de unidades', 1, true), paymentCents = cents(input.payment);
      const timing = timeInput(input, 'el tiempo adicional de venta en minutos');
    const sellingSeconds = timing.seconds;
      if (qty > stock(next, p.id)) fail('No hay suficientes productos terminados. Unidades disponibles: {qty}.', {qty:stock(next,p.id)});
      let needed = qty; const allocations = [];
      for (const b of next.batches.filter(b => !b.cancelled && b.productId === p.id && b.remainingQty > 0).sort((a, b) => a.sequence - b.sequence)) {
        const take = Math.min(needed, b.remainingQty);
        const costCents = take === b.remainingQty ? b.remainingCostCents : Math.min(b.remainingCostCents, Math.round(b.costCents * take / b.qty));
        const productionSeconds = take === b.remainingQty ? b.remainingTimeSeconds : Math.min(b.remainingTimeSeconds, Math.round(b.timeSeconds * take / b.qty));
        allocations.push({batchId: b.id, qty: take, costCents, productionSeconds, productionTimeKnown:productionTimeKnown(b)});
        b.remainingQty -= take; b.remainingCostCents -= costCents; b.remainingTimeSeconds -= productionSeconds;
        needed -= take; if (!needed) break;
      }
      result = {...event(next, 'sale'), productId: p.id, productName: p.name, qty, paymentCents, sellingSeconds, timeKnown:input.timeKnown !== false, allocations}; next.sales.push(result);
    } else if (command === 'cancelSale') {
      result = next.sales.find(s => s.id === input.id);
      if (!result || result.cancelled) fail('Esta venta ya no está activa.');
      for (const a of result.allocations) { const b = next.batches.find(b => b.id === a.batchId); b.remainingQty += a.qty; b.remainingCostCents += a.costCents; b.remainingTimeSeconds += a.productionSeconds; }
      result.cancelled = true; result.cancelledAt = new Date().toISOString();
    } else if (command === 'cancelProduction') {
      result = next.batches.find(b => b.id === input.id);
      if (!result || result.cancelled) fail('Esta fabricación ya no está activa.');
      if (next.sales.some(s => !s.cancelled && s.allocations.some(a => a.batchId === result.id))) fail('Esta fabricación tiene ventas. Anula primero esas ventas si quieres corregirla.');
      for (const c of result.consumptions) { const m = next.materials.find(m => m.id === c.materialId); m.qty = roundQty(m.qty + c.qty); m.valueCents += c.costCents; }
      result.cancelled = true; result.cancelledAt = new Date().toISOString(); result.remainingQty = result.remainingCostCents = result.remainingTimeSeconds = 0;
    } else if (command === 'editSale') result = editSale(next, input);
    else if (command === 'editProduction') result = editProduction(next, input);
    else if (command === 'editPurchase') result = editPurchase(next, input);
    else fail('Operación no disponible.');
    validate(next);
    return {state: next, result};
  }
  // Legacy selling-time fields remain valid stored data, but do not enter this indicator.
  // Allocate each product's receipts across its FIFO units before selecting eligible production.
  function saleTotals(sale, state) {
    const costCents = sale.allocations.reduce((sum,a)=>sum+a.costCents,0);
    const productionSeconds = sale.allocations.reduce((sum,a)=>sum+a.productionSeconds,0);
    const lines=sale.items||[{productId:sale.productId,paymentCents:sale.paymentCents}];
    let hourlyNetCents=0, hourlySeconds=0, hourlyRevenueCents=0, hourlyCostCents=0, hourlyQty=0, excludedCount=0, unknownCount=0, manufacturedCount=0;
    for(const line of lines) {
      const allocations=sale.allocations.filter(a=>!state || state.batches.find(b=>b.id===a.batchId)?.productId===line.productId);
      const payments=splitAmount(line.paymentCents,allocations.map(a=>a.qty));
      allocations.forEach((a,i)=>{
        const batch=state?.batches.find(b=>b.id===a.batchId);
        if(batch?.source==='resale')return;
        manufacturedCount++;
        const known=batch?productionTimeKnown(batch):(a.productionTimeKnown??a.productionSeconds>0);
        if(!known)unknownCount++;
        if(!known || a.productionSeconds<=0){excludedCount++;return;}
        hourlyQty+=a.qty;hourlyRevenueCents+=payments[i];hourlyCostCents+=a.costCents;
        hourlyNetCents+=payments[i]-a.costCents;hourlySeconds+=a.productionSeconds;
      });
    }
    return {costCents,productionSeconds,seconds:hourlySeconds,timeComplete:unknownCount===0,
      netCents:sale.paymentCents-costCents,hourlyNetCents,hourlyRevenueCents,hourlyCostCents,
      hourlySeconds,hourlyQty,excludedCount,unknownCount,manufacturedCount,
      hourlyCents:hourlySeconds>0?hourlyNetCents*3600/hourlySeconds:null};
  }
  function hourlySummary(state) {
    const rows=state.sales.filter(s=>!s.cancelled).map(s=>saleTotals(s,state));
    const incomplete=rows.filter(s=>!s.timeComplete).length;
    const seconds=rows.reduce((sum,s)=>sum+s.hourlySeconds,0),netCents=rows.reduce((sum,s)=>sum+s.hourlyNetCents,0);
    return {count:rows.length,incomplete,seconds,hourlyCents:seconds>0?netCents*3600/seconds:null};
  }
  function templateMaterials(state, productId, qty) {
    const p = product(state, productId);
    if (!p.template) fail('Este producto todavía no tiene plantilla.');
    const units = number(qty, 'un número entero de unidades', 1, true);
    return p.template.materials.map(c => ({materialId:c.materialId, qty:quantity(c.qty * units / p.template.qty)}));
  }
  // A suggestion for a new event, never a copy of old costs or identity.
  function productionDraft(state, productId) {
    const p = product(state, productId);
    const last = state.batches.filter(b => !b.cancelled && b.source!=='resale' && b.productId === productId).sort((a,b)=>b.sequence-a.sequence)[0];
    if (last) return {source:'production', sourceId:last.id, qty:last.qty,
      minutes:productionTimeKnown(last)?last.timeSeconds/60:null, timeKnown:productionTimeKnown(last),
      noMaterials:!last.consumptions.length, materials:last.consumptions.map(c=>({materialId:c.materialId,qty:c.qty}))};
    // Preserve previously saved material templates as initial suggestions only.
    if (p.template) return {source:'template', qty:p.template.qty, minutes:null, timeKnown:false,
      noMaterials:!p.template.materials.length, materials:p.template.materials.map(c=>({materialId:c.materialId,qty:c.qty}))};
    return null;
  }

  function reference(value) {if(value===undefined)return '';if(typeof value!=='string'||value.length>100)fail('Revisa la referencia.');return value.trim();}
  function localDate(now=new Date()) {return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');}
  function calendarDate(value) {
    if(typeof value!=='string'||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'9999-12-31'||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)fail('Indica una fecha válida.');return value;
  }
  function monthlyDate(rule,index) {
    const [y,m,d]=rule.startDate.split('-').map(Number),a=new Date(Date.UTC(y,m-1+index,1,12));
    const last=new Date(Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+1,0,12)).getUTCDate();
    return [a.getUTCFullYear(),String(a.getUTCMonth()+1).padStart(2,'0'),String(Math.min(d,last)).padStart(2,'0')].join('-');
  }
  function dueExpenses(state,today=localDate()) {
    calendarDate(today);const due=[];
    for(const rule of state.recurring||[])if(!rule.cancelled) {
      const a=rule.startDate.split('-').map(Number),b=today.split('-').map(Number),months=(b[0]-a[0])*12+b[1]-a[1];
      if(months>2400)fail('Revisa la fecha de inicio.');
      for(let i=0;i<=months;i++) {const dueDate=monthlyDate(rule,i);
        if(dueDate<=today && !(rule.skippedDates||[]).includes(dueDate) && !(state.expenses||[]).some(e=>!e.cancelled&&e.ruleId===rule.id&&e.dueDate===dueDate))due.push({ruleId:rule.id,dueDate,name:rule.name,paymentCents:rule.paymentCents});
      }
    }
    return due.sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||a.ruleId.localeCompare(b.ruleId));
  }
  function validateExpenses(state) {
    const keys=new Set();
    for(const r of state.recurring||[]) {if(typeof r.paymentCents!=='number')fail('Un valor guardado no es numérico.');calendarDate(r.startDate);number(r.paymentCents,'el importe',1,true);if(!Array.isArray(r.skippedDates))fail('Revisa el gasto mensual.');for(const d of r.skippedDates) {calendarDate(d);if(!isOccurrence(r,d))fail('Revisa el mes.');}if(new Set(r.skippedDates).size!==r.skippedDates.length)fail('Revisa el mes.');}
    for(const e of state.expenses||[]) {
      if(typeof e.paymentCents!=='number')fail('Un valor guardado no es numérico.');
      number(e.paymentCents,'el importe',1,true);calendarDate(e.paidDate);
      if(e.ruleId) {const r=(state.recurring||[]).find(r=>r.id===e.ruleId);if(!r||!isOccurrence(r,e.dueDate))fail('Revisa el gasto mensual.');const key=e.ruleId+':'+e.dueDate;if(!e.cancelled){if(keys.has(key)||r.skippedDates.includes(e.dueDate))fail('Este mes ya está registrado.');keys.add(key);}}
    }
  }
  function isOccurrence(r,d) {calendarDate(d);const a=r.startDate.split('-').map(Number),b=d.split('-').map(Number),i=(b[0]-a[0])*12+b[1]-a[1];return i>=0&&i<=2400&&monthlyDate(r,i)===d;}
  function expenseCommand(next,command,input) {
    if(command==='recurring') {const r={...event(next,'recurring'),name:name(input.name),paymentCents:cents(input.payment),startDate:calendarDate(input.startDate),skippedDates:[]};if(r.startDate<localDate(new Date(new Date().getFullYear()-20,0,1)))fail('Revisa la fecha de inicio.');next.recurring.push(r);return r;}
    if(command==='stopRecurring') {const r=activeRecord(next.recurring,input.id,'El gasto mensual');r.cancelled=true;return r;}
    if(command==='skipRecurring') {const r=activeRecord(next.recurring,input.ruleId,'El gasto mensual'),d=calendarDate(input.dueDate);if(!dueExpenses(next,input.today||localDate()).some(x=>x.ruleId===r.id&&x.dueDate===d))fail('Este mes ya está registrado.');r.skippedDates.push(d);return r;}
    if(command==='cancelExpense') {const e=activeRecord(next.expenses,input.id,'El gasto');e.cancelled=true;e.cancelledAt=new Date().toISOString();return e;}
    const paidDate=calendarDate(input.paidDate||localDate());if(paidDate>localDate())fail('La fecha de pago no puede ser futura.');
    if(command==='editExpense') {const e=activeRecord(next.expenses,input.id,'El gasto');revised(e);Object.assign(e,{name:name(input.name),paymentCents:cents(input.payment),paidDate});return e;}
    let rule;
    if(input.ruleId) {rule=activeRecord(next.recurring,input.ruleId,'El gasto mensual');if(!dueExpenses(next,localDate()).some(x=>x.ruleId===rule.id&&x.dueDate===input.dueDate))fail('Este mes ya está registrado.');}
    const e={...event(next,'expense'),name:name(input.name),paymentCents:cents(input.payment),paidDate,...(rule?{ruleId:rule.id,dueDate:input.dueDate}:{})};next.expenses.push(e);return e;
  }
  function editResale(next,input) {
    const b=activeRecord(next.batches,input.id,'La compra');if(b.source!=='resale')fail('Revisa la compra.');
    const qty=number(input.qty,'un número entero de unidades',1,true),costCents=cents(input.payment),linked=next.sales.filter(s=>!s.cancelled).flatMap(s=>s.allocations).filter(a=>a.batchId===b.id),sold=linked.reduce((s,a)=>s+a.qty,0);
    if(qty<sold)fail('La cantidad no puede ser menor que las unidades vendidas.');
    for(const sale of next.sales.filter(s=>!s.cancelled&&s.allocations.some(a=>a.batchId===b.id)))revised(sale);
    revised(b);Object.assign(b,{qty,costCents,purchaseCents:costCents,remainingQty:qty,remainingCostCents:costCents,reference:reference(input.reference)});
    for(const a of linked){a.costCents=a.qty===b.remainingQty?b.remainingCostCents:Math.min(b.remainingCostCents,Math.round(costCents*a.qty/qty));b.remainingQty-=a.qty;b.remainingCostCents-=a.costCents;}return b;
  }

  function totals(state) {
    const sales = state.sales.filter(s => !s.cancelled);
    const incomingCents = sales.reduce((s, a) => s + a.paymentCents, 0);
    const outgoingCents = state.purchases.filter(p=>!p.cancelled).reduce((s, p) => s + p.paymentCents, 0) + state.batches.filter(b=>!b.cancelled&&b.source==='resale').reduce((sum,b)=>sum+b.purchaseCents,0) + (state.expenses||[]).filter(e=>!e.cancelled).reduce((sum,e)=>sum+e.paymentCents,0);
    return {incomingCents, outgoingCents, cashCents: incomingCents - outgoingCents};
  }
  return {VERSION, units, empty, validate, apply, purchaseHasDependentProduction, stock, saleTotals, totals, hourlySummary, templateMaterials, productionTimeKnown, productionDraft, cartQuote, priceSuggestion, saleLineTotals, saleAvailability, localDate, dueExpenses};
});
