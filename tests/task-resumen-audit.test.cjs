'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
const Core = require('../task-based/core.js');
const Resumen = require('../task-based/resumen.js');
const I18n = require('../task-based/i18n.js');

const DAY = 86400000;
// Fixed local-midday reference date (2026-12-02 15:00 local) for deterministic calendar-day math
const NOW_DATE = new Date(2026, 11, 2, 15, 0, 0, 0);
const NOW = NOW_DATE.getTime();
const localDay = delta => Core.localDate(new Date(2026, 11, 2 + delta, 12, 0, 0, 0));
const localIso = (delta, hour = 12) => new Date(2026, 11, 2 + delta, hour, 0, 0, 0).toISOString();

const CREATION_CMDS = new Set(['product', 'purchase', 'produce', 'resale', 'sell', 'sellCart', 'expense', 'recurring']);

function makeRunner() {
  let state = Core.empty();
  return {
    get state() { return state; },
    run(cmd, input, dayDelta = -1, hour = 15) {
      const out = Core.apply(state, cmd, input);
      state = out.state;
      if (CREATION_CMDS.has(cmd)) {
        const all = [...state.products, ...state.materials, ...state.purchases, ...state.batches, ...state.sales, ...state.expenses, ...state.recurring];
        const row = all.find(x => x.id === out.result.id);
        if (row) row.createdAt = localIso(dayDelta, hour);
        if (cmd === 'purchase') {
          const mat = state.materials.find(m => m.id === out.result.materialId);
          if (mat && Date.parse(mat.createdAt) > Date.parse(row.createdAt)) mat.createdAt = row.createdAt;
        }
      }
      return out.result;
    }
  };
}

function assertCleanHtml(model, label) {
  const mem = {getItem() {}, setItem() {}};
  const outputs = {};
  for (const lang of ['es', 'en']) {
    I18n.setLanguage(lang, mem);
    const html = Resumen.renderResumenHTML(model, I18n);
    outputs[lang] = html;
    assert.ok(!/\bNaN\b/.test(html), `${label} [${lang}] must not contain NaN`);
    assert.ok(!/\bInfinity\b/.test(html), `${label} [${lang}] must not contain Infinity`);
    assert.ok(!/\bundefined\b/.test(html), `${label} [${lang}] must not contain undefined`);
    assert.ok(!html.includes('$-'), `${label} [${lang}] must not contain $-`);
    assert.ok(!/\{[a-zA-Z0-9_]+\}/.test(html), `${label} [${lang}] must not contain unresolved {placeholder}: ${(html.match(/\{[a-zA-Z0-9_]+\}/g) || []).join(',')}`);
  }
  return outputs;
}

function assertImmutabilityAndPeriods(state, label) {
  const before = JSON.stringify(state);
  const m7 = Resumen.computeResumenModel(state, Core, {nowMs: NOW, periodDays: 7, metric: 'hourly'});
  const m30 = Resumen.computeResumenModel(state, Core, {nowMs: NOW, periodDays: 30, metric: 'hourly'});
  const mAll = Resumen.computeResumenModel(state, Core, {nowMs: NOW, periodDays: 'all', metric: 'hourly'});
  // Card 1 and Card 4 must stay strictly period-independent
  assert.deepEqual(m7.card1, m30.card1, `${label}: Card 1 must be identical across 7d/30d`);
  assert.deepEqual(m7.card1, mAll.card1, `${label}: Card 1 must be identical across 7d/all`);
  assert.deepEqual(m7.card4, m30.card4, `${label}: Card 4 must be identical across 7d/30d`);
  assert.deepEqual(m7.card4, mAll.card4, `${label}: Card 4 must be identical across 7d/all`);
  // All-time cashChangeCents must match Core.totals(state).cashCents
  const coreTotals = Core.totals(state);
  assert.equal(mAll.cashCents, coreTotals.cashCents, `${label}: model.cashCents matches Core.totals`);
  assert.equal(mAll.card2.cashChangeCents, coreTotals.cashCents, `${label}: All-time cashChangeCents reconciles with Core.totals`);
  // HTML hygiene across all periods
  const h7 = assertCleanHtml(m7, `${label} (7d)`);
  const h30 = assertCleanHtml(m30, `${label} (30d)`);
  const hAll = assertCleanHtml(mAll, `${label} (all)`);
  assert.equal(JSON.stringify(state), before, `${label}: computeResumenModel & renderResumenHTML must never mutate state`);
  return {m7, m30, mAll, h7, h30, hAll};
}

