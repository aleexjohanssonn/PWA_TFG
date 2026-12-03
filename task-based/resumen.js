/* Resumen / Summary decision-support module for PWA_TFG/task-based/.
   Read-only pure analytics over pwa_tfg_tasks_v1 via BatchCore helpers. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ResumenModule = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DAY = 86400000, r6 = v => Math.round(v * 1e6) / 1e6;
  const svg = d => `<svg class="resumen-ico" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    urgent: svg('<path d="M8 1.5L14.5 13.5H1.5Z"/><path d="M8 6v3.5M8 11.5v.5"/>'),
    attention: svg('<circle cx="8" cy="8" r="6.5"/><path d="M8 4.8v3.8M8 11.2v.4"/>'),
    ok: svg('<circle cx="8" cy="8" r="6.5"/><path d="M5.2 8.2L7.1 10.1L11 6"/>'),
    info: svg('<circle cx="8" cy="8" r="6.5"/><path d="M8 7.2v4M8 4.8v.4"/>'),
    clock: svg('<circle cx="8" cy="8" r="6.5"/><path d="M8 4.5V8l2.5 1.5"/>'),
    chevDown: svg('<path d="M4 6l4 4 4-4"/>'),
    chevUp: svg('<path d="M4 10l4-4 4 4"/>')
  };
  const ESC = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  const escapeHtml = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ESC[c]);
  const formatHours = s => !Number.isFinite(s) || s <= 0 ? '0' : String(Math.round(s / 36) / 100);
  const formatDays = d => !Number.isFinite(d) || d < 0 ? '0' : String(Math.round(d * 10) / 10);
  const formatQty = q => !Number.isFinite(q) ? '0' : String(Math.round(q * 100) / 100);
  const formatMoney = c => !Number.isFinite(c) ? '$0.00' : (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  const median = vals => { if (!vals.length) return 0; const s = vals.slice().sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const pctRound = (num, den) => { if (!den || den <= 0) return null; const v = Math.round((num * 100) / den); return Object.is(v, -0) ? 0 : v; };
  const lerp = (a, b, t) => Math.round(a + (b - a) * t);
  const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
  function roundBuyQty(need, unit) {
    if (!Number.isFinite(need) || need <= 0) return 0;
    const stepUp = s => r6(Math.ceil(r6(need / s)) * s);
    if (unit === 'unidades') return need <= 25 ? Math.ceil(need) : need <= 100 ? stepUp(5) : stepUp(10);
    if (unit === 'gramos') return need < 1 ? Math.max(0.1, stepUp(0.1)) : need < 10 ? Math.ceil(need) : need < 50 ? stepUp(5) : need < 100 ? stepUp(25) : need < 500 ? stepUp(50) : stepUp(100);
    return need < 0.1 ? Math.max(0.01, stepUp(0.01)) : need < 1 ? stepUp(0.1) : need < 5 ? stepUp(0.5) : need < 25 ? Math.ceil(need) : stepUp(5);
  }
  function hourlyBarColor(hourlyCents, avg) {
    if (hourlyCents === null) return null;
    if (hourlyCents <= 0) return hsl(0, 68, 50);
    if (!avg || avg <= 0) return hsl(92, 34, 52);
    const ratio = hourlyCents / avg;
    const stops = [[0.45, 0, 68, 50], [0.85, 45, 72, 47], [1.0, 92, 34, 52], [1.5, 148, 70, 34]];
    if (ratio <= stops[0][0]) return hsl(stops[0][1], stops[0][2], stops[0][3]);
    for (let i = 1; i < stops.length; i++) {
      if (ratio <= stops[i][0]) {
        const [r0, h0, s0, l0] = stops[i - 1], [r1, h1, s1, l1] = stops[i];
        const t = (ratio - r0) / (r1 - r0);
        return hsl(lerp(h0, h1, t), lerp(s0, s1, t), lerp(l0, l1, t));
      }
    }
    return hsl(148, 70, 34);
  }

  function computeResumenModel(state, Core, opts) {
    const o = opts || {}, periodDays = o.periodDays === 'all' ? 'all' : o.periodDays === 30 ? 30 : 7;
    const metric = o.metric === 'margin' || o.metric === 'revenue' ? o.metric : 'hourly';
    const expanded = o.expanded === true;
    const now = Number.isFinite(o.nowMs) ? o.nowMs : Date.now();
    const toLocalDay = typeof Core.localDate === 'function'
      ? d => Core.localDate(d)
      : d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    const nowDate = new Date(now), todayDay = toLocalDay(nowDate);
    const shiftLocalDay = delta => toLocalDay(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + delta));
    const products = (state.products || []).filter(p => !p.cancelled);
    const materials = (state.materials || []).filter(m => !m.cancelled);
    const matMap = new Map(materials.map(m => [m.id, m]));
    const purchases = [], pendingByMat = new Map(), lastBuy = new Map(), batches = [], batchMap = new Map(), prodIds = new Set(), sales = [], soldIds = new Set();
    let readyUnitsTotal = 0, tiedUpFinishedCostCents = 0, minBatch = Infinity, minSale = Infinity;

    for (const p of (state.purchases || [])) {
      const ts = p.cancelled ? NaN : Date.parse(p.createdAt);
      if (!Number.isFinite(ts)) continue;
      purchases.push({row:p, ts, day:toLocalDay(new Date(ts))});
      if (p.status === 'pending' && p.qty > 0) pendingByMat.set(p.materialId, r6((pendingByMat.get(p.materialId) || 0) + p.qty));
      if (p.qty > 0 && (!lastBuy.has(p.materialId) || p.sequence > lastBuy.get(p.materialId).sequence)) lastBuy.set(p.materialId, p);
    }
    for (const b of (state.batches || [])) {
      const ts = b.cancelled ? NaN : Date.parse(b.createdAt);
      if (!Number.isFinite(ts)) continue;
      batches.push({row:b, ts, day:toLocalDay(new Date(ts))}); batchMap.set(b.id, b); prodIds.add(b.productId);
      readyUnitsTotal += b.remainingQty || 0;
      if (b.remainingQty > 0) tiedUpFinishedCostCents += b.remainingCostCents || 0;
      if (b.source !== 'resale' && ts < minBatch) minBatch = ts;
    }
    for (const s of (state.sales || [])) {
      const ts = s.cancelled ? NaN : Date.parse(s.createdAt);
      if (!Number.isFinite(ts)) continue;
      sales.push({row:s, ts, day:toLocalDay(new Date(ts))});
      if (ts < minSale) minSale = ts;
      if (Array.isArray(s.items)) s.items.forEach(i => soldIds.add(i.productId));
      else if (s.productId) soldIds.add(s.productId);
    }

    const {incomingCents, outgoingCents, cashCents} = Core.totals(state);
    const resaleOnly = id => batches.some(e => e.row.productId === id && e.row.source === 'resale') && !batches.some(e => e.row.productId === id && e.row.source !== 'resale');
    const unitCost = m => m.qty > 0 ? m.valueCents / m.qty : (lastBuy.has(m.id) ? (lastBuy.get(m.id).costCents ?? lastBuy.get(m.id).paymentCents) / lastBuy.get(m.id).qty : null);

    function earnings(days) {
      const allTime = days === 'all', curStartDay = allTime ? '' : shiftLocalDay(-(days - 1)), priorStartDay = allTime ? '' : shiftLocalDay(-(2 * days - 1)), curSales = [], priorSales = [];
      const inWindow = day => allTime || (day >= curStartDay && day <= todayDay);
      for (const e of sales) {
        if (inWindow(e.day)) curSales.push(e.row);
        else if (e.day >= priorStartDay && e.day < curStartDay) priorSales.push(e.row);
      }
      let purchaseOutCents = 0;
      for (const e of purchases) {
        const paidDay = e.row.paidAt || e.day;
        if (inWindow(paidDay)) purchaseOutCents += e.row.paymentCents;
      }
      for (const e of batches) if (e.row.source === 'resale' && inWindow(e.day)) purchaseOutCents += e.row.purchaseCents;
      let otherExpensesCents=0;
      for (const e of (state.expenses || [])) {
        if(e.cancelled || !e.paidDate)continue;
        if(inWindow(e.paidDate))otherExpensesCents+=e.paymentCents;
      }
      const expenseOutCents=purchaseOutCents+otherExpensesCents;
      if (!curSales.length) return {empty:true, windowDays:days, readyUnitsTotal, salesCount:0, salesInCents:0, cashChangeCents:expenseOutCents ? -expenseOutCents : 0, purchaseOutCents, otherExpensesCents, expenseOutCents, salesBarPct:0, purchaseBarPct:0, expenseBarPct:expenseOutCents?100:0, curSales};
      let hourlyNetCents=0, hourlyRevenueCents=0, hourlyCostCents=0, netCents = 0, salesInCents = 0, attributedSeconds = 0, incompleteCount = 0, hasLossSale = false, lossProductName = null;
      for (const s of curSales) {
        const t = Core.saleTotals(s, state);
        netCents += t.netCents; salesInCents += s.paymentCents; attributedSeconds += t.hourlySeconds; hourlyNetCents+=t.hourlyNetCents; hourlyRevenueCents+=t.hourlyRevenueCents; hourlyCostCents+=t.hourlyCostCents;
        if (!t.timeComplete) incompleteCount++;
        if (t.netCents <= 0 && !hasLossSale) { hasLossSale = true; lossProductName = s.productName; }
      }
      const timeState = attributedSeconds ? (incompleteCount?'partial':'complete') : incompleteCount?'incomplete':'zero_recorded';
      const avgHourlyCents = attributedSeconds>0 ? Math.round((hourlyNetCents * 3600) / attributedSeconds) : null;
      const priorNetCents = priorSales.length ? priorSales.reduce((a, s) => a + Core.saleTotals(s, state).netCents, 0) : null;
      const deltaPct = priorNetCents !== null && priorNetCents > 0 ? Math.round(((netCents - priorNetCents) / priorNetCents) * 100) : null;
      const status = netCents <= 0 ? 'red' : deltaPct !== null && deltaPct < -25 ? 'amber' : 'green';
      const maxFlow = Math.max(salesInCents, expenseOutCents, 1);
      return {empty:false, windowDays:days, status, netCents, hourlyNetCents, hourlyRevenueCents, hourlyCostCents, priorNetCents, deltaPct, salesInCents, purchaseOutCents, otherExpensesCents, expenseOutCents, attributedSeconds, incompleteCount, salesCount:curSales.length, cashChangeCents:salesInCents-expenseOutCents, timeState, avgHourlyCents, hasLossSale, lossProductName, readyUnitsTotal, salesBarPct:Math.round((salesInCents / maxFlow) * 100), purchaseBarPct:Math.round((purchaseOutCents / maxFlow) * 100), expenseBarPct:Math.round((expenseOutCents / maxFlow) * 100), curSales};
    }

    function ranking(curSales, avg, mtr, isExpanded) {
      const acc = new Map();
      for (const s of curSales) for (const l of Core.saleLineTotals(s, state)) {
        if(mtr==='hourly' && !l.manufacturedCount)continue;
        let r = acc.get(l.productId);
        if (!r) acc.set(l.productId, r = {productId:l.productId, name:l.productName, unitsSold:0, revenueCents:0, costCents:0, netCents:0, hourlyNetCents:0, hourlyQty:0, seconds:0, incomplete:false});
        r.unitsSold += l.qty; r.revenueCents += l.paymentCents; r.costCents += l.costCents; r.netCents += l.netCents; r.seconds += l.hourlySeconds; r.hourlyNetCents+=l.hourlyNetCents; r.hourlyQty+=l.hourlyQty;
        if (!l.timeComplete) r.incomplete = true;
      }
      const emptyRank = (reason, allRows) => ({empty:true, reason, metric:mtr, showHairline:false, hairlinePct:null, personalAvgHourlyCents:avg, personalAvgMarginPct:null, expanded:false, hiddenCount:0, topRows:[], bottomRows:[], visibleRows:[], top3:[], allRows});
      if (!acc.size) return emptyRank('none', []);
      const rows = [...acc.values()].map(r => {
        const finishedStock = Core.stock(state, r.productId), timeState = r.seconds ? (r.incomplete?'partial':'complete') : r.incomplete?'incomplete':'zero_recorded';
        const marginPct = pctRound(r.netCents, r.revenueCents);
        return {...r, finishedStock, stockTone:finishedStock <= 0 ? 'red' : finishedStock <= 2 ? 'amber' : 'green', timeState, hourlyCents:r.seconds>0 ? Math.round((r.hourlyNetCents * 3600) / r.seconds) : null, marginPct, payBarTone:'avg', payBarColor:null, marginBarTone:'avg', marginBarColor:null, busyWork:false, rank:0, barPct:0, isNegative:false};
      });
      if (rows.length === 1 && !(mtr === 'hourly' && rows[0].hourlyCents === null)) return emptyRank('one_more', rows);
      const medSec = median(rows.map(r => r.seconds)), hasAvg = avg !== null && avg > 0;
      const lo = hasAvg ? Math.round(0.75 * avg) : 0, hi = hasAvg ? Math.round(1.10 * avg) : 0;
      const totRevCents = rows.reduce((s, r) => s + r.revenueCents, 0), totNetCents = rows.reduce((s, r) => s + r.netCents, 0);
      const avgMarginRatio = totRevCents > 0 ? totNetCents / totRevCents : null, avgMarginPct = pctRound(totNetCents, totRevCents);
      const hasMarginAvg = avgMarginRatio !== null && avgMarginRatio > 0;
      for (const r of rows) {
        r.payBarColor = hourlyBarColor(r.hourlyCents, hasAvg ? avg : null);
        if (!hasAvg) r.payBarTone = r.hourlyCents === null ? 'neutral' : r.hourlyNetCents <= 0 ? 'red' : 'avg';
        else if (r.hourlyCents === null) r.payBarTone = 'neutral';
        else if (r.hourlyNetCents <= 0 || r.hourlyCents < lo) { r.payBarTone = 'red'; r.busyWork = r.unitsSold >= 3 && r.seconds >= medSec; }
        else r.payBarTone = r.hourlyCents >= hi ? 'green' : 'avg';
        const mr = r.revenueCents > 0 ? r.netCents / r.revenueCents : null;
        r.marginBarColor = hourlyBarColor(mr, hasMarginAvg ? avgMarginRatio : null);
        if (!hasMarginAvg) r.marginBarTone = mr === null ? 'neutral' : r.netCents <= 0 ? 'red' : 'avg';
        else if (mr === null) r.marginBarTone = 'neutral';
        else if (r.netCents <= 0 || mr < 0.75 * avgMarginRatio) r.marginBarTone = 'red';
        else r.marginBarTone = mr >= 1.10 * avgMarginRatio ? 'green' : 'avg';
      }
      rows.sort((a, b) => {
        if (mtr === 'hourly') {
          if ((a.hourlyCents !== null) !== (b.hourlyCents !== null)) return a.hourlyCents !== null ? -1 : 1;
          if (a.hourlyCents !== null && b.hourlyCents !== a.hourlyCents) return b.hourlyCents - a.hourlyCents;
        } else if (mtr === 'margin') {
          const am = a.revenueCents > 0 ? a.netCents / a.revenueCents : null, bm = b.revenueCents > 0 ? b.netCents / b.revenueCents : null;
          if ((am !== null) !== (bm !== null)) return am !== null ? -1 : 1;
          if (am !== null && bm !== am) return bm - am;
          if (b.netCents !== a.netCents) return b.netCents - a.netCents;
        } else if (mtr === 'revenue' && b.revenueCents !== a.revenueCents) return b.revenueCents - a.revenueCents;
        return a.name.localeCompare(b.name);
      });
      let rank = 0;
      rows.forEach(r => { r.rank = mtr === 'hourly' && r.hourlyCents === null ? null : ++rank; });
      const showHairline = mtr === 'hourly' ? hasAvg : mtr === 'margin' ? hasMarginAvg : false;
      const maxVal = mtr === 'hourly' ? Math.max(avg || 0, ...rows.map(r => Math.max(0, r.hourlyCents || 0)), 1)
        : mtr === 'margin' ? 1 : Math.max(...rows.map(r => r.revenueCents), 1);
      const hairlinePct = !showHairline ? null
        : mtr === 'hourly' ? Math.min(100, Math.round((avg / maxVal) * 100))
        : Math.max(0, Math.min(100, Math.round(avgMarginRatio * 100)));
      for (const r of rows) {
        const val = mtr === 'hourly' ? r.hourlyCents : mtr === 'margin' ? (r.revenueCents > 0 ? r.netCents / r.revenueCents : null) : r.revenueCents;
        r.barPct = val === null ? 0 : Math.max(0, Math.min(100, Math.round((val / maxVal) * 100)));
        r.isNegative = (mtr === 'hourly' && r.hourlyCents !== null && r.hourlyNetCents <= 0) || (mtr === 'margin' && r.marginPct !== null && r.netCents <= 0);
      }
      const top3 = rows.slice(0, 3), rankedRows = mtr === 'hourly' ? rows.filter(r => r.hourlyCents !== null) : rows;
      const unrankedRows = mtr === 'hourly' ? rows.filter(r => r.hourlyCents === null) : [];
      const split = rankedRows.length > 4, collapsible = split || unrankedRows.length > 0, exp = collapsible && !!isExpanded;
      const topRows = exp ? rows : split ? rankedRows.slice(0, 2) : rankedRows;
      const bottomRows = !exp && split ? rankedRows.slice(-2) : [];
      const visibleRows = exp ? rows : [...topRows, ...bottomRows], hiddenCount = rows.length - visibleRows.length;
      return {empty:false, reason:null, metric:mtr, showHairline, hairlinePct, personalAvgHourlyCents:avg, personalAvgMarginPct:avgMarginPct, expanded:exp, collapsible, hiddenCount, topRows, bottomRows, visibleRows, top3, allRows:rows};
    }

    function actions() {
      if (!products.length && !materials.length) return {empty:true, makeNext:[], buyNext:[], totalEstBuyCents:0, cashCents, showCashFooter:false, cashShortfall:false, allClear:false, showPartialReassurance:false};
      const burnStart = now - 14 * DAY, toneRank = t => t === 'red' ? 0 : t === 'amber' ? 1 : 2;
      const byUrgency = (a, b, k) => (toneRank(a.tone) - toneRank(b.tone)) || ((a.daysLeft ?? a[k]) - (b.daysLeft ?? b[k])) || a.name.localeCompare(b.name);
      const salesSpan = sales.length ? (now - minSale) / DAY : 0, useVel = salesSpan >= 7, sSales = Math.min(14, Math.max(7, Math.ceil(salesSpan))), u14 = new Map();
      for (const e of sales) if (e.ts >= burnStart && e.ts <= now) for (const l of Core.saleLineTotals(e.row, state)) u14.set(l.productId, (u14.get(l.productId) || 0) + l.qty);
      const makeNext = []; let hiddenP = 0;
      for (const p of products) {
        const st = Core.stock(state, p.id), sold14 = u14.get(p.id) || 0;
        let tone, daysLeft = null, batchQty = null;
        if (!useVel || !sold14) { if (!(prodIds.has(p.id) || soldIds.has(p.id)) || st > 2) { hiddenP++; continue; } tone = st <= 0 ? 'red' : 'amber'; }
        else { const perDay = sold14 / sSales; daysLeft = st / perDay; batchQty = Math.max(1, Math.ceil(7 * perDay - st)); if (st <= 0 || daysLeft <= 3) tone = 'red'; else if (daysLeft <= 7) tone = 'amber'; else { hiddenP++; continue; } }
        const isResaleOnly = resaleOnly(p.id), missingMaterials = [];
        const draft = isResaleOnly ? null : Core.productionDraft(state, p.id);
        let materialStatus = isResaleOnly ? 'resale' : 'no_recipe';
        if (!isResaleOnly && draft) {
          if (draft.noMaterials || !draft.materials.length) materialStatus = 'ready';
          else {
            const scale = draft.qty > 0 ? (batchQty || draft.qty) / draft.qty : 1;
            for (const req of draft.materials) {
              const mat = matMap.get(req.materialId), need = r6(req.qty * scale);
              if (!mat || mat.qty < need) {
                const deficit = r6(need - (mat ? mat.qty : 0)), pendingQty = pendingByMat.get(req.materialId) || 0;
                missingMaterials.push({materialId:req.materialId, name:mat ? mat.name : '?', deficit, pendingQty, uncoveredDeficit:Math.max(0, r6(deficit - pendingQty))});
              }
            }
            // Pending quantities explain the wait; they never make production available.
            materialStatus = !missingMaterials.length ? 'ready' : missingMaterials.every(m => m.uncoveredDeficit === 0) ? 'pending' : 'missing';
          }
        }
        makeNext.push({productId:p.id, name:p.name, stock:st, daysLeft, batchQty, tone, materialStatus, missingMaterials});
      }
      makeNext.sort((a, b) => byUrgency(a, b, 'stock'));

      const prodSpan = Number.isFinite(minBatch) ? (now - minBatch) / DAY : 0, useBurn = prodSpan >= 7, sProd = Math.min(14, Math.max(7, Math.ceil(prodSpan))), m14 = new Map();
      for (const e of batches) if (e.ts >= burnStart && e.ts <= now) for (const c of (e.row.consumptions || [])) m14.set(c.materialId, r6((m14.get(c.materialId) || 0) + c.qty));
      const buyNext = []; let hiddenM = 0;
      for (const m of materials) {
        const used14 = m14.get(m.id) || 0, pendingQty = pendingByMat.get(m.id) || 0;
        let tone, daysLeft = null, buyQty = null, estCostCents = null, pendingCovered = false, awaitingDelivery = false;
        if (!useBurn || !used14) {
          if (m.qty > 2) { hiddenM++; continue; }
          // With insufficient history, a generic low-stock threshold cannot prove
          // that an existing order is too small. Show the delivery, not a duplicate buy prompt.
          // Concrete production deficits are checked separately in makeNext.
          if (pendingQty > 0) { awaitingDelivery = true; tone = 'info'; }
          else tone = m.qty <= 0 ? 'red' : 'amber';
        } else {
          const perDay = used14 / sProd, rawNeed = Math.max(0, 7 * perDay - m.qty), uc = unitCost(m);
          daysLeft = m.qty / perDay;
          if (m.qty <= 0 || daysLeft <= 3) tone = 'red';
          else if (daysLeft <= 7) tone = 'amber';
          else { hiddenM++; continue; }
          if (pendingQty > 0 && pendingQty >= rawNeed) {
            pendingCovered = true; tone = 'info'; buyQty = null; estCostCents = null;
          } else {
            const uncoveredNeed = Math.max(0, r6(rawNeed - pendingQty));
            buyQty = roundBuyQty(uncoveredNeed, m.unit);
            estCostCents = uc !== null && buyQty > 0 ? Math.round(buyQty * uc) : null;
          }
        }
        buyNext.push({materialId:m.id, name:m.name, unit:m.unit, qty:m.qty, pendingQty, pendingCovered, awaitingDelivery, daysLeft, buyQty, estCostCents, tone});
      }
      buyNext.sort((a, b) => byUrgency(a, b, 'qty'));
      const priced = buyNext.filter(x => !x.pendingCovered && x.estCostCents !== null && x.estCostCents > 0);
      const totalEstBuyCents = priced.reduce((s, x) => s + x.estCostCents, 0), showCashFooter = priced.length > 0;
      const allClear = !makeNext.length && !buyNext.length;
      return {empty:false, makeNext, buyNext, totalEstBuyCents, cashCents, showCashFooter, cashShortfall:showCashFooter && totalEstBuyCents > cashCents, allClear, showPartialReassurance:!allClear && (hiddenP > 0 || hiddenM > 0)};
    }

    function coach(w2, w3, c4) {
      const C1_BADGE = {red:'Urgente', amber:'Atención', green:'Bien', info:'Bien'};
      const c1 = (code, tone, extra, badgeKey) => ({code, tone, badgeKey:badgeKey || C1_BADGE[tone], ...extra});
      if (!sales.length) return c1('EMPTY', 'info', {showHomeCta:true}, 'Empezar');
      if (!w2.empty && w2.hasLossSale) return c1('P1_LOSS_SALE', 'red', {product:w2.lossProductName});
      const rMake = c4.makeNext.find(x => x.tone === 'red' && x.materialStatus !== 'pending');
      if (rMake) {
        if (rMake.materialStatus === 'resale') return c1('P1_BUY_RESALE', 'red', {product:rMake.name, qty:rMake.stock, batchQty:rMake.batchQty});
        if (rMake.materialStatus === 'missing') return c1('P1_BUY_FIRST_TO_MAKE', 'red', {product:rMake.name, qty:rMake.stock, material:rMake.missingMaterials.find(m => m.uncoveredDeficit > 0).name, batchQty:rMake.batchQty || 1});
        if (rMake.daysLeft !== null && rMake.batchQty !== null) return c1('P1_MAKE_NOW', 'red', {product:rMake.name, qty:rMake.stock, days:formatDays(rMake.daysLeft), batchQty:rMake.batchQty});
        return c1('P1_MAKE_FALLBACK', 'red', {product:rMake.name});
      }
      const rBuy = c4.buyNext.find(x => x.tone === 'red' && !x.pendingCovered);
      if (rBuy) {
        if (rBuy.daysLeft !== null && rBuy.estCostCents !== null) return c1('P1_BUY_NOW', 'red', {material:rBuy.name, qty:rBuy.qty, unit:rBuy.unit, days:formatDays(rBuy.daysLeft), buyQty:rBuy.buyQty, costCents:rBuy.estCostCents});
        return c1('P1_BUY_FALLBACK', 'red', {material:rBuy.name, qty:rBuy.qty, unit:rBuy.unit});
      }
      const waiting = c4.makeNext.find(x => x.tone === 'red' && x.materialStatus === 'pending');
      if (waiting) return c1('P1_DELIVERY_PENDING', 'info', {product:waiting.name}, 'Entrega pendiente');
      if (c4.cashShortfall) {
        return cashCents < 0 && tiedUpFinishedCostCents > 0
          ? c1('P2_NEGATIVE_CASH_TIED_UP', 'amber', {cashCents, tiedUpCents:tiedUpFinishedCostCents, costCents:c4.totalEstBuyCents})
          : c1('P2_RESTOCK_LIQUIDITY', 'amber', {costCents:c4.totalEstBuyCents, cashCents});
      }
      let shift = null;
      for (const p of products) {
        const d = Core.productionDraft(state, p.id), b = d && d.source === 'production' && !d.noMaterials && d.materials.length ? batchMap.get(d.sourceId) : null;
        if (!b || b.costCents <= 0 || b.qty <= 0 || d.qty <= 0) continue;
        let live = 0, miss = false;
        for (const req of d.materials) { const mat = matMap.get(req.materialId), uc = mat ? unitCost(mat) : null; if (uc === null) { miss = true; break; } live += req.qty * uc; }
        if (miss) continue;
        const oldU = Math.round(b.costCents / b.qty), newU = Math.round(live / d.qty);
        const pct = oldU > 0 ? Math.round(((newU - oldU) / oldU) * 100) : 0;
        if (pct > 15 && (!shift || pct > shift.pct)) shift = {product:p.name, pct, oldUnitCents:oldU, newUnitCents:newU};
      }
      if (shift) return c1('P3_COST_SHIFT', 'amber', shift);
      if (!w2.empty && w2.timeState === 'complete' && !w3.empty) {
        const busy = w3.allRows.find(r => r.busyWork), top = w3.top3[0];
        if (busy && top && busy.productId !== top.productId) return c1('P3_BUSY_WORK', 'amber', {product:busy.name, rateCents:busy.hourlyCents, avgRateCents:w2.avgHourlyCents, topProduct:top.name});
      }
      if (w2.empty) return c1('P4_NO_SALES_7D', 'info');
      if (w2.deltaPct !== null && w2.deltaPct < -25) return c1('P4_PERIOD_DROP', 'amber', {pct:Math.abs(w2.deltaPct)});
      if(w2.curSales.every(s=>Core.saleTotals(s,state).manufacturedCount===0))return c1('P4_RESALE_OK','green');
      if (w2.timeState === 'zero_recorded') return c1('P4_ZERO_TIME_OK', 'green');
      if (w2.avgHourlyCents === null) return c1('P4_INCOMPLETE_TIME_OK', 'green');
      const top = (!w3.empty && w3.top3[0] && w3.top3[0].hourlyCents !== null) ? w3.top3[0] : w3.allRows.find(r => r.hourlyCents !== null);
      return top ? c1(resaleOnly(top.productId) ? 'P4_TOP_RESALE' : 'P4_TOP_PRODUCT', 'green', {product:top.name, rateCents:top.hourlyCents, qty:top.finishedStock}) : c1('P4_INCOMPLETE_TIME_OK', 'green');
    }

    const w2 = earnings(7), a2 = periodDays === 7 ? w2 : earnings(periodDays);
    const w3 = ranking(w2.curSales, w2.empty ? null : w2.avgHourlyCents, 'hourly', false);
    const a3 = periodDays === 7 && metric === 'hourly' && !expanded ? w3 : ranking(a2.curSales, a2.empty ? null : a2.avgHourlyCents, metric, expanded);
    const card4 = actions(), card1 = coach(w2, w3, card4);
    const {curSales: _s, ...card2} = a2;
    const includesResale = batches.some(e => e.row.source === 'resale');
    return {periodDays, metric, expanded:a3.expanded, incomingCents, outgoingCents, cashCents, readyUnitsTotal, tiedUpFinishedCostCents, includesResale, card1, card2, card3:a3, card4};
  }

  const BADGE = {red:['badge-agotado',ICONS.urgent], amber:['badge-alerta',ICONS.attention], green:['badge-ok',ICONS.ok], info:['resumen-badge-info',ICONS.info], clock:['badge-agotado',ICONS.clock]};
  const CARD1_COPY = {
    P1_BUY_RESALE: ['Quedan pocas unidades de {product} ({qty} listos).', 'Próximo paso: Revisa una compra de {product} para revender.'],
    P4_TOP_RESALE: ['{product} tiene el mejor rendimiento por hora de fabricación ({rate}/h) y tienes {qty} listos.', 'Próximo paso: Prioriza vender y reponer {product} esta semana.'],
    EMPTY: ['Aún no hay ventas registradas para analizar tu negocio.', 'Próximo paso: Registra tu primera compra, fabricación o venta.'],
    P1_LOSS_SALE: ['Al menos una venta de los últimos 7 días no cubrió el coste de productos.', 'Próximo paso: Revisa el precio de venta de {product} antes de vender más.'],
    P1_DELIVERY_PENDING: ['La fabricación de {product} está pendiente de una entrega de materiales.', 'Próximo paso: Confirma la recepción en Inventario cuando lleguen los materiales.'],
    P1_BUY_FIRST_TO_MAKE: ['Quedan pocas unidades de {product} ({qty} listos), pero falta {material}.', 'Próximo paso: Compra {material} primero para poder fabricar {batchQty} uds. de {product}.'],
    P1_MAKE_NOW: ['Stock bajo de {product} ({qty} listos, ~{days} días) y tienes materiales.', 'Próximo paso: Fabrica un lote de {batchQty} uds. de {product}.'],
    P1_MAKE_FALLBACK: ['Te quedaste sin unidades listas de {product}.', 'Próximo paso: Registra una fabricación de {product} para volver a vender.'],
    P1_BUY_NOW: ['{material} se agotará pronto ({qty} {unit}, ~{days} días).', 'Próximo paso: Compra ~{buyQty} {unit} de {material} (~{cost}).'],
    P1_BUY_FALLBACK: ['{material} está agotado o muy bajo ({qty} {unit}).', 'Próximo paso: Compra {material} antes de tu próxima fabricación.'],
    P2_RESTOCK_LIQUIDITY: ['Reponer materiales cuesta ~{cost}, pero tu saldo registrado es {cash}.', 'Próximo paso: Vende stock listo antes de comprar, o compra solo lo urgente.'],
    P2_NEGATIVE_CASH_TIED_UP: ['Tu saldo registrado es negativo ({cash}). También tienes {tiedUp} en productos listos para vender.', 'Próximo paso: Vende stock disponible antes de gastar ~{cost} en materiales.'],
    P3_COST_SHIFT: ['El coste de materiales de {product} subió un {pct}% (ahora {newCost}/ud. frente a {oldCost}).', 'Próximo paso: Revisa si el precio de {product} sigue dejando buen rendimiento por hora.'],
    P3_BUSY_WORK: ['{product} ocupa muchas horas pero deja solo {rate}/h (tu media: {avgRate}/h).', 'Próximo paso: Sube el precio de {product} o dedica más tiempo a {topProduct}.'],
    P4_NO_SALES_7D: ['Sin ventas en los últimos 7 días.', 'Próximo paso: Revisa 30 días o Todo abajo, o registra una nueva venta.'],
    P4_PERIOD_DROP: ['Tu resultado tras costes de productos bajó un {pct}% frente al periodo anterior.', 'Próximo paso: Revisa si faltó stock de tus productos más vendidos.'],
    P4_TOP_PRODUCT: ['{product} tiene el mejor rendimiento por hora de fabricación ({rate}/h) y tienes {qty} listos.', 'Próximo paso: Prioriza vender y fabricar {product} esta semana.'],
    P4_RESALE_OK: ['Tus ventas recientes son positivas.', 'La reventa no se incluye en el rendimiento por hora de fabricación.'],
    P4_ZERO_TIME_OK: ['Tus ventas recientes son positivas, sin tiempo registrado.', 'Próximo paso: Registra el tiempo si quieres comparar tu rendimiento por hora.'],
    P4_INCOMPLETE_TIME_OK: ['Tus ventas recientes son positivas, pero falta registrar algunos tiempos.', 'Próximo paso: Completa el tiempo de fabricación en Historial para comparar el rendimiento por hora.']
  };
  const C3_SUB_SPLIT = {hourly:'2 mejores y 2 menores según rendimiento por hora de fabricación', margin:'2 mejores y 2 menores según margen tras coste de productos', revenue:'2 mejores y 2 menores según ingresos totales'};
  const C3_SUB_ALL = {hourly:'Todos los productos según rendimiento por hora de fabricación', margin:'Todos los productos según margen tras coste de productos', revenue:'Todos los productos según ingresos totales'};

  function renderResumenHTML(model, I18n, opts) {
    const o = opts || {}, requestedPeriod = o.periodDays ?? model.periodDays, period = requestedPeriod === 'all' ? 'all' : requestedPeriod === 30 ? 30 : 7;
    const metric = o.metric || model.metric || 'hourly';
    const tx = (k, p) => escapeHtml(I18n.t(k, p)), ul = (u, q) => I18n.unitLabel(u, q);
    const bdg = (tone, lbl) => { const [cls, ico] = BADGE[tone] || BADGE.info; return `<span class="badge resumen-badge ${cls}">${ico}<span>${lbl}</span></span>`; };
    const card = (cls, title, right, body) => `<section class="card resumen-card ${cls}"><div class="resumen-head"><h2 class="card-titulo">${tx(title)}</h2>${right || ''}</div>${body}</section>`;
    const segBtn = (attr, val, on, key, ariaKey = key) => `<button type="button" aria-label="${tx(ariaKey)}" class="resumen-seg-btn" data-resumen-${attr}="${val}" aria-pressed="${on}">${tx(key)}</button>`;

    // Card 1: What to do now (period-independent)
    const c1 = model.card1;
    const [obsKey, actKey] = CARD1_COPY[c1.code] || CARD1_COPY.P4_INCOMPLETE_TIME_OK;
    const baseParams = {
      product:c1.product, material:c1.material, topProduct:c1.topProduct, days:c1.days, pct:c1.pct, batchQty:c1.batchQty,
      qty:c1.unit ? formatQty(c1.qty) : c1.qty, buyQty:formatQty(c1.buyQty),
      unit:c1.unit ? ul(c1.unit, c1.qty) : '', cost:formatMoney(c1.costCents), cash:formatMoney(c1.cashCents),
      tiedUp:formatMoney(c1.tiedUpCents), newCost:formatMoney(c1.newUnitCents), oldCost:formatMoney(c1.oldUnitCents),
      rate:formatMoney(c1.rateCents), avgRate:formatMoney(c1.avgRateCents)
    };
    const actParams = c1.code === 'P1_BUY_NOW' ? {...baseParams, unit:ul(c1.unit, c1.buyQty)} : baseParams;
    const html1 = card(`resumen-c1 resumen-tone-${c1.tone}`, 'Qué hacer ahora', bdg(c1.tone, tx(c1.badgeKey)),
      `<p class="resumen-obs">${tx(obsKey, baseParams)}</p><p class="resumen-act">${tx(actKey, actParams)}</p>${c1.showHomeCta ? `<button type="button" class="btn btn-verde btn-sm" data-resumen-nav="home">${tx('Ir a Inicio')}</button>` : ''}`);

    // Card 4: What to make and buy (period-independent)
    const c4 = model.card4;
    let body4 = '';
    if (c4.empty) body4 = `<p class="item-sub">${tx('Añade productos y materiales en Inicio para ver alertas de stock.')}</p>`;
    else if (c4.allClear) body4 = `<p class="resumen-allclear">${ICONS.ok}<span>${tx('Todo al día. Tus productos y materiales tienen stock suficiente.')}</span></p>`;
    else {
      const makeHtml = c4.makeNext.length ? `<ul class="resumen-list">${c4.makeNext.map(x => {
        const st = x.stock <= 0 ? tx('0 listos · Sin stock') : x.daysLeft !== null ? tx('{qty} listos · ~{days} días', {qty:x.stock, days:formatDays(x.daysLeft)}) : tx('{qty} listos · Stock bajo', {qty:x.stock});
        const uncovered = x.missingMaterials.filter(m => m.uncoveredDeficit > 0);
        const missList = uncovered.length ? uncovered : x.missingMaterials;
        const matBdg = x.materialStatus === 'resale' ? bdg('info', tx('Producto comprado para revender')) : x.materialStatus === 'ready' ? bdg('green', tx('Materiales listos'))
          : x.materialStatus === 'pending' ? bdg('info', tx('Entrega pendiente'))
          : x.materialStatus === 'no_recipe' ? bdg('info', tx('Sin receta guardada'))
          : missList.length === 1 ? bdg('red', tx('Falta: {material}', {material:missList[0].name}))
          : bdg('red', tx('Falta: {material} (+{more})', {material:missList[0].name, more:missList.length - 1}));
        return `<li class="resumen-row resumen-row-${x.tone}"><div class="resumen-row-top"><span class="item-nombre">${escapeHtml(x.name)}</span>${bdg(x.tone, tx(x.tone === 'red' ? 'Urgente' : 'Pronto'))}</div><div class="item-sub">${st}</div>${x.batchQty !== null ? `<div class="resumen-suggest">${tx(x.materialStatus === 'resale' ? 'Reposición sugerida: {qty} uds.' : 'Lote sugerido: {qty} uds.', {qty:x.batchQty})}</div>` : ''}<div class="resumen-chips">${matBdg}</div></li>`;
      }).join('')}</ul>` : `<p class="item-sub">${tx('Todos tus productos tienen stock suficiente.')}</p>`;

      const buyHtml = c4.buyNext.length ? `<ul class="resumen-list">${c4.buyNext.map(x => {
        const uq = ul(x.unit, x.qty), ub = ul(x.unit, x.buyQty), up = ul(x.unit, x.pendingQty);
        const st = x.qty <= 0 ? tx('0 {unit} · Sin stock', {unit:uq}) : x.daysLeft !== null ? tx('Quedan {qty} {unit} · ~{days} días', {qty:formatQty(x.qty), unit:uq, days:formatDays(x.daysLeft)}) : tx('Quedan {qty} {unit} · Stock bajo', {qty:formatQty(x.qty), unit:uq});
        const sug = !x.pendingCovered && x.buyQty !== null && x.buyQty > 0
          ? `<div class="resumen-suggest">${x.estCostCents !== null ? tx(x.pendingQty > 0 ? 'Comprar ~{qty} {unit} más (~{cost})' : 'Comprar ~{qty} {unit} (~{cost})', {qty:formatQty(x.buyQty), unit:ub, cost:formatMoney(x.estCostCents)}) : tx(x.pendingQty > 0 ? 'Comprar ~{qty} {unit} más (coste no disponible)' : 'Comprar ~{qty} {unit} (coste no disponible)', {qty:formatQty(x.buyQty), unit:ub})}</div>` : '';
        const pendChip = x.pendingQty > 0 ? `<div class="resumen-chips">${bdg('info', tx('Entrega pendiente: {qty} {unit}', {qty:formatQty(x.pendingQty), unit:up}))}</div>` : '';
        const badge = (x.pendingCovered || x.awaitingDelivery) ? bdg('info', tx('Entrega pendiente')) : bdg(x.tone, tx(x.tone === 'red' ? 'Urgente' : 'Pronto'));
        return `<li class="resumen-row resumen-row-${x.tone}"><div class="resumen-row-top"><span class="item-nombre">${escapeHtml(x.name)}</span>${badge}</div><div class="item-sub">${st}</div>${sug}${pendChip}</li>`;
      }).join('')}</ul>` : `<p class="item-sub">${tx('Tienes materiales suficientes por ahora.')}</p>`;

      body4 = `<h3 class="resumen-sec">${tx(model.includesResale ? 'Preparar o reponer (productos)' : 'Fabricar pronto (productos)')}</h3>${makeHtml}<h3 class="resumen-sec">${tx('Comprar pronto (materiales)')}</h3>${buyHtml}`
        + (c4.showCashFooter ? `<div class="resumen-cash-foot">${tx('Compra estimada: {cost} · Saldo: {cash}', {cost:formatMoney(c4.totalEstBuyCents), cash:formatMoney(c4.cashCents)})}</div>` : '')
        + (c4.cashShortfall ? `<p class="resumen-shortfall">${ICONS.attention}<span>${tx('Tu saldo ({cash}) no cubre toda la compra estimada (~{cost}).', {cash:formatMoney(c4.cashCents), cost:formatMoney(c4.totalEstBuyCents)})}</span></p>` : '')
        + (c4.showPartialReassurance ? `<p class="resumen-reassure">${tx('El resto de productos y materiales tienen stock suficiente.')}</p>` : '');
    }
    const html4 = card('resumen-c4', 'Qué fabricar y comprar', c4.allClear ? bdg('green', tx('Bien')) : '', body4);

    // The selected period governs cash movements, sales time and product comparisons.
    const periodBar = `<div class="resumen-period-bar"><p class="resumen-period-scope">${tx('Periodo de ventas y pagos')}</p><div class="resumen-seg resumen-period-options" role="group" aria-label="${tx('Periodo de ventas y pagos')}">${segBtn('period', 7, period === 7, '7 días', 'Últimos 7 días')}${segBtn('period', 30, period === 30, '30 días', 'Últimos 30 días')}${segBtn('period', 'all', period === 'all', 'Todo', 'Todo el tiempo')}</div></div>`;

    const c2 = model.card2;
    // A period's net cash movement is not the cumulative balance shown on Home.
    const cashValue = period === 'all' ? model.cashCents : c2.cashChangeCents;
    const cashLabel = period === 'all' ? 'Saldo de caja registrado' : 'Cambio de caja registrado';
    const cashTone = cashValue < 0 ? 'red' : cashValue > 0 ? 'green' : 'neutral';
    let body2 = `<div class="resumen-kpi-lbl">${tx(cashLabel)}</div><div class="resumen-kpi-val resumen-val-${cashTone}">${formatMoney(cashValue)}</div><p class="resumen-bal-formula">${tx('Ventas − (compras + gastos)')}</p>`;
    const barRow = (key, amt, cls, pct) => `<div class="resumen-flow"><div class="resumen-flow-top"><span>${tx(key)}</span><strong>${formatMoney(amt)}</strong></div><div class="resumen-track"><span class="resumen-fill ${cls}" style="width:${pct}%"></span></div></div>`;
    body2 += `<section class="resumen-payments" aria-label="${tx('Cobros y pagos registrados')}"><div class="resumen-flows">${barRow('Ventas',c2.salesInCents,'resumen-bar-green',c2.salesBarPct)}${barRow('Gastos',c2.expenseOutCents,'resumen-bar-red',c2.expenseBarPct)}</div></section>`;
    if (!c2.empty) {
      const payVal = c2.avgHourlyCents !== null ? `<strong>${formatMoney(c2.avgHourlyCents)}/h</strong>`
        : c2.timeState === 'incomplete' ? bdg('info', tx('Tiempo incompleto')) : `<span class="resumen-muted">${tx('Sin duración registrada')}</span>`;
      body2 += `<div class="resumen-sales-time"><div class="resumen-kpis"><div class="resumen-kpi-box"><span>${tx('Tiempo de fabricación asignado')}</span><strong>${formatHours(c2.attributedSeconds)} h</strong></div><button type="button" class="resumen-kpi-box resumen-hourly-help" data-resumen-help aria-haspopup="dialog" aria-controls="hourly-help-dialog"><span>${tx('Rendimiento por hora de fabricación')} <span class="help-mark" aria-hidden="true">?</span></span>${payVal}</button></div><p class="resumen-footnote">${tx('Solo incluye fabricación con tiempo registrado mayor que cero.')}</p></div>`;
    } else body2 += `<p class="resumen-footnote">${tx('Sin ventas en este periodo. Registra una venta para ver tus ganancias.')}</p>`;
    const html2 = card('resumen-c2', 'Caja y ventas', '', body2);

    // Card 3: Product comparison (Top 2 + Bottom 2 with expandable middle gap when > 4 products)
    const c3 = model.card3;
    const allRows3 = c3.allRows || c3.top3 || [];
    const rankedRows3 = metric === 'hourly' ? allRows3.filter(r => r.hourlyCents !== null) : allRows3;
    const unrankedRows3 = metric === 'hourly' ? allRows3.filter(r => r.hourlyCents === null) : [];
    const split3 = rankedRows3.length > 4;
    const collapsible3 = !c3.empty && (split3 || unrankedRows3.length > 0);
    const expanded3 = collapsible3 && (o.expanded !== undefined ? !!o.expanded : !!c3.expanded);
    const hiddenCount3 = collapsible3 && !expanded3 ? allRows3.length - (split3 ? 4 : rankedRows3.length) : 0;
    const subMap3 = split3 && !expanded3 ? C3_SUB_SPLIT : !expanded3 && unrankedRows3.length ? {hourly:'Productos con rendimiento por hora calculable'} : C3_SUB_ALL;
    const seg3 = `<div class="resumen-seg resumen-seg-3" role="group">${segBtn('metric', 'hourly', metric === 'hourly', 'Rendimiento/h')}${segBtn('metric', 'margin', metric === 'margin', 'Margen')}${segBtn('metric', 'revenue', metric === 'revenue', 'Ingresos')}</div><p class="resumen-c3-sub">${tx(subMap3[metric] || subMap3.hourly)}</p>`;
    let body3 = '';
    if (c3.empty) {
      body3 = `<p class="item-sub">${tx(c3.reason === 'one_more' ? 'Vende 1 producto distinto más en este periodo para compararlos.' : 'Vende al menos 2 productos distintos para ver cuál rinde mejor.')}</p>`;
    } else {
      const clampPct = c3.hairlinePct !== null ? Math.max(16, Math.min(84, c3.hairlinePct)) : 50;
      const line = c3.showHairline ? `<span class="resumen-hairline" style="left:${c3.hairlinePct}%" aria-hidden="true"></span>` : '';
      const avgLabel = metric === 'margin' ? tx('Media: {pct}%', {pct:c3.personalAvgMarginPct}) : tx('Media: {rate}/h', {rate:formatMoney(c3.personalAvgHourlyCents)});
      const avgPill = c3.showHairline ? `<div class="resumen-avg-row"><span class="resumen-avg-pill" style="left:${clampPct}%"><span class="resumen-avg-tick" aria-hidden="true"></span>${avgLabel}</span><span class="resumen-avg-stem" style="left:${c3.hairlinePct}%" aria-hidden="true"></span></div>` : '';
      const renderRow3 = (r, i) => {
        const rank = metric === 'hourly' && r.hourlyCents === null ? null : r.rank || (i + 1);
        const val = metric === 'hourly' ? (r.hourlyCents !== null ? `${formatMoney(r.hourlyCents)}/h` : tx(r.timeState === 'incomplete' ? 'Tiempo incompleto' : 'Tiempo registrado: 0 min'))
          : metric === 'margin' ? (r.marginPct !== null ? `${r.marginPct}%` : '—') : formatMoney(r.revenueCents);
        const meta = metric === 'margin' ? tx('{qty} uds. · {net} margen', {qty:r.unitsSold, net:formatMoney(r.netCents)})
          : r.timeState === 'incomplete' ? tx('{qty} uds. · Tiempo incompleto', {qty:r.unitsSold}) : tx('{qty} uds. · {hours} h total', {qty:metric==='hourly'&&r.hourlyCents!==null?r.hourlyQty:r.unitsSold, hours:formatHours(r.seconds)});
        const stTag = r.finishedStock <= 0 ? bdg('red', tx('Sin stock')) : bdg(r.stockTone, tx('{qty} listos', {qty:r.finishedStock}));
        const barTone = metric === 'hourly' ? `resumen-bar-${r.payBarTone}` : metric === 'margin' ? `resumen-bar-${r.marginBarTone}` : 'resumen-bar-blue';
        const barColor = metric === 'hourly' ? r.payBarColor : metric === 'margin' ? r.marginBarColor : null;
        const barStyle = `width:${r.barPct}%${barColor ? `;background:${barColor}` : ''}`;
        const busyChip = metric === 'hourly' && r.busyWork ? bdg('clock', tx('Muchas horas')) : '';
        return `<li class="resumen-p-row" ${rank === null ? 'data-unranked="true"' : `data-rank="${rank}"`} tabindex="-1"><div class="resumen-p-top"><span class="item-nombre">${rank === null ? '' : '#'+rank+' '}${escapeHtml(r.name)}</span><strong class="resumen-p-val">${val}</strong></div><div class="resumen-track resumen-track-p"><span class="resumen-fill ${barTone}${r.isNegative ? ' resumen-bar-neg' : ''}" style="${barStyle}"></span>${rank === null ? '' : line}</div><div class="resumen-p-meta"><span class="item-sub">${meta}</span><span class="resumen-chips">${busyChip}${stTag}</span></div></li>`;
      };
      let listHtml3 = '';
      if (collapsible3 && !expanded3) {
        const gapLbl = allRows3.length === 1 ? tx('Ver 1 producto') : tx('Ver los {count} productos', {count:allRows3.length});
        const gapBtn = `<li class="resumen-p-gap"><button type="button" class="resumen-expand-btn" data-resumen-expand aria-expanded="false" aria-controls="resumen-p-list"><span class="resumen-expand-pill"><span>${gapLbl}</span>${ICONS.chevDown}</span></button></li>`;
        listHtml3 = (split3 ? rankedRows3.slice(0, 2) : rankedRows3).map(renderRow3).join('') + gapBtn + (split3 ? rankedRows3.slice(-2) : []).map(renderRow3).join('');
      } else {
        const collapseBtn = collapsible3 ? `<li class="resumen-p-gap"><button type="button" class="resumen-expand-btn" data-resumen-expand aria-expanded="true" aria-controls="resumen-p-list"><span class="resumen-expand-pill"><span>${tx('Ver menos')}</span>${ICONS.chevUp}</span></button></li>` : '';
        listHtml3 = allRows3.map(renderRow3).join('') + collapseBtn;
      }
      body3 = `${avgPill}<ol id="resumen-p-list" class="resumen-list resumen-p-list">${listHtml3}</ol>`;
    }
    const html3 = `<section class="card resumen-card resumen-c3"><h2 class="card-titulo">${tx('Comparación de productos')}</h2>${seg3}${body3}</section>`;

    return `<p class="resumen-sub">${tx('Estado del negocio y próximos pasos')}</p>${html1}${html4}${periodBar}${html2}${html3}`;
  }

  return {computeResumenModel, renderResumenHTML, formatMoney, formatHours, formatDays, formatQty, roundBuyQty, hourlyBarColor, escapeHtml, ICONS};
});