// ---------------------------------------------------------------------------
// S1: Food / Bakery stall using kg and litros
// ---------------------------------------------------------------------------
test('S1 (Food / Bakery stall): kg & litros decimals, FIFO across cost batches, weighted average, P3_COST_SHIFT', () => {
  const r = makeRunner();
  const pEmp = r.run('product', {name: 'Empanada artesanal de carne cortada a cuchillo'}, -20);
  const pLoaf = r.run('product', {name: 'Artisanal Sourdough Country Loaf (Large 800g)'}, -20);
  const pCake = r.run('product', {name: 'Bizcochuelo casero de naranja y almendras'}, -20);

  // Initial raw material purchases: Flour ($2/kg), Milk ($1.50/litro), Vanilla ($100/kg)
  const flour1 = r.run('purchase', {name: 'Harina de fuerza 000', unit: 'kg', qty: 10, payment: 20}, -18);
  const milk1 = r.run('purchase', {name: 'Leche entera fresca de tambo', unit: 'litros', qty: 12, payment: 18}, -18);
  const van1 = r.run('purchase', {name: 'Esencia natural de vainilla', unit: 'kg', qty: 1, payment: 100}, -18);

  // Batch 1 of Empanadas (day -15): 20 units using 2.5 kg flour ($5.00) + 1.5 litros milk ($2.25) = $7.25 ($0.3625/unit), 120 min
  r.run('produce', {productId: pEmp.id, qty: 20, minutes: 120, materials: [
    {materialId: flour1.materialId, qty: 2.5},
    {materialId: milk1.materialId, qty: 1.5}
  ]}, -15);
  // Batch 1 of Sourdough (day -14): 10 loaves using 5 kg flour ($10.00) + 4 litros milk ($6.00) = $16.00 ($1.60/unit), 90 min
  r.run('produce', {productId: pLoaf.id, qty: 10, minutes: 90, materials: [
    {materialId: flour1.materialId, qty: 5},
    {materialId: milk1.materialId, qty: 4}
  ]}, -14);
  // Batch 1 of Cake (day -12): 8 cakes using 1 kg flour ($2.00) + 0.5 litros milk ($0.75) + 0.125 kg vanilla ($12.50) = $15.25, 80 min
  r.run('produce', {productId: pCake.id, qty: 8, minutes: 80, materials: [
    {materialId: flour1.materialId, qty: 1},
    {materialId: milk1.materialId, qty: 0.5},
    {materialId: van1.materialId, qty: 0.125}
  ]}, -12);

  // Flour price spikes from $2/kg to $5/kg (weighted average jumps: remaining 1.5 kg @ $2 = $3 + 10 kg @ $5 = $50 -> 11.5 kg = $53 => $4.6087/kg!)
  r.run('purchase', {materialId: flour1.materialId, name: 'Harina de fuerza 000', unit: 'kg', qty: 10, payment: 50}, -8);
  // Replenish milk generously so no Card 4 red/amber stockouts obscure P3_COST_SHIFT
  r.run('purchase', {materialId: milk1.materialId, name: 'Leche entera fresca de tambo', unit: 'litros', qty: 20, payment: 30}, -8);

  // Batch 2 of Empanadas (day -7) at NEW weighted-avg flour cost ($4.6087/kg)
  // 10 units using 1.25 kg flour (~$5.76) + 0.75 litros milk ($1.13) = $6.89 (~$0.69/unit)
  const bEmp2 = r.run('produce', {productId: pEmp.id, qty: 10, minutes: 60, materials: [
    {materialId: flour1.materialId, qty: 1.25},
    {materialId: milk1.materialId, qty: 0.75}
  ]}, -7);
  assert.ok(bEmp2.costCents > 600 && bEmp2.costCents < 720, 'Batch 2 cost reflects weighted avg flour cost');

  // Sell 22 Empanadas (day -3): spans FIFO across Batch 1 (20 units @ $7.25) + Batch 2 (2 units @ ~$1.38)
  const sEmp = r.run('sell', {productId: pEmp.id, qty: 22, payment: 66, minutes: 30}, -3);
  assert.equal(sEmp.allocations.length, 2, 'FIFO spans both empanada batches');
  const empTotals = Core.saleTotals(sEmp, r.state);
  assert.equal(empTotals.costCents, 725 + Math.round(bEmp2.costCents * 2 / 10));

  // Sell 3 Loaves (day -2) and 2 Cakes (day -1) so all 3 products have healthy remaining stock (>7d) and 3 products rank
  r.run('sell', {productId: pLoaf.id, qty: 3, payment: 24, minutes: 15}, -2);
  r.run('sell', {productId: pCake.id, qty: 2, payment: 20, minutes: 10}, -1);

  // Add extra flour & milk & vanilla so Card 4 is completely all-clear, allowing P3_COST_SHIFT on Sourdough to trigger
  // Note: Sourdough last batch had 5 kg flour @ $2 ($10) + 4 L milk @ $1.50 ($6) = $16 ($1.60/unit).
  // Live flour is now $4.61/kg -> 5 kg = $23.04 + $6 = $29.04 ($2.90/unit, +81% cost shift!)
  r.run('purchase', {materialId: van1.materialId, name: 'Esencia natural de vainilla', unit: 'kg', qty: 2, payment: 200}, -1);

  const {m7, mAll, h7} = assertImmutabilityAndPeriods(r.state, 'S1 Bakery');
  assert.equal(m7.card4.allClear, true, 'S1 stock should be allClear so P3_COST_SHIFT surfaces');
  assert.equal(m7.card1.code, 'P3_COST_SHIFT');
  assert.equal(m7.card1.product, 'Artisanal Sourdough Country Loaf (Large 800g)');
  assert.ok(m7.card1.pct > 75, `Expected large cost shift %, got ${m7.card1.pct}%`);
  assert.equal(m7.card1.oldUnitCents, 160);
  assert.ok(m7.card1.newUnitCents > 280);

  // Verify EN HTML translates litros -> litres and preserves long untranslated Spanish/English product names
  assert.ok(h7.en.includes('Artisanal Sourdough Country Loaf (Large 800g)'));
  assert.ok(h7.en.includes('Empanada artesanal de carne cortada a cuchillo'));
  assert.ok(h7.en.includes('Bizcochuelo casero de naranja y almendras'));
  assert.equal(m7.card3.top3.length, 3);
  assert.equal(m7.card2.salesInCents, 11000);
  assert.equal(mAll.card2.salesInCents, 11000);

  // Sub-probe S1b: Tiny decimal material burn (0.035 kg uncovered need must never round buyQty to 0)
  const rTiny = makeRunner();
  const spice = rTiny.run('purchase', {name: 'Azafrán molido', unit: 'kg', qty: 0.05, payment: 50}, -14);
  const dish = rTiny.run('product', {name: 'Paella especial'}, -14);
  rTiny.run('produce', {productId: dish.id, qty: 10, minutes: 60, materials: [{materialId: spice.materialId, qty: 0.05}]}, -10);
  rTiny.run('sell', {productId: dish.id, qty: 1, payment: 20, minutes: 10}, -2);
  const mTiny = Resumen.computeResumenModel(rTiny.state, Core, {nowMs: NOW, periodDays: 7});
  const tinyBuy = mTiny.card4.buyNext.find(x => x.name === 'Azafrán molido');
  assert.ok(tinyBuy, 'Spice appears in buyNext');
  assert.equal(tinyBuy.qty, 0);
  // rawNeed = 7 * (0.05 / 10) = 0.035 kg -> rounded to 2 decimals = 0.04 kg (never 0)
  assert.equal(tinyBuy.buyQty, 0.04);
  assert.ok(tinyBuy.estCostCents > 0);
  assert.equal(mTiny.card1.code, 'P1_BUY_NOW');
  const hTiny = assertCleanHtml(mTiny, 'S1b tiny kg');
  assert.ok(hTiny.en.includes('Buy ~0.04 kg of Azafrán molido'), 'Card 1 P1_BUY_NOW shows accurate 2-decimal kg qty');
  assert.ok(hTiny.en.includes('Buy ~0.04 kg ('), 'Card 4 buyNext also displays the tiny decimal buy suggestion');
  assert.ok(!hTiny.en.includes('Buy ~0 kg'), 'Must never render Buy ~0 kg');
});

// ---------------------------------------------------------------------------
// S2: Pure resale kiosk with zero manufacturing
// ---------------------------------------------------------------------------
test('S2 (Pure resale kiosk): zero manufacturing/materials/templates, P1_BUY_RESALE, P4_TOP_RESALE, Card 4 resale copy', () => {
  const r = makeRunner();
  const pWater = r.run('product', {name: 'Agua mineral 500ml'}, -15);
  const pSnacks = r.run('product', {name: 'Papas fritas bolsa'}, -15);
  const pGum = r.run('product', {name: 'Chicles de menta'}, -15);

  r.run('resale', {productId: pWater.id, qty: 20, payment: 10}, -12);   // $0.50/u
  r.run('resale', {productId: pSnacks.id, qty: 15, payment: 15}, -12);  // $1.00/u
  r.run('resale', {productId: pGum.id, qty: 10, payment: 5}, -12);      // $0.50/u

  // Sell all 10 Gum (0 stock -> P1_BUY_RESALE), some Water & Snacks with selling time
  r.run('sell', {productId: pWater.id, qty: 5, payment: 10, minutes: 10}, -4);  // net $7.50 in 10m = $45/h
  r.run('sell', {productId: pSnacks.id, qty: 4, payment: 10, minutes: 15}, -3); // net $6.00 in 15m = $24/h
  r.run('sell', {productId: pGum.id, qty: 10, payment: 12, minutes: 20}, -1);   // net $7.00 in 20m = $21/h

  assert.equal(r.state.materials.length, 0);
  const {m7, h7} = assertImmutabilityAndPeriods(r.state, 'S2 Resale Low');
  assert.equal(m7.includesResale, true);
  assert.equal(m7.card1.code, 'P1_BUY_RESALE');
  assert.equal(m7.card1.product, 'Chicles de menta');
  assert.equal(m7.card4.makeNext[0].materialStatus, 'resale');
  assert.equal(m7.card4.buyNext.length, 0);
  assert.ok(h7.es.includes('Producto comprado para revender'));
  assert.ok(h7.es.includes('Preparar o reponer (productos)'));
  assert.ok(h7.en.includes('Product bought for resale'));
  assert.ok(h7.en.includes('Make or restock next (products)'));
  assert.equal(m7.card3.top3[0].name, 'Agua mineral 500ml');
  assert.equal(m7.card3.top3[0].hourlyCents, 4500);

  // Now restock Gum generously -> Card 4 allClear, Card 1 promotes P4_TOP_RESALE
  r.run('resale', {productId: pGum.id, qty: 30, payment: 15}, 0);
  const {m7: mOk, h7: hOk} = assertImmutabilityAndPeriods(r.state, 'S2 Resale Healthy');
  assert.equal(mOk.card4.allClear, true);
  assert.equal(mOk.card1.code, 'P4_TOP_RESALE');
  assert.equal(mOk.card1.product, 'Agua mineral 500ml');
  assert.ok(hOk.es.includes('Prioriza vender y reponer Agua mineral 500ml'));
  assert.ok(hOk.en.includes('Prioritize selling and restocking Agua mineral 500ml'));

  // Sub-probe S2b: Pure resale kiosk where all sales have known 0 selling minutes -> Card 1 triggers P4_ZERO_TIME_OK (not missing time)
  const r0 = makeRunner();
  const p0 = r0.run('product', {name: 'Refresco lata'}, -10);
  r0.run('resale', {productId: p0.id, qty: 20, payment: 10}, -10);
  r0.run('sell', {productId: p0.id, qty: 2, payment: 6, minutes: 0}, -1);
  const {m7: mZeroResale, h7: hZeroResale} = assertImmutabilityAndPeriods(r0.state, 'S2b Resale 0-min');
  assert.equal(mZeroResale.card2.timeState, 'zero_recorded');
  assert.equal(mZeroResale.card1.code, 'P4_ZERO_TIME_OK');
  assert.ok(hZeroResale.en.includes('with no recorded duration') && !hZeroResale.en.includes('durations are missing'));
  assert.ok(hZeroResale.es.includes('sin tiempo registrado') && !hZeroResale.es.includes('falta registrar algunos tiempos'));
});

// ---------------------------------------------------------------------------
// S3: Mixed manufactured + resale workshop (blended hourly & dual-source SKU)
// ---------------------------------------------------------------------------
test('S3 (Mixed workshop): dual-source SKU (production + resale) and 0-min resale inflating blended hourly return', () => {
  const r = makeRunner();
  const pHybrid = r.run('product', {name: 'Taza pintada (propia y reventa)'}, -20);
  const pMade = r.run('product', {name: 'Vela artesanal aromática'}, -20);
  const pResale = r.run('product', {name: 'Encendedor metálico reventa'}, -20);

  const clay = r.run('purchase', {name: 'Arcilla blanca', unit: 'kg', qty: 10, payment: 20}, -18);
  const wax = r.run('purchase', {name: 'Cera vegetal', unit: 'kg', qty: 10, payment: 30}, -18);

  // Hybrid SKU: first a production batch (qty 2, cost $4, 60 min), then a resale batch (qty 4, cost $12, 0 min)
  r.run('produce', {productId: pHybrid.id, qty: 2, minutes: 60, materials: [{materialId: clay.materialId, qty: 2}]}, -15);
  r.run('resale', {productId: pHybrid.id, qty: 4, payment: 12}, -10);

  // Manufactured item: qty 10, cost $15, 300 min (30 min/unit) -> selling 2 units = 60 min production + 0 min selling
  r.run('produce', {productId: pMade.id, qty: 10, minutes: 300, materials: [{materialId: wax.materialId, qty: 5}]}, -14);
  // Pure resale item: qty 20, cost $20 (0 production min)
  r.run('resale', {productId: pResale.id, qty: 20, payment: 20}, -14);

  // Sell 3 Hybrid (spans production batch 2u/$4/60m + resale batch 1u/$3/0m -> cost $7, 60m, paid $22 => net $15 in 1h = $15/h)
  const sHyb = r.run('sell', {productId: pHybrid.id, qty: 3, payment: 22, minutes: 0}, -3);
  assert.equal(sHyb.allocations.length, 2, 'Hybrid sale allocates FIFO across production then resale batch');
  assert.equal(Core.saleTotals(sHyb, r.state).costCents, 700);
  assert.equal(Core.saleTotals(sHyb, r.state).seconds, 3600);

  // Sell 2 Manufactured (cost $3, 60m, paid $23 => net $20 in 1h = $20/h)
  r.run('sell', {productId: pMade.id, qty: 2, payment: 23, minutes: 0}, -2);

  // Sell 10 Resale with 0 selling minutes (cost $10, 0m, paid $50 => net $40 in 0h -> timeState: zero_recorded!)
  r.run('sell', {productId: pResale.id, qty: 10, payment: 50, minutes: 0}, -1);

  const {m7} = assertImmutabilityAndPeriods(r.state, 'S3 Mixed Workshop');
  // Card 2 blended aggregate: net = $15 + $20 + $40 = $75 in 2h = $37.50/h!
  assert.equal(m7.card2.netCents, 7500);
  assert.equal(m7.card2.attributedSeconds, 7200);
  assert.equal(m7.card2.timeState, 'complete');
  assert.equal(m7.card2.avgHourlyCents, 3750, 'AUDIT FINDING: 0-minute resale profit ($40) inflates Card 2 avgHourlyCents to $37.50/h');

  // Card 3: BOTH timed manufactured items ($20/h and $15/h) fall below 0.75 * $37.50 = $28.13/h and turn RED!
  const madeRow = m7.card3.allRows.find(x => x.productId === pMade.id);
  const hybRow = m7.card3.allRows.find(x => x.productId === pHybrid.id);
  const resRow = m7.card3.allRows.find(x => x.productId === pResale.id);
  assert.equal(madeRow.hourlyCents, 2000);
  assert.equal(madeRow.payBarTone, 'red', 'AUDIT FINDING: highest-earning timed product ($20/h) turns RED because 0-min resale inflated avg to $37.50/h');
  assert.equal(hybRow.hourlyCents, 1500);
  assert.equal(hybRow.payBarTone, 'red');
  assert.equal(hybRow.busyWork, true, 'AUDIT FINDING: Hybrid flagged busyWork (3 units, 1h >= median 1h) under inflated avg');
  assert.equal(resRow.hourlyCents, null);
  assert.equal(resRow.timeState, 'zero_recorded');
  assert.equal(resRow.payBarTone, 'neutral');
  // Card 1 escalates P3_BUSY_WORK comparing $15/h against inflated $37.50/h!
  assert.equal(m7.card1.code, 'P3_BUSY_WORK');
  assert.equal(m7.card1.avgRateCents, 3750);

  // Confirm dual-source SKU keeps manufacturing draft when low stock (not classified as resaleOnly)
  r.run('sell', {productId: pHybrid.id, qty: 3, payment: 22, minutes: 0}, 0); // 0 stock left
  const mLow = Resumen.computeResumenModel(r.state, Core, {nowMs: NOW, periodDays: 7});
  const hybMake = mLow.card4.makeNext.find(x => x.productId === pHybrid.id);
  assert.equal(hybMake.materialStatus, 'ready', 'Dual-source SKU uses productionDraft, not resale-only');
});

// ---------------------------------------------------------------------------
// S4: Rent / recurring expense heavy & negative cash + zero double-counting
// ---------------------------------------------------------------------------
test('S4 (Rent heavy & negative cash): non-causal negative cash, recurring reminders, zero double-count on receive/pay', () => {
  const r = makeRunner();
  const p = r.run('product', {name: 'Cartera de cuero'}, -20);
  // 1) Prepaid pending purchase ($40 paid on day -12, received on day -5) -> must count $40 ONCE
  const prepaid = r.run('purchase', {name: 'Cuero vacuno', unit: 'metros', qty: 4, payment: 40, paid: true, received: false}, -12);
  r.run('receivePurchase', {id: prepaid.id, date: localDay(-5)}, -5);
  // 2) Unpaid received purchase ($60 agreed cost, received day -10, paid day -2) -> must count $60 ONCE on day -2
  const unpaidFirst = r.run('purchase', {materialId: prepaid.materialId, name: 'Cuero vacuno', unit: 'metros', qty: 6, payment: 60, paid: false, received: true}, -10);
  // 3) Still-unpaid pending order ($120) -> must count $0 in cash/expenses!
  r.run('purchase', {name: 'Hilo encerado', unit: 'metros', qty: 100, payment: 120, paid: false, received: false}, -3);

  // Produce 10 wallets (consumes 8m leather @ $10/m = $80, leaving 2m leather)
  r.run('produce', {productId: p.id, qty: 10, minutes: 300, materials: [{materialId: prepaid.materialId, qty: 8}]}, -9);
  // Sell only 2 wallets (leaving 8 unsold = $64 tied up in finished stock)
  r.run('sell', {productId: p.id, qty: 2, payment: 50, minutes: 10}, -2);

  // Settle unpaidFirst on day -2 ($60 paid in 7d window)
  r.run('payPurchase', {id: unpaidFirst.id, date: localDay(-2)}, -2);

  // Recurring monthly rent ($300): confirm Nov payment (day -4), leave Dec due unconfirmed!
  const rule = r.run('recurring', {name: 'Alquiler del taller', payment: 300, startDate: '2026-11-01'}, -31);
  r.run('expense', {name: 'Alquiler del taller', payment: 300, paidDate: localDay(-4), ruleId: rule.id, dueDate: '2026-11-01'}, -4);
  assert.equal(Core.dueExpenses(r.state, localDay(0)).length, 1, 'December rent reminder stays unconfirmed');

  // Verify exact cash & zero double-counting:
  // In: $50 (5000c). Out: $40 (prepaid, day -12) + $60 (unpaidFirst paid day -2) + $300 (rent day -4) = $400 (40000c).
  // Unpaid $120 thread + unconfirmed Dec $300 rent = $0. Cash = -$350 (-35000c).
  const {m7, m30, mAll, h7} = assertImmutabilityAndPeriods(r.state, 'S4 Rent Heavy');
  assert.equal(mAll.cashCents, -35000);
  assert.equal(mAll.card2.expenseOutCents, 40000, 'Zero double-counting across prepaid+receive and received+pay');
  assert.equal(m7.card2.purchaseOutCents, 6000, '7d includes only $60 paid on day -2 (not $40 prepaid day -12)');
  assert.equal(m7.card2.otherExpensesCents, 30000, '7d includes $300 confirmed rent (not unconfirmed reminder)');
  assert.equal(m7.card2.expenseOutCents, 36000);
  assert.equal(m7.card2.cashChangeCents, 5000 - 36000);
  assert.equal(m30.card2.purchaseOutCents, 10000, '30d includes both $40 (day -12) and $60 (day -2)');

  // Check burn of leather: 8m in 9d -> 0.889m/d -> 2m left -> 2.25d (red -> P1_BUY_NOW takes priority over P2).
  // Now top up leather slightly to 4m (4.5d left -> amber) so P2_NEGATIVE_CASH_TIED_UP triggers!
  r.run('purchase', {materialId: prepaid.materialId, name: 'Cuero vacuno', unit: 'metros', qty: 2, payment: 20, paid: true, received: true}, -1);
  const {m7: mP2, h7: hP2} = assertImmutabilityAndPeriods(r.state, 'S4 P2 Negative Cash');
  assert.equal(mP2.card1.code, 'P2_NEGATIVE_CASH_TIED_UP');
  assert.equal(mP2.card1.cashCents, -37000);
  assert.equal(mP2.card1.tiedUpCents, 6400);
  assert.ok(hP2.en.includes('Your recorded balance is negative (-$370.00). You also have $64.00 in products ready to sell.'));
  assert.ok(!hP2.en.includes('because you have'), 'Copy must remain strictly non-causal');

  // Sub-probe S4b: Negative cash (-$470) when ALL stock is healthy (no buyNext shortfall)
  r.run('purchase', {materialId: prepaid.materialId, name: 'Cuero vacuno', unit: 'metros', qty: 10, payment: 100, paid: true, received: true}, 0);
  const mNegHealthy = Resumen.computeResumenModel(r.state, Core, {nowMs: NOW, periodDays: 7});
  assert.equal(mNegHealthy.cashCents, -47000);
  assert.equal(mNegHealthy.card4.cashShortfall, false);
  // Document observed behavior: with healthy stock & negative cash, Card 1 falls through P2 to Green P4_TOP_PRODUCT!
  assert.equal(mNegHealthy.card1.code, 'P4_TOP_PRODUCT', 'AUDIT NOTE: negative cash without buyNext shortfall does not trigger P2');
  assert.equal(mNegHealthy.card1.tone, 'green');
});

// ---------------------------------------------------------------------------
// S5: Pending deliveries (full coverage vs partial vs blocked production)
// ---------------------------------------------------------------------------
test('S5 (Pending deliveries): full coverage, partial coverage, blocked production & 2-material mixed coverage', () => {
  const r = makeRunner();
  const p = r.run('product', {name: 'Jabón artesanal de lavanda'}, -15);
  const oil = r.run('purchase', {name: 'Aceite de oliva', unit: 'litros', qty: 4, payment: 40}, -12);
  const ess = r.run('purchase', {name: 'Esencia de lavanda', unit: 'litros', qty: 2, payment: 60}, -12);

  // Produce 10 soaps on day -10 consuming ALL 4 L oil + 2 L essence
  r.run('produce', {productId: p.id, qty: 10, minutes: 120, materials: [
    {materialId: oil.materialId, qty: 4},
    {materialId: ess.materialId, qty: 2}
  ]}, -10);
  // Sell 5 soaps on day -8, leaving 5 soaps (10d span -> 0.5/d -> 10d left, no makeNext alert yet)
  r.run('sell', {productId: p.id, qty: 5, payment: 75, minutes: 15}, -8);

  // Partial pending delivery on Oil (1 L pending vs 2.8 L 7d burn need -> uncovered 1.8 L)
  r.run('purchase', {materialId: oil.materialId, name: 'Aceite de oliva', unit: 'litros', qty: 1, payment: 12, paid: false, received: false}, -1);
  // Full pending delivery on Essence (3 L pending >= 1.4 L 7d burn need -> fully covered!)
  r.run('purchase', {materialId: ess.materialId, name: 'Esencia de lavanda', unit: 'litros', qty: 3, payment: 90, paid: false, received: false}, -1);

  const {m7: mPart, h7: hPart} = assertImmutabilityAndPeriods(r.state, 'S5 Partial vs Full');
  const oilRow = mPart.card4.buyNext.find(x => x.materialId === oil.materialId);
  const essRow = mPart.card4.buyNext.find(x => x.materialId === ess.materialId);
  assert.equal(oilRow.pendingCovered, false);
  assert.equal(oilRow.pendingQty, 1);
  assert.equal(oilRow.buyQty, 2);
  assert.equal(oilRow.estCostCents, 2400); // 2 L * $12/L
  assert.equal(essRow.pendingCovered, true);
  assert.equal(essRow.tone, 'info');
  assert.equal(essRow.buyQty, null);
  assert.equal(essRow.estCostCents, null);
  assert.equal(mPart.card4.totalEstBuyCents, 2400, 'Fully covered essence excluded from totalEstBuyCents');
  assert.ok(hPart.en.includes('Buy ~2 litres more (~$24.00)'));
  assert.ok(hPart.en.includes('Delivery pending: 3 litres'));
  assert.equal(mPart.card1.code, 'P1_BUY_NOW');
  assert.equal(mPart.card1.material, 'Aceite de oliva');

  // Pending stock must NEVER allow production in Core
  assert.throws(() => Core.apply(r.state, 'produce', {productId: p.id, qty: 1, minutes: 10, materials: [
    {materialId: oil.materialId, qty: 0.4}, {materialId: ess.materialId, qty: 0.2}
  ]}), 'Pending deliveries must remain unavailable for Core produce');

  // Now sell remaining 5 soaps so product is out of stock (makeNext needs 7 units: 2.8 L oil + 1.4 L essence).
  // Note: Essence (material 2) IS fully covered (3 L >= 1.4 L), Oil (material 1) is NOT (1 L < 2.8 L).
  // Swap order check too: let's add a second product whose FIRST recipe material is covered (Essence) and SECOND is uncovered (Oil)!
  const pRev = r.run('product', {name: 'Bálsamo lavanda (orden inverso)'}, -15);
  r.run('saveTemplate', {productId: pRev.id, qty: 5, materials: [
    {materialId: ess.materialId, qty: 1}, // covered by 3 L pending!
    {materialId: oil.materialId, qty: 2}  // NOT covered (only 1 L pending)!
  ]}, -15);
  // Produce & sell pRev? No, give it 1 resale? No, produce requires stock; just test p first, then test pRev via template after 1 unit produced & sold
  r.run('sell', {productId: p.id, qty: 5, payment: 75, minutes: 15}, -1);
  const {m7: mBlocked} = assertImmutabilityAndPeriods(r.state, 'S5 Blocked Partial');
  const soapMake = mBlocked.card4.makeNext.find(x => x.productId === p.id);
  assert.equal(soapMake.materialStatus, 'missing');
  assert.equal(mBlocked.card1.code, 'P1_BUY_FIRST_TO_MAKE');
  assert.equal(mBlocked.card1.material, 'Aceite de oliva');

  // Now cover Oil fully too (+4 L pending -> 5 L total pending)
  r.run('purchase', {materialId: oil.materialId, name: 'Aceite de oliva', unit: 'litros', qty: 4, payment: 48, paid: false, received: false}, 0);
  const {m7: mFull, h7: hFull} = assertImmutabilityAndPeriods(r.state, 'S5 Fully Covered');
  assert.equal(mFull.card4.buyNext.every(x => x.pendingCovered && x.tone === 'info'), true);
  assert.equal(mFull.card4.totalEstBuyCents, 0);
  assert.equal(mFull.card4.makeNext[0].materialStatus, 'pending');
  assert.equal(mFull.card1.code, 'P1_DELIVERY_PENDING');
  assert.equal(mFull.card1.tone, 'info');
  assert.ok(hFull.en.includes('Production of Jabón artesanal de lavanda is waiting for a material delivery.'));
  assert.ok(!hFull.en.includes('Buy ~'), 'Fully covered pending deliveries must suppress Buy ~ lines');

  // Sub-probe S5b: First missing material covered by pending delivery, second missing material uncovered!
  const rMix = makeRunner();
  const pMix = rMix.run('product', {name: 'Crema facial mixta'}, -12);
  const mCov = rMix.run('purchase', {name: 'Manteca de karité', unit: 'kg', qty: 1, payment: 20}, -12);
  const mUnc = rMix.run('purchase', {name: 'Vitamina E', unit: 'litros', qty: 1, payment: 50}, -12);
  rMix.run('produce', {productId: pMix.id, qty: 2, minutes: 30, materials: [
    {materialId: mCov.materialId, qty: 1},
    {materialId: mUnc.materialId, qty: 1}
  ]}, -10);
  rMix.run('sell', {productId: pMix.id, qty: 2, payment: 120, minutes: 10}, -1);
  // Cover ONLY Manteca (1st material in recipe) with 5 kg pending; Vitamina E (2nd material) has 0 pending!
  rMix.run('purchase', {materialId: mCov.materialId, name: 'Manteca de karité', unit: 'kg', qty: 5, payment: 100, paid: false, received: false}, 0);
  const {m7: mMix, h7: hMix} = assertImmutabilityAndPeriods(rMix.state, 'S5b Mixed 2-Mat');
  assert.equal(mMix.card1.code, 'P1_BUY_FIRST_TO_MAKE');
  assert.equal(mMix.card1.material, 'Vitamina E', 'Card 1 correctly identifies uncovered 2nd material');
  // Card 4 red chip must filter to uncoveredDeficit > 0 and agree with Card 1
  assert.ok(hMix.en.includes('Missing: Vitamina E') && !hMix.en.includes('Missing: Manteca de karité'));
  assert.ok(hMix.es.includes('Falta: Vitamina E') && !hMix.es.includes('Falta: Manteca de karité'));
});

// ---------------------------------------------------------------------------
// S6: Discounted multi-product sellCart baskets + edited/cancelled records
// ---------------------------------------------------------------------------
test('S6 (Baskets, edits & cancellations): discounted sellCart, loss basket, edits, cancelled records vanish completely', () => {
  const r = makeRunner();
  const pA = r.run('product', {name: 'Bufanda tejida'}, -15);
  const pB = r.run('product', {name: 'Gorro de lana'}, -15);
  const pC = r.run('product', {name: 'Guantes de lana'}, -15);
  const yarn = r.run('purchase', {name: 'Lana merino', unit: 'kg', qty: 10, payment: 100}, -14);

  const bA = r.run('produce', {productId: pA.id, qty: 10, minutes: 200, materials: [{materialId: yarn.materialId, qty: 4}]}, -12); // $4/u, 20m/u
  const bB = r.run('produce', {productId: pB.id, qty: 10, minutes: 100, materials: [{materialId: yarn.materialId, qty: 2}]}, -12); // $2/u, 10m/u
  const bC = r.run('produce', {productId: pC.id, qty: 10, minutes: 100, materials: [{materialId: yarn.materialId, qty: 2}]}, -12); // $2/u, 10m/u

  // Discounted 2-item basket: 2 Scarves @ $15 ($30) + 2 Hats @ $10 ($20) = $50 subtotal, paid $40 ($10 discount), 10 min shared selling time
  const cart1 = r.run('sellCart', {
    items: [{productId: pA.id, qty: 2, unitPrice: 15}, {productId: pB.id, qty: 2, unitPrice: 10}],
    payment: 40,
    minutes: 10
  }, -3);
  const tCart1 = Core.saleTotals(cart1, r.state);
  // Production time: 2*20m (2400s) + 2*10m (1200s) = 3600s; selling time = 600s ONCE -> total 4200s
  assert.equal(tCart1.seconds, 4200, 'Shared selling time & batch timeSeconds counted exactly once');
  assert.equal(tCart1.costCents, 1200);
  assert.equal(tCart1.netCents, 2800);

  // Edit cart1 (increase payment to $45) and edit bA (adjust production time from 200m to 300m -> 30m/u)
  r.run('editCart', {
    id: cart1.id,
    items: [{productId: pA.id, qty: 2, unitPrice: 15}, {productId: pB.id, qty: 2, unitPrice: 10}],
    payment: 45,
    minutes: 10
  }, -3);
  r.run('editProduction', {
    id: bA.id, productId: pA.id, qty: 10, minutes: 300,
    materials: [{materialId: yarn.materialId, qty: 4}]
  }, -12);

  // Add a cancelled sale, cancelled production, cancelled purchase, cancelled expense -> ALL must vanish
  const sCancel = r.run('sell', {productId: pC.id, qty: 3, payment: 1, minutes: 120}, -2); // would be a loss if not cancelled!
  r.run('cancelSale', {id: sCancel.id}, -2);
  const bCancel = r.run('produce', {productId: pC.id, qty: 5, minutes: 60, noMaterials: true, materials: []}, -2);
  r.run('cancelProduction', {id: bCancel.id}, -2);
  const pCancel = r.run('purchase', {name: 'Botones fantasma', unit: 'unidades', qty: 50, payment: 99, paid: true, received: true}, -2);
  r.run('cancelPurchase', {id: pCancel.id}, -2);
  const eCancel = r.run('expense', {name: 'Multa cancelada', payment: 500, paidDate: localDay(-1)}, -1);
  r.run('cancelExpense', {id: eCancel.id}, -1);

  // Verify cancelled records vanish completely & edited time/revenue reflected
  const {m7: mClean} = assertImmutabilityAndPeriods(r.state, 'S6 Edited + Cancelled');
  assert.equal(mClean.card2.salesCount, 1);
  assert.equal(mClean.card2.salesInCents, 4500);
  assert.equal(mClean.card2.netCents, 3300); // $45 - $12
  // Attributed seconds: 2*30m (3600s) + 2*10m (1200s) + 10m (600s) = 5400s
  assert.equal(mClean.card2.attributedSeconds, 5400);
  assert.equal(mClean.card2.otherExpensesCents, 0, 'Cancelled expense excluded');
  assert.equal(mClean.card2.purchaseOutCents, 0, 'Cancelled purchase excluded');
  assert.equal(mClean.readyUnitsTotal, 26, 'Cancelled batch excluded (8+8+10=26)');
  assert.equal(mClean.card3.allRows.reduce((s, x) => s + x.seconds, 0), 5400, 'Card 3 line seconds sum exactly to Card 2 attributedSeconds');
  assert.equal(mClean.card3.allRows.reduce((s, x) => s + x.netCents, 0), 3300, 'Card 3 line netCents sum exactly to Card 2 netCents');
  assert.notEqual(mClean.card1.code, 'P1_LOSS_SALE', 'Cancelled loss sale must not trigger P1_LOSS_SALE');

  // Now record a loss-making basket (2 Scarves cost $8 + 2 Gloves cost $4 = $12 cost, sold for $10 total!)
  r.run('sellCart', {
    items: [{productId: pA.id, qty: 2, unitPrice: 10}, {productId: pC.id, qty: 2, unitPrice: 5}],
    payment: 10,
    minutes: 5
  }, -1);
  const {m7: mLoss, h7: hLoss} = assertImmutabilityAndPeriods(r.state, 'S6 Loss Basket');
  assert.equal(mLoss.card1.code, 'P1_LOSS_SALE');
  assert.equal(mLoss.card1.product, 'Bufanda tejida + Guantes de lana');
  assert.ok(hLoss.en.includes('Bufanda tejida + Guantes de lana'));
  // Check Card 3 negative bar clamp on Gloves (cost $4, payment $3.33 -> net -$0.67 -> barPct 0, isNegative true)
  const gloveRow = mLoss.card3.allRows.find(x => x.productId === pC.id);
  assert.ok(gloveRow.netCents < 0);
  assert.equal(gloveRow.isNegative, true);
  assert.equal(gloveRow.barPct, 0);

  // Sub-probe S6b: Profitable basket containing a loss-making line (net basket > 0) does NOT trigger P1_LOSS_SALE
  const rBasket = makeRunner();
  const pHigh = rBasket.run('product', {name: 'Chaqueta cara'}, -12);
  const pLow = rBasket.run('product', {name: 'Cinturón margen alto'}, -12);
  rBasket.run('resale', {productId: pHigh.id, qty: 10, payment: 200}, -10); // $20/u
  rBasket.run('resale', {productId: pLow.id, qty: 10, payment: 50}, -10);   // $5/u
  rBasket.run('sellCart', {
    items: [{productId: pHigh.id, qty: 1, unitPrice: 10}, {productId: pLow.id, qty: 1, unitPrice: 25}],
    payment: 35,
    minutes: 10
  }, -1); // Jacket net -$10, Belt net +$20, basket net +$10
  const mMask = Resumen.computeResumenModel(rBasket.state, Core, {nowMs: NOW, periodDays: 7});
  assert.notEqual(mMask.card1.code, 'P1_LOSS_SALE', 'AUDIT NOTE: Basket-level netCents > 0 masks an individual loss-making line from Card 1');
  assert.ok(mMask.card3.allRows.find(x => x.productId === pHigh.id).netCents < 0);
});

// ---------------------------------------------------------------------------
// S7: Local calendar-day boundaries & time edge cases
// ---------------------------------------------------------------------------
test('S7 (Calendar boundaries & time states): Day -6/-7/-29/-30 cutoffs, sparse <7d fallback, timeKnown:false vs known 0s', () => {
  // Part A: Exact local calendar-day boundaries
  const r = makeRunner();
  const p = r.run('product', {name: 'Llavero grabado'}, -40);
  const pRes = r.run('product', {name: 'Bolsa de regalo'}, -40);
  r.run('produce', {productId: p.id, qty: 20, minutes: 200, noMaterials: true, materials: []}, -35); // 10m/u

  // Sales right on boundaries: Day -6 (in 7d), Day -7 (prior 7d, in 30d), Day -29 (in 30d), Day -30 (outside 30d, in all)
  r.run('sell', {productId: p.id, qty: 1, payment: 10, minutes: 0}, -6, 0);   // 00:00 local Day -6 -> IN 7d
  r.run('sell', {productId: p.id, qty: 1, payment: 20, minutes: 0}, -7, 23);  // 23:00 local Day -7 -> PRIOR 7d only
  r.run('sell', {productId: p.id, qty: 1, payment: 30, minutes: 0}, -29, 0);  // 00:00 local Day -29 -> IN 30d
  r.run('sell', {productId: p.id, qty: 1, payment: 40, minutes: 0}, -30, 23); // 23:00 local Day -30 -> OUTSIDE 30d, IN all

  // Purchases settled via paidAt on Day -6, Day -7, Day -29, Day -30
  for (const [d, amt] of [[-6, 5], [-7, 7], [-29, 11], [-30, 13]]) {
    const buy = r.run('purchase', {name: `Mat ${d}`, unit: 'unidades', qty: 5, payment: amt, paid: false, received: true}, -35);
    r.run('payPurchase', {id: buy.id, date: localDay(d)}, d);
  }
  // Expenses on paidDate Day -6, Day -7, Day -29, Day -30
  for (const [d, amt] of [[-6, 2], [-7, 3], [-29, 4], [-30, 6]]) {
    r.run('expense', {name: `Exp ${d}`, payment: amt, paidDate: localDay(d)}, d);
  }
  // Resale batches on Day -6, Day -7, Day -29, Day -30
  for (const [d, amt] of [[-6, 1], [-7, 2], [-29, 3], [-30, 4]]) {
    r.run('resale', {productId: pRes.id, qty: 2, payment: amt}, d, d === -6 || d === -29 ? 0 : 23);
  }

  const {m7, m30, mAll} = assertImmutabilityAndPeriods(r.state, 'S7 Boundaries');
  assert.equal(m7.card2.salesInCents, 1000, '7d includes Day -6 only');
  assert.equal(m7.card2.priorNetCents, 2000, 'Prior 7d includes Day -7 only');
  assert.equal(m7.card2.deltaPct, -50);
  assert.equal(m7.card2.purchaseOutCents, 600, '7d purchaseOut = $5 paidAt + $1 resale on Day -6');
  assert.equal(m7.card2.otherExpensesCents, 200, '7d otherExpenses = $2 on Day -6');

  assert.equal(m30.card2.salesInCents, 6000, '30d includes Day -6, -7, -29 ($10+$20+$30)');
  assert.equal(m30.card2.priorNetCents, 4000, 'Prior 30d includes Day -30 ($40)');
  assert.equal(m30.card2.purchaseOutCents, (5 + 7 + 11 + 1 + 2 + 3) * 100);
  assert.equal(m30.card2.otherExpensesCents, (2 + 3 + 4) * 100);

  assert.equal(mAll.card2.salesInCents, 10000, 'All time includes all 4 sales ($100)');
  assert.equal(mAll.card2.priorNetCents, null, 'All time has no invented prior period');
  assert.equal(mAll.card2.purchaseOutCents, (5 + 7 + 11 + 13 + 1 + 2 + 3 + 4) * 100);
  assert.equal(mAll.card2.otherExpensesCents, (2 + 3 + 4 + 6) * 100);

  // Part B: Sparse < 7d fallback + known 0s vs timeKnown:false
  const rSparse = makeRunner();
  const pMade = rSparse.run('product', {name: 'Pulsera'}, -3);
  const pUnused = rSparse.run('product', {name: 'Collar sin producir'}, -3);
  const beads = rSparse.run('purchase', {name: 'Cuentas', unit: 'unidades', qty: 10, payment: 10}, -3);
  rSparse.run('produce', {productId: pMade.id, qty: 4, minutes: 0, materials: [{materialId: beads.materialId, qty: 8}]}, -2); // known 0m
  rSparse.run('sell', {productId: pMade.id, qty: 2, payment: 20, minutes: 0}, -1); // known 0m -> zero_recorded!
  const {m7: mZero, h7: hZero} = assertImmutabilityAndPeriods(rSparse.state, 'S7b Sparse Zero Time');
  assert.equal(mZero.card2.timeState, 'zero_recorded');
  assert.equal(mZero.card2.avgHourlyCents, null);
  assert.ok(hZero.en.includes('No recorded duration') && !hZero.en.includes('Incomplete time'));
  assert.equal(mZero.card4.makeNext.length, 1, 'Never-produced/never-sold product excluded from sparse alerts');
  assert.equal(mZero.card4.makeNext[0].productId, pMade.id);
  assert.equal(mZero.card4.makeNext[0].daysLeft, null);
  assert.equal(mZero.card4.buyNext[0].daysLeft, null);
  assert.ok(pUnused.id);

  // Add 1 sale with explicit timeKnown: false -> switches to 'incomplete'
  rSparse.run('sell', {productId: pMade.id, qty: 1, payment: 10, timeKnown: false}, 0);
  const {m7: mInc, h7: hInc} = assertImmutabilityAndPeriods(rSparse.state, 'S7c Incomplete Time');
  assert.equal(mInc.card2.timeState, 'incomplete');
  assert.equal(mInc.card2.incompleteCount, 1);
  assert.equal(mInc.card2.avgHourlyCents, null);
  assert.ok(hInc.en.includes('Incomplete time') && hInc.en.includes('Go to History'));

  // Part C: Older sales only (0 sales in last 7d) viewed under v2.28.1 default 'all' period
  const rOld = makeRunner();
  const pOld = rOld.run('product', {name: 'Bolso antiguo'}, -25);
  rOld.run('resale', {productId: pOld.id, qty: 10, payment: 50}, -20);
  rOld.run('sell', {productId: pOld.id, qty: 2, payment: 40, minutes: 20}, -15);
  const {mAll: mOldAll, hAll: hOldAll} = assertImmutabilityAndPeriods(rOld.state, 'S7d No 7d Sales on All');
  assert.equal(mOldAll.card1.code, 'P4_NO_SALES_7D');
  assert.ok(hOldAll.en.includes('Check 30 days or All time below'));
  assert.ok(hOldAll.es.includes('Revisa 30 días o Todo abajo'));
});

// ---------------------------------------------------------------------------
// S8: Scale & numerical safety stress test (500 transactions, 6 products, 12 materials)
// ---------------------------------------------------------------------------
test('S8 (Scale & numerical safety): 500 transactions across 6 products & 12 materials, ES/EN HTML safety & speed', () => {
  const r = makeRunner();
  let txCount = 0;
  const products = [];
  const materials = [];
  const unitCycle = ['kg', 'gramos', 'litros', 'metros', 'unidades'];

  for (let i = 0; i < 6; i++) {
    products.push(r.run('product', {name: `Producto #${i + 1} <Artisanal & "Premium">`}, -50));
    txCount++;
  }
  for (let i = 0; i < 12; i++) {
    const unit = unitCycle[i % unitCycle.length];
    const buy = r.run('purchase', {name: `Material ${i + 1} (${unit})`, unit, qty: 500, payment: 100 + i * 15}, -48);
    materials.push({id: buy.materialId, name: `Material ${i + 1} (${unit})`, unit});
    txCount++;
  }

  // Generate ~482 additional operations across days -45..0 to hit exactly 500 Core.apply transactions
  // 4 manufactured products (0..3) + 2 resale products (4..5)
  for (let d = -45; d <= 0 && txCount < 500; d++) {
    const idx = Math.abs(d);
    // Periodic restock purchases (including some pending/unpaid)
    if (idx % 5 === 0 && txCount < 500) {
      const m = materials[idx % 12];
      const pending = idx % 15 === 0;
      r.run('purchase', {materialId: m.id, name: m.name, unit: m.unit, qty: 40, payment: 25 + (idx % 10), paid: !pending, received: !pending}, d);
      txCount++;
    }
    // Produce batches for manufactured products
    for (let p = 0; p < 4 && txCount < 500; p++) {
      if ((idx + p) % 2 === 0) {
        const m1 = materials[(p * 2) % 12], m2 = materials[(p * 2 + 1) % 12];
        r.run('produce', {
          productId: products[p].id,
          qty: 6,
          minutes: 30 + p * 15,
          materials: [{materialId: m1.id, qty: 0.75}, {materialId: m2.id, qty: 1.25}]
        }, d);
        txCount++;
      }
    }
    // Resale stock for products 4 and 5
    if (idx % 3 === 0 && txCount < 500) {
      const rp = products[4 + (idx % 2)];
      r.run('resale', {productId: rp.id, qty: 10, payment: 30 + (idx % 5) * 4}, d);
      txCount++;
    }
    // Single sales
    for (let p = 0; p < 6 && txCount < 500; p++) {
      if (Core.stock(r.state, products[p].id) >= 2 && (idx + p) % 2 === 1) {
        const sale = r.run('sell', {productId: products[p].id, qty: 2, payment: 28 + p * 6, minutes: p >= 4 ? 10 : 5}, d);
        txCount++;
        // Cancel every 25th sale to mix cancelled rows at scale
        if (txCount % 25 === 0 && txCount < 500) {
          r.run('cancelSale', {id: sale.id}, d);
          txCount++;
        }
      }
    }
    // Multi-product basket sale
    if (idx % 2 === 0 && txCount < 500 && Core.stock(r.state, products[0].id) >= 1 && Core.stock(r.state, products[4].id) >= 1) {
      r.run('sellCart', {
        items: [{productId: products[0].id, qty: 1, unitPrice: 18}, {productId: products[4].id, qty: 1, unitPrice: 14}],
        payment: 30,
        minutes: 8
      }, d);
      txCount++;
    }
    // Ordinary expense
    if (idx % 4 === 0 && txCount < 500) {
      r.run('expense', {name: `Gasto operativo ${idx}`, payment: 12 + (idx % 7), paidDate: localDay(d)}, d);
      txCount++;
    }
  }

  // Top up to exactly 500 transactions if short
  while (txCount < 500) {
    r.run('expense', {name: `Gasto extra ${txCount}`, payment: 5, paidDate: localDay(-1)}, -1);
    txCount++;
  }
  assert.equal(txCount, 500, 'Executed exactly 500 Core.apply transactions');

  const before = JSON.stringify(r.state);
  const t0 = performance.now();
  const models = {};
  for (const periodDays of [7, 30, 'all']) {
    for (const metric of ['hourly', 'units', 'revenue']) {
      models[`${periodDays}-${metric}`] = Resumen.computeResumenModel(r.state, Core, {nowMs: NOW, periodDays, metric});
    }
  }
  const tCompute = performance.now() - t0;

  const t1 = performance.now();
  for (const [k, m] of Object.entries(models)) {
    const out = assertCleanHtml(m, `S8 ${k}`);
    assert.ok(!out.en.includes('<Artisanal'), 'HTML tags in product names must be escaped at scale');
    assert.ok(out.en.includes('&lt;Artisanal &amp; &quot;Premium&quot;&gt;'));
  }
  const tRender = performance.now() - t1;

  // Measure single-pass cold compute + render time
  const tSingle0 = performance.now();
  const singleModel = Resumen.computeResumenModel(r.state, Core, {nowMs: NOW, periodDays: 'all', metric: 'hourly'});
  I18n.setLanguage('en', {getItem() {}, setItem() {}});
  Resumen.renderResumenHTML(singleModel, I18n);
  const tSingle = performance.now() - tSingle0;

  assert.equal(JSON.stringify(r.state), before, 'Zero state mutation after 9 model passes + 18 HTML renders');
  assert.equal(singleModel.card2.cashChangeCents, Core.totals(r.state).cashCents, 'All-time cash reconciles with Core at 500 tx');
  assert.ok(tSingle < 100, `Single compute+render must stay well under 100ms (got ${tSingle.toFixed(2)}ms)`);
  console.log(`S8 Perf (500 tx, 6 products, 12 materials): single=${tSingle.toFixed(2)}ms, 9x compute=${tCompute.toFixed(2)}ms, 18x render=${tRender.toFixed(2)}ms`);
});

test('i18n completeness: every Spanish string key in resumen.js has an EN entry in i18n.js', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '../task-based/resumen.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(__dirname, '../task-based/i18n.js'), 'utf8');
  const EN = JSON.parse(i18nSrc.match(/const EN = (\{.*\});/)[1]);
  const keys = new Set(['Urgente', 'Atención', 'Bien', 'Empezar', 'Entrega pendiente', 'Pronto', 'Ventas', 'Gastos', 'Saldo de caja registrado', 'Cambio de caja registrado']);
  for (const m of src.matchAll(/tx\('([^']+)'/g)) keys.add(m[1]);
  for (const m of src.matchAll(/card\([^,]+,\s*'([^']+)'/g)) keys.add(m[1]);
  for (const m of src.matchAll(/segBtn\([^,]+,[^,]+,[^,]+,\s*'([^']+)'(?:,\s*'([^']+)')?/g)) {
    keys.add(m[1]);
    if (m[2]) keys.add(m[2]);
  }
  const block = src.slice(src.indexOf('const CARD1_COPY'), src.indexOf('function renderResumenHTML'));
  for (const m of block.matchAll(/'([^']{3,})'/g)) keys.add(m[1]);
  const missing = [...keys].filter(k => !(k in EN));
  assert.deepEqual(missing, [], `Missing EN translations in i18n.js: ${missing.join(', ')}`);
});

test('visual polish: light Avg pill clamped 16..84% with exact hairline stem & magnifying-glass Summary tab icon', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '../task-based/summary.css'), 'utf8');
  const htmlFile = fs.readFileSync(path.join(__dirname, '../task-based/index.html'), 'utf8');
  assert.ok(css.includes('.resumen-avg-pill') && css.includes('background:var(--fondo)') && css.includes('border:1px solid var(--gris-borde)'));
  assert.ok(css.includes('.resumen-avg-stem') && css.includes('border-left:2px dashed var(--gris-oscuro)'));
  assert.ok(htmlFile.includes('data-view="summary"') && htmlFile.includes('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/>'));
  // Trigger extreme hairlinePct (100% in S3-like case) to confirm pill clamps to 84% while stem stays at exact 100%
  const r = makeRunner();
  const p1 = r.run('product', {name: 'Made'}), p2 = r.run('product', {name: 'Resold'});
  r.run('produce', {productId: p1.id, qty: 5, minutes: 60, noMaterials: true, materials: []});
  r.run('resale', {productId: p2.id, qty: 5, payment: 5});
  r.run('sell', {productId: p1.id, qty: 1, payment: 10, minutes: 0});
  r.run('sell', {productId: p2.id, qty: 1, payment: 45, minutes: 0});
  const m = Resumen.computeResumenModel(r.state, Core, {nowMs: NOW, periodDays: 7});
  assert.equal(m.card3.hairlinePct, 100);
  const out = assertCleanHtml(m, 'Visual Avg Pill');
  assert.ok(out.en.includes('class="resumen-avg-pill" style="left:84%"'), 'Pill clamps to 84% near right edge');
  assert.ok(out.en.includes('class="resumen-avg-stem" style="left:100%"'), 'Stem aligns to exact hairlinePct (100%)');
  // QA-1: Card 1 urgency-tinted Next step callout box rules exist in summary.css
  assert.ok(css.includes('.resumen-tone-red .resumen-act') && css.includes('var(--rojo-claro)'));
  assert.ok(css.includes('.resumen-tone-amber .resumen-act') && css.includes('var(--naranja-claro)'));
  assert.ok(css.includes('.resumen-tone-green .resumen-act') && css.includes('var(--verde-claro)'));
});

test('QA-2 & QA-3: scale-aware buy rounding across all units and continuous Card 3 HSL performance gradient', () => {
  // Discrete unidades: always whole integers >= 1, scaling up smoothly
  assert.equal(Resumen.roundBuyQty(0.2, 'unidades'), 1);
  assert.equal(Resumen.roundBuyQty(1.5, 'unidades'), 2);
  assert.equal(Resumen.roundBuyQty(5.5, 'unidades'), 6);
  assert.equal(Resumen.roundBuyQty(25, 'unidades'), 25);
  assert.equal(Resumen.roundBuyQty(26, 'unidades'), 30);
  assert.equal(Resumen.roundBuyQty(105, 'unidades'), 110);

  // Grams: never rounds low usage to 0; 10 g stays 10 g; 155 g rounds cleanly to 200 g
  assert.equal(Resumen.roundBuyQty(0.05, 'gramos'), 0.1);
  assert.equal(Resumen.roundBuyQty(0.1, 'gramos'), 0.1);
  assert.equal(Resumen.roundBuyQty(3.2, 'gramos'), 4);
  assert.equal(Resumen.roundBuyQty(10, 'gramos'), 10);
  assert.equal(Resumen.roundBuyQty(12, 'gramos'), 15);
  assert.equal(Resumen.roundBuyQty(60, 'gramos'), 75);
  assert.equal(Resumen.roundBuyQty(100, 'gramos'), 100);
  assert.equal(Resumen.roundBuyQty(155, 'gramos'), 200);
  assert.equal(Resumen.roundBuyQty(620, 'gramos'), 700);

  // Continuous kg / litros / metros: preserves tiny decimals without zeroing, rounds larger amounts cleanly
  assert.equal(Resumen.roundBuyQty(0.004, 'kg'), 0.01);
  assert.equal(Resumen.roundBuyQty(0.035, 'kg'), 0.04);
  assert.equal(Resumen.roundBuyQty(0.5556, 'kg'), 0.6);
  assert.equal(Resumen.roundBuyQty(1.2, 'litros'), 1.5);
  assert.equal(Resumen.roundBuyQty(1.8, 'litros'), 2);
  assert.equal(Resumen.roundBuyQty(6.2, 'metros'), 7);
  assert.equal(Resumen.roundBuyQty(27, 'metros'), 30);

  // Card 3 HSL performance gradient landmarks
  assert.equal(Resumen.hourlyBarColor(null, 1000), null);
  assert.equal(Resumen.hourlyBarColor(-500, 1000), 'hsl(0,68%,50%)');
  assert.equal(Resumen.hourlyBarColor(400, 1000), 'hsl(0,68%,50%)');     // far below avg -> strong red
  assert.equal(Resumen.hourlyBarColor(850, 1000), 'hsl(45,72%,47%)');    // slightly below avg -> warm yellow
  assert.equal(Resumen.hourlyBarColor(1000, 1000), 'hsl(92,34%,52%)');   // right at avg -> desaturated yellow-green
  assert.equal(Resumen.hourlyBarColor(1500, 1000), 'hsl(148,70%,34%)');  // far above avg -> strong green
  assert.equal(Resumen.hourlyBarColor(2200, 1000), 'hsl(148,70%,34%)');  // clamped strong green
});
