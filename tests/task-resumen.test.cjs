const { test } = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../task-based/core.js');
const Resumen = require('../task-based/resumen.js');

const DAY_MS = 86400000;
const REF_NOW_MS = Date.parse('2026-12-01T12:00:00.000Z');

const NAMES = {
  pPeq: 'Small Candle',
  pGra: 'Large Premium Candle',
  pMini: 'Mini Candle Set (x3)',
  mCera: 'Vegetable wax',
  mPabilo: 'Wicks',
  mFrasco: 'Glass jars',
  mEsen: 'Fragrance oil',
  mEnv: 'Mini containers'
};

function createRunner(nowMs = REF_NOW_MS) {
  let state = Core.empty();
  const refs = {};
  const tables = {
    product: 'products',
    purchase: 'purchases',
    produce: 'batches',
    sell: 'sales',
    sellCart: 'sales'
  };

  function run(cmd, input, daysAgo, offsetMin = 0, refKey = null) {
    const out = Core.apply(state, cmd, input);
    state = out.state;
    const table = tables[cmd];
    if (table) {
      const created = state[table].find(r => r.id === out.result.id);
      if (created && daysAgo !== undefined) {
        created.createdAt = new Date(nowMs - Math.round(daysAgo * DAY_MS) - offsetMin * 60000).toISOString();
      }
      if (cmd === 'purchase' && created) {
        const mat = state.materials.find(m => m.id === out.result.materialId);
        if (mat && Date.parse(mat.createdAt) > Date.parse(created.createdAt)) {
          mat.createdAt = created.createdAt;
        }
      }
    }
    if (refKey) refs[refKey] = cmd === 'purchase' ? out.result.materialId : out.result.id;
    Core.validate(state);
    return out.result;
  }

  return {
    get state() { return state; },
    refs,
    run
  };
}

function buildScenario1(nowMs = REF_NOW_MS) {
  const r = createRunner(nowMs);
  const { refs } = r;

  r.run('product', { name: NAMES.pPeq }, 27.5, 50, 'pPeq');
  r.run('product', { name: NAMES.pGra }, 27.5, 49, 'pGra');
  r.run('product', { name: NAMES.pMini }, 27.5, 48, 'pMini');

  r.run('purchase', { name: NAMES.mCera, qty: 16, unit: 'kg', payment: 64.0 }, 27.4, 40, 'mCera');
  r.run('purchase', { name: NAMES.mPabilo, qty: 200, unit: 'unidades', payment: 14.0 }, 27.4, 39, 'mPabilo');
  r.run('purchase', { name: NAMES.mFrasco, qty: 20, unit: 'unidades', payment: 90.0 }, 27.4, 38, 'mFrasco');
  r.run('purchase', { name: NAMES.mEsen, qty: 1500, unit: 'gramos', payment: 81.0 }, 27.4, 37, 'mEsen');
  r.run('purchase', { name: NAMES.mEnv, qty: 72, unit: 'unidades', payment: 86.4 }, 27.4, 36, 'mEnv');

  // Early batches (outside 14d burn window)
  r.run('produce', {
    productId: refs.pGra, qty: 7, minutes: 525, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 3.85 }, { materialId: refs.mPabilo, qty: 14 },
      { materialId: refs.mFrasco, qty: 7 }, { materialId: refs.mEsen, qty: 420 }
    ]
  }, 27.2, 30);
  r.run('produce', {
    productId: refs.pPeq, qty: 8, minutes: 480, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 2.2 }, { materialId: refs.mPabilo, qty: 8 },
      { materialId: refs.mFrasco, qty: 8 }, { materialId: refs.mEsen, qty: 240 }
    ]
  }, 27.2, 20);
  r.run('produce', {
    productId: refs.pMini, qty: 8, minutes: 600, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 2.4 }, { materialId: refs.mPabilo, qty: 24 },
      { materialId: refs.mEsen, qty: 240 }, { materialId: refs.mEnv, qty: 24 }
    ]
  }, 27.2, 10);

  // Week 1 & 2 sales
  const earlySales = [
    ['pGra', 38.0, 26.2], ['pPeq', 19.99, 25.8], ['pPeq', 19.99, 25.1], ['pMini', 16.5, 24.7],
    ['pGra', 38.0, 24.2], ['pPeq', 19.99, 23.4], ['pMini', 16.5, 23.1], ['pPeq', 19.99, 22.3],
    ['pGra', 38.0, 21.5], ['pMini', 16.5, 21.2],
    ['pGra', 38.0, 20.2], ['pPeq', 19.99, 19.5], ['pMini', 16.5, 19.1], ['pGra', 38.0, 18.4],
    ['pPeq', 19.99, 18.1], ['pGra', 38.0, 16.5], ['pPeq', 19.99, 16.2], ['pPeq', 19.99, 15.4],
    ['pMini', 16.5, 15.1], ['pGra', 38.0, 14.6]
  ];
  for (const [key, payment, daysAgo] of earlySales) {
    r.run('sell', { productId: refs[key], qty: 1, payment, minutes: 0, timeKnown: true }, daysAgo);
  }

  // Mid-month restocks (inside 30d, outside 7d)
  r.run('purchase', { name: NAMES.mCera, qty: 12, unit: 'kg', payment: 48.0 }, 14.4, 30);
  r.run('purchase', { name: NAMES.mFrasco, qty: 15, unit: 'unidades', payment: 67.5 }, 14.4, 20);
  r.run('purchase', { name: NAMES.mEsen, qty: 1000, unit: 'gramos', payment: 54.0 }, 14.4, 10);

  // Recent 14d production batches
  r.run('produce', {
    productId: refs.pGra, qty: 7, minutes: 525, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 3.85 }, { materialId: refs.mPabilo, qty: 14 },
      { materialId: refs.mFrasco, qty: 7 }, { materialId: refs.mEsen, qty: 420 }
    ]
  }, 13.3, 20);
  r.run('produce', {
    productId: refs.pPeq, qty: 10, minutes: 600, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 2.75 }, { materialId: refs.mPabilo, qty: 10 },
      { materialId: refs.mFrasco, qty: 10 }, { materialId: refs.mEsen, qty: 300 }
    ]
  }, 13.3, 10);
  r.run('produce', {
    productId: refs.pMini, qty: 15, minutes: 1125, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 4.5 }, { materialId: refs.mPabilo, qty: 45 },
      { materialId: refs.mEsen, qty: 450 }, { materialId: refs.mEnv, qty: 45 }
    ]
  }, 11.4, 10);

  // Prior week sales (14d..7d)
  const priorWeekSales = [
    ['pGra', 38.0, 13.1], ['pPeq', 19.99, 12.6], ['pPeq', 19.99, 12.2], ['pMini', 16.5, 11.8],
    ['pGra', 38.0, 11.1], ['pMini', 16.5, 10.6], ['pPeq', 19.99, 10.1], ['pMini', 16.5, 9.6],
    ['pGra', 38.0, 9.2], ['pPeq', 19.99, 8.5], ['pMini', 16.5, 8.1], ['pGra', 38.0, 7.4],
    ['pMini', 16.5, 7.2]
  ];
  for (const [key, payment, daysAgo] of priorWeekSales) {
    r.run('sell', { productId: refs[key], qty: 1, payment, minutes: 0, timeKnown: true }, daysAgo);
  }

  // Current week sales (7d..0d, including multi-product sellCart)
  const weekSales = [
    ['pGra', 38.0, 6.2], ['pPeq', 19.99, 5.7], ['pPeq', 19.99, 5.1], ['pMini', 16.5, 4.6],
    ['pGra', 38.0, 4.1], ['pMini', 16.5, 3.5], ['pMini', 16.5, 3.1]
  ];
  for (const [key, payment, daysAgo] of weekSales) {
    r.run('sell', { productId: refs[key], qty: 1, payment, minutes: 0, timeKnown: true }, daysAgo);
  }
  r.run('sellCart', {
    items: [
      { productId: refs.pGra, qty: 1, unitPrice: 38.0 },
      { productId: refs.pPeq, qty: 1, unitPrice: 19.99 }
    ],
    payment: 57.99,
    minutes: 0,
    timeKnown: true
  }, 2.2);
  r.run('sell', { productId: refs.pMini, qty: 1, payment: 16.5, minutes: 0, timeKnown: true }, 1.6);
  r.run('sell', { productId: refs.pMini, qty: 1, payment: 16.5, minutes: 0, timeKnown: true }, 0.8);
  r.run('sell', { productId: refs.pPeq, qty: 1, payment: 19.99, minutes: 0, timeKnown: true }, 0.3);

  // Recent mini-container price jump purchase ($1.70/unit vs $1.20/unit)
  r.run('purchase', { name: NAMES.mEnv, qty: 27, unit: 'unidades', payment: 45.9 }, 0.1);

  return r;
}

function buildScenario2(nowMs = REF_NOW_MS) {
  const r = buildScenario1(nowMs);
  const { refs } = r;

  r.run('purchase', { name: NAMES.mFrasco, qty: 22, unit: 'unidades', payment: 99.0 }, 0.05, 12);
  r.run('purchase', { name: NAMES.mEsen, qty: 1000, unit: 'gramos', payment: 54.0 }, 0.05, 10);
  r.run('purchase', { name: NAMES.mCera, qty: 5, unit: 'kg', payment: 20.0 }, 0.05, 8);

  r.run('produce', {
    productId: refs.pGra, qty: 6, minutes: 450, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 3.3 }, { materialId: refs.mPabilo, qty: 12 },
      { materialId: refs.mFrasco, qty: 6 }, { materialId: refs.mEsen, qty: 360 }
    ]
  }, 0.03, 5);
  r.run('produce', {
    productId: refs.pPeq, qty: 4, minutes: 240, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 1.1 }, { materialId: refs.mPabilo, qty: 4 },
      { materialId: refs.mFrasco, qty: 4 }, { materialId: refs.mEsen, qty: 120 }
    ]
  }, 0.02, 2);

  return r;
}

function buildScenario4(nowMs = REF_NOW_MS) {
  const r = createRunner(nowMs);
  const { refs } = r;

  r.run('product', { name: NAMES.pPeq }, 2.8, 30, 'pPeq');
  r.run('purchase', { name: NAMES.mCera, qty: 4, unit: 'kg', payment: 16.0 }, 2.7, 25, 'mCera');
  r.run('purchase', { name: NAMES.mPabilo, qty: 20, unit: 'unidades', payment: 1.4 }, 2.7, 24, 'mPabilo');
  r.run('purchase', { name: NAMES.mFrasco, qty: 7, unit: 'unidades', payment: 31.5 }, 2.7, 23, 'mFrasco');
  r.run('purchase', { name: NAMES.mEsen, qty: 200, unit: 'gramos', payment: 10.8 }, 2.7, 22, 'mEsen');

  r.run('produce', {
    productId: refs.pPeq, qty: 2, minutes: 120, timeKnown: true,
    materials: [
      { materialId: refs.mCera, qty: 0.55 }, { materialId: refs.mPabilo, qty: 2 },
      { materialId: refs.mFrasco, qty: 2 }, { materialId: refs.mEsen, qty: 60 }
    ]
  }, 2.5, 15);
  r.run('produce', {
    productId: refs.pPeq, qty: 3, minutes: 0, timeKnown: false,
    materials: [
      { materialId: refs.mCera, qty: 0.825 }, { materialId: refs.mPabilo, qty: 3 },
      { materialId: refs.mFrasco, qty: 3 }, { materialId: refs.mEsen, qty: 90 }
    ]
  }, 1.8, 10);

  r.run('sell', { productId: refs.pPeq, qty: 1, payment: 19.99, minutes: 0, timeKnown: true }, 2.1);
  r.run('sell', { productId: refs.pPeq, qty: 1, payment: 19.99, minutes: 0, timeKnown: true }, 1.4);
  r.run('sell', { productId: refs.pPeq, qty: 1, payment: 19.99, minutes: 0, timeKnown: true }, 0.4);

  return r;
}

function assertNoInvalidNumbers(value, path = 'root') {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${path}: ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoInvalidNumbers(item, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertNoInvalidNumbers(v, `${path}.${k}`);
  }
}

test('Scenario 1 (7d This week): active crisis, two-tier stock, busy-work, and sellCart expansion', () => {
  const { state } = buildScenario1();
  const snapshotBefore = JSON.stringify(state);

  const m = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assert.equal(JSON.stringify(state), snapshotBefore, 'computeResumenModel must never mutate state');
  assertNoInvalidNumbers(m);

  // Card 1
  assert.equal(m.card1.code, 'P1_BUY_FIRST_TO_MAKE');
  assert.equal(m.card1.tone, 'red');
  assert.equal(m.card1.product, NAMES.pGra);
  assert.equal(m.card1.material, NAMES.mFrasco);
  assert.equal(m.card1.batchQty, 4);

  // Card 4
  assert.equal(m.card4.empty, false);
  assert.equal(m.card4.allClear, false);
  assert.equal(m.card4.makeNext.length, 2);
  assert.equal(m.card4.makeNext[0].name, NAMES.pGra);
  assert.equal(m.card4.makeNext[0].tone, 'red');
  assert.equal(m.card4.makeNext[0].stock, 0);
  assert.equal(m.card4.makeNext[0].batchQty, 4);
  assert.equal(m.card4.makeNext[0].materialStatus, 'missing');
  assert.equal(m.card4.makeNext[0].missingMaterials[0].name, NAMES.mFrasco);

  assert.equal(m.card4.makeNext[1].name, NAMES.pPeq);
  assert.equal(m.card4.makeNext[1].tone, 'amber');
  assert.equal(m.card4.makeNext[1].stock, 2);
  assert.equal(Resumen.formatDays(m.card4.makeNext[1].daysLeft), '3.5');
  assert.equal(m.card4.makeNext[1].batchQty, 2);
  assert.equal(m.card4.makeNext[1].materialStatus, 'ready');

  assert.equal(m.card4.buyNext.length, 2);
  assert.equal(m.card4.buyNext[0].name, NAMES.mFrasco);
  assert.equal(m.card4.buyNext[0].tone, 'red');
  assert.equal(m.card4.buyNext[0].qty, 3);
  assert.equal(Resumen.formatDays(m.card4.buyNext[0].daysLeft), '2.5');
  assert.equal(m.card4.buyNext[0].buyQty, 6);
  assert.equal(m.card4.buyNext[0].estCostCents, 2700);

  assert.equal(m.card4.buyNext[1].name, NAMES.mEsen);
  assert.equal(m.card4.buyNext[1].tone, 'amber');
  assert.equal(m.card4.buyNext[1].qty, 430);
  assert.equal(Resumen.formatDays(m.card4.buyNext[1].daysLeft), '5.1');
  assert.equal(m.card4.buyNext[1].buyQty, 200);
  assert.equal(m.card4.buyNext[1].estCostCents, 1080);

  assert.equal(m.card4.totalEstBuyCents, 3780);
  assert.equal(m.card4.cashCents, 54854);
  assert.equal(m.card4.cashShortfall, false);
  assert.equal(m.card4.showCashFooter, true);
  assert.equal(m.card4.showPartialReassurance, true);

  // Card 2
  assert.equal(m.card2.empty, false);
  assert.equal(m.card2.status, 'green');
  assert.equal(m.card2.netCents, 18391);
  assert.equal(m.card2.deltaPct, -13);
  assert.equal(m.card2.attributedSeconds, 50400);
  assert.equal(Resumen.formatHours(m.card2.attributedSeconds), '14');
  assert.equal(m.card2.avgHourlyCents, 1314);
  assert.equal(m.card2.salesInCents, 27646);
  assert.equal(m.card2.purchaseOutCents, 4590);
  assert.equal(m.card2.readyUnitsTotal, 10);
  assert.equal(m.card2.timeState, 'complete');

  // Card 3 (hourly)
  assert.equal(m.card3.empty, false);
  assert.equal(m.card3.showHairline, true);
  assert.equal(m.card3.hairlinePct, 59);
  assert.deepEqual(m.card3.top3.map(r => r.name), [NAMES.pGra, NAMES.pPeq, NAMES.pMini]);
  assert.deepEqual(m.card3.top3.map(r => r.hourlyCents), [2234, 1270, 790]);
  assert.deepEqual(m.card3.top3.map(r => r.barPct), [100, 57, 35]);
  assert.deepEqual(m.card3.top3.map(r => r.payBarTone), ['green', 'avg', 'red']);
  assert.deepEqual(m.card3.top3.map(r => r.stockTone), ['red', 'amber', 'green']);
  assert.deepEqual(m.card3.top3.map(r => r.finishedStock), [0, 2, 8]);
  assert.deepEqual(m.card3.top3.map(r => r.busyWork), [false, false, true]);

  // Card 3 (margin & revenue metrics)
  const mMargin = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'margin', nowMs: REF_NOW_MS });
  assert.equal(mMargin.card3.showHairline, true);
  assert.equal(mMargin.card3.personalAvgMarginPct, 67);
  assert.equal(mMargin.card3.hairlinePct, 67);
  assert.deepEqual(mMargin.card3.top3.map(r => [r.name, r.marginPct, r.netCents, r.costCents]), [
    [NAMES.pGra, 73, 8376, 3024], [NAMES.pPeq, 64, 5080, 2916], [NAMES.pMini, 60, 4935, 3315]
  ]);
  assert.deepEqual(mMargin.card3.top3.map(r => r.barPct), [73, 64, 60]);

  const mRev = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'revenue', nowMs: REF_NOW_MS });
  assert.equal(mRev.card3.showHairline, false);
  assert.deepEqual(mRev.card3.top3.map(r => [r.name, r.revenueCents]), [
    [NAMES.pGra, 11400], [NAMES.pMini, 8250], [NAMES.pPeq, 7996]
  ]);
});

test('Scenario 1 (30d This month): Cards 1 & 4 remain period-independent while Cards 2 & 3 expand', () => {
  const { state } = buildScenario1();
  const m7 = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  const m30 = Resumen.computeResumenModel(state, Core, { periodDays: 30, metric: 'hourly', nowMs: REF_NOW_MS });

  assert.deepEqual(m30.card1, m7.card1);
  assert.deepEqual(m30.card4, m7.card4);

  assert.equal(m30.card2.status, 'green');
  assert.equal(m30.card2.netCents, 74213);
  assert.equal(m30.card2.deltaPct, null);
  assert.equal(m30.card2.attributedSeconds, 188100);
  assert.equal(Resumen.formatHours(m30.card2.attributedSeconds), '52.25');
  assert.equal(m30.card2.avgHourlyCents, 1420);
  assert.equal(m30.card2.salesInCents, 109934);
  assert.equal(m30.card2.purchaseOutCents, 55080);

  assert.equal(m30.card3.hairlinePct, 64);

  const m30Margin = Resumen.computeResumenModel(state, Core, { periodDays: 30, metric: 'margin', nowMs: REF_NOW_MS });
  assert.equal(m30Margin.card3.showHairline, true);
  assert.equal(m30Margin.card3.personalAvgMarginPct, 68);
  assert.deepEqual(m30Margin.card3.top3.map(r => [r.name, r.marginPct]), [
    [NAMES.pGra, 73], [NAMES.pPeq, 64], [NAMES.pMini, 60]
  ]);

  const m30Rev = Resumen.computeResumenModel(state, Core, { periodDays: 30, metric: 'revenue', nowMs: REF_NOW_MS });
  assert.deepEqual(m30Rev.card3.top3.map(r => [r.name, r.revenueCents]), [
    [NAMES.pGra, 53200], [NAMES.pPeq, 31984], [NAMES.pMini, 24750]
  ]);
});

test('Scenario 2 (Post-restock cost shift): Card 4 allClear and Card 1 cascades to P3_COST_SHIFT (+20%)', () => {
  const { state } = buildScenario2();
  const m = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assertNoInvalidNumbers(m);

  assert.equal(m.card4.allClear, true);
  assert.equal(m.card4.makeNext.length, 0);
  assert.equal(m.card4.buyNext.length, 0);
  assert.equal(m.card4.showCashFooter, false);
  assert.equal(m.card4.showPartialReassurance, false);

  assert.equal(m.card1.code, 'P3_COST_SHIFT');
  assert.equal(m.card1.tone, 'amber');
  assert.equal(m.card1.product, NAMES.pMini);
  assert.equal(m.card1.pct, 20);
  assert.equal(m.card1.oldUnitCents, 663);
  assert.equal(m.card1.newUnitCents, 798);

  assert.equal(m.card2.netCents, 18391);
  assert.equal(m.card2.purchaseOutCents, 21890);
  assert.equal(m.card2.readyUnitsTotal, 20);
});

test('Scenario 3 (Cold start): Core.empty() produces clean empty states with zero NaN or Infinity', () => {
  const m = Resumen.computeResumenModel(Core.empty(), Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assertNoInvalidNumbers(m);

  assert.equal(m.card1.code, 'EMPTY');
  assert.equal(m.card1.tone, 'info');
  assert.equal(m.card1.showHomeCta, true);
  assert.equal(m.card2.empty, true);
  assert.equal(m.card3.empty, true);
  assert.equal(m.card3.reason, 'none');
  assert.equal(m.card4.empty, true);
});

test('Scenario 4 (Day-3 sparse + timeKnown:false): <7d fallback and partial production average', () => {
  const { state } = buildScenario4();
  const m = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assertNoInvalidNumbers(m);

  assert.equal(m.card1.code, 'P4_TOP_PRODUCT');
  assert.equal(m.card1.tone, 'green');

  assert.equal(m.card4.showCashFooter, false);
  assert.equal(m.card4.makeNext.length, 1);
  assert.equal(m.card4.makeNext[0].name, NAMES.pPeq);
  assert.equal(m.card4.makeNext[0].tone, 'amber');
  assert.equal(m.card4.makeNext[0].stock, 2);
  assert.equal(m.card4.makeNext[0].daysLeft, null);

  assert.equal(m.card4.buyNext.length, 1);
  assert.equal(m.card4.buyNext[0].name, NAMES.mFrasco);
  assert.equal(m.card4.buyNext[0].tone, 'amber');
  assert.equal(m.card4.buyNext[0].qty, 2);
  assert.equal(m.card4.buyNext[0].daysLeft, null);

  assert.equal(m.card2.netCents, 3810);
  assert.equal(m.card2.salesInCents, 5997);
  assert.equal(m.card2.attributedSeconds,7200);assert.equal(m.card2.timeState,'partial');assert.equal(m.card2.incompleteCount,1);assert.equal(m.card2.avgHourlyCents,1270);

  assert.equal(m.card3.empty,true);assert.equal(m.card3.allRows[0].hourlyCents,1270);
});

test('Edge (a): all sales blank time (seconds===0, timeKnown===true) -> timeState zero_recorded', () => {
  const r = createRunner();
  const p = r.run('product', { name: 'Candle A' }, 2);
  r.run('produce', { productId: p.id, qty: 5, minutes: '', materials: [], noMaterials: true }, 1.5);
  r.run('sell', { productId: p.id, qty: 1, payment: 15, minutes: '' }, 0.5);

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  assert.equal(m.card2.timeState, 'zero_recorded');
  assert.equal(m.card2.incompleteCount, 0);
  assert.equal(m.card2.avgHourlyCents, null);
  assert.equal(m.card1.code, 'P4_ZERO_TIME_OK');
});

test('Edge (b): 1 of 3 products timeKnown:false -> time-weighted partial average and eligible comparison', () => {
  const r = createRunner();
  const p1 = r.run('product', { name: 'Alpha' }, 3);
  const p2 = r.run('product', { name: 'Beta' }, 3);
  const p3 = r.run('product', { name: 'Gamma' }, 3);
  r.run('produce', { productId: p1.id, qty: 5, minutes: 60, timeKnown: true, materials: [], noMaterials: true }, 2);
  r.run('produce', { productId: p2.id, qty: 5, minutes: 300, timeKnown: true, materials: [], noMaterials: true }, 2);
  r.run('produce', { productId: p3.id, qty: 5, minutes: 0, timeKnown: false, materials: [], noMaterials: true }, 2);
  r.run('sell', { productId: p1.id, qty: 1, payment: 30, minutes: 0, timeKnown: true }, 1);
  r.run('sell', { productId: p2.id, qty: 3, payment: 12, minutes: 0, timeKnown: true }, 1);
  r.run('sell', { productId: p3.id, qty: 1, payment: 20, minutes: 0, timeKnown: true }, 1);

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assert.equal(m.card2.timeState, 'partial');
  assert.equal(m.card2.avgHourlyCents,1313);assert.equal(m.card3.showHairline,true);assert.equal(m.card3.hairlinePct,9);

  const alpha = m.card3.top3.find(x => x.name === 'Alpha');
  const beta = m.card3.top3.find(x => x.name === 'Beta');
  const gamma = m.card3.top3.find(x => x.name === 'Gamma');
  assert.equal(alpha.payBarTone,'green');
  assert.equal(beta.payBarTone,'red');
  assert.equal(gamma.hourlyCents, null);
  assert.equal(gamma.barPct, 0);
  assert.equal(gamma.payBarTone, 'neutral');
  assert.equal(beta.busyWork,true);
});

test('Edge (c): loss sale (netCents < 0) triggers P1_LOSS_SALE and clamps Card 3 barPct to 0%', () => {
  const r = createRunner();
  const pLoss = r.run('product', { name: 'Underpriced' }, 3);
  const pOk = r.run('product', { name: 'Profitable' }, 3);
  const mat = r.run('purchase', { name: 'Wax', qty: 10, unit: 'kg', payment: 100 }, 2.9);
  r.run('produce', {
    productId: pLoss.id, qty: 5, minutes: 60, timeKnown: true,
    materials: [{ materialId: mat.materialId, qty: 5 }] // $10/unit cost
  }, 2);
  r.run('produce', {
    productId: pOk.id, qty: 5, minutes: 60, timeKnown: true,
    materials: [{ materialId: mat.materialId, qty: 1 }] // $2/unit cost
  }, 2);
  r.run('sell', { productId: pLoss.id, qty: 1, payment: 6, minutes: 0, timeKnown: true }, 1); // -$4 net
  r.run('sell', { productId: pOk.id, qty: 1, payment: 20, minutes: 0, timeKnown: true }, 1); // +$18 net

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assert.equal(m.card1.code, 'P1_LOSS_SALE');
  assert.equal(m.card1.tone, 'red');
  assert.equal(m.card1.product, 'Underpriced');

  const lossRow = m.card3.top3.find(x => x.name === 'Underpriced');
  assert.equal(lossRow.barPct, 0);
  assert.equal(lossRow.isNegative, true);
  assert.equal(lossRow.payBarTone, 'red');
});

test('Edge (d): older sales exist but 0 sales in last 7 days with healthy stock -> P4_NO_SALES_7D (not EMPTY)', () => {
  const r = createRunner();
  const p = r.run('product', { name: 'Seasonal Candle' }, 25);
  r.run('produce', { productId: p.id, qty: 10, minutes: 120, timeKnown: true, materials: [], noMaterials: true }, 24);
  r.run('sell', { productId: p.id, qty: 2, payment: 40, minutes: 0, timeKnown: true }, 18);

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  assert.equal(m.card2.empty, true);
  assert.equal(m.card4.allClear, true);
  assert.equal(m.card1.code, 'P4_NO_SALES_7D');
  assert.equal(m.card1.tone, 'info');
});

test('Edge (e): brand-new never-produced and never-sold product excluded from <7d Make Next alerts', () => {
  const r = createRunner();
  r.run('product', { name: 'Draft Idea Candle' }, 1);
  const pActive = r.run('product', { name: 'Real Candle' }, 2);
  r.run('produce', { productId: pActive.id, qty: 5, minutes: 60, timeKnown: true, materials: [], noMaterials: true }, 1.5);
  r.run('sell', { productId: pActive.id, qty: 1, payment: 20, minutes: 0, timeKnown: true }, 0.5);

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  assert.equal(m.card4.makeNext.length, 0);
  assert.equal(m.card4.allClear, true);
  assert.equal(m.card1.code, 'P4_TOP_PRODUCT');
  assert.equal(m.card1.product, 'Real Candle');
});

test('Edge (f): cancelled sales and cancelled batches are ignored completely', () => {
  const r = createRunner();
  const p = r.run('product', { name: 'Soy Candle' }, 3);
  const b1 = r.run('produce', { productId: p.id, qty: 5, minutes: 120, timeKnown: true, materials: [], noMaterials: true }, 2);
  const b2 = r.run('produce', { productId: p.id, qty: 3, minutes: 60, timeKnown: true, materials: [], noMaterials: true }, 1.5);
  r.run('cancelProduction', { id: b2.id });
  const s1 = r.run('sell', { productId: p.id, qty: 1, payment: 25, minutes: 0, timeKnown: true }, 1);
  const s2 = r.run('sell', { productId: p.id, qty: 1, payment: 1, minutes: 0, timeKnown: true }, 0.5);
  r.run('cancelSale', { id: s2.id });
  assert.ok(b1.id && s1.id);

  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  assert.equal(m.card2.salesCount, 1);
  assert.equal(m.card2.salesInCents, 2500);
  assert.equal(m.card2.readyUnitsTotal, 4);
  assert.equal(m.card1.code, 'P4_TOP_PRODUCT');
});

test('Formatting & safety helpers: minus sign before $, thousands separator, HTML escaping', () => {
  assert.equal(Resumen.formatMoney(-4500), '-$45.00');
  assert.equal(Resumen.formatMoney(0), '$0.00');
  assert.equal(Resumen.formatMoney(18391), '$183.91');
  assert.equal(Resumen.formatMoney(109934), '$1,099.34');
  assert.equal(Resumen.formatMoney(NaN), '$0.00');
  assert.equal(Resumen.escapeHtml('<img src="x" onerror=\'y\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;');
});

const I18n = require('../task-based/i18n.js');
const memStore = { setItem() {}, getItem() { return null; } };

test('HTML smoke (Scenario 1, EN & ES): 1->4->toggle->2->3 order, Phase 4B rules, zero leaked raw Spanish units', () => {
  const { state } = buildScenario1();
  const model = Resumen.computeResumenModel(state, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });

  // English mode
  I18n.setLanguage('en', memStore);
  const en = Resumen.renderResumenHTML(model, I18n, { periodDays: 7, metric: 'hourly' });
  assert.ok(!/\{\w+\}/.test(en), 'No unresolved {placeholder} in EN HTML');
  assert.ok(!/\b(unidades|gramos|litros|metros)\b/.test(en), 'No raw Spanish unit codes in EN output');
  assert.ok(!en.includes('$-'), 'No $- negative formatting');

  // Exact DOM order: Card 1 -> Card 4 -> Recorded cash balance -> Sticky Period Toggle -> Card 2 -> Card 3
  const i1 = en.indexOf('resumen-c1');
  const i4 = en.indexOf('resumen-c4');
  const iBal = en.indexOf('resumen-balance');
  const iBar = en.indexOf('resumen-period-bar');
  const i2 = en.indexOf('resumen-c2');
  const i3 = en.indexOf('resumen-c3');
  assert.ok(iBal === -1 && i1 > -1 && i1 < i4 && i4 < iBar && iBar < i2 && i2 < i3, 'Cards must render in 1->4->toggle->2->3 order without duplicate balance');

  // Card 4 partial reassurance & localized units
  assert.ok(en.includes('All other products and materials have sufficient stock.'));
  assert.ok(en.includes('3 units left · ~2.5 days'));
  assert.ok(en.includes('430 grams left · ~5.1 days'));

  // Card 3 Phase 4B checks: no High/Normal/Low pills, explicit h total, Avg pill + hairline, Many hours + stock chips
  const card3Html = en.slice(i3);
  assert.ok(!/>(High|Normal|Low|Alto|Bajo)</.test(card3Html), 'Card 3 must omit High/Normal/Low pay-tier pills');
  assert.ok(card3Html.includes('3 units · 3.75 h total'));
  assert.ok(card3Html.includes('Avg: $13.14/h'));
  assert.ok(card3Html.includes('resumen-avg-tick') && card3Html.includes('resumen-hairline'));
  assert.ok(card3Html.includes('Many hours'));
  assert.ok(card3Html.includes('Out of stock') && card3Html.includes('2 ready') && card3Html.includes('8 ready'));
  assert.ok(card3Html.includes('Return/h') && card3Html.includes('Margin') && card3Html.includes('Revenue'));
  assert.ok(!card3Html.includes('data-resumen-metric="units"'), 'Removed Sales/units tab must not render');

  // Spanish mode
  I18n.setLanguage('es', memStore);
  const es = Resumen.renderResumenHTML(model, I18n, { periodDays: 7, metric: 'hourly' });
  assert.ok(!/\{\w+\}/.test(es), 'No unresolved {placeholder} in ES HTML');
  assert.ok(es.includes('El resto de productos y materiales tienen stock suficiente.'));
  assert.ok(es.includes('Media: $13.14/h'));
  assert.ok(es.includes('3 uds. · 3.75 h total'));
  assert.ok(es.includes('Muchas horas'));
});

test('HTML smoke (Scenarios 2, 3, 4 & blank zero time): P3_COST_SHIFT, cold start, calm blue CTA, zero_recorded', () => {
  // Scenario 2: P3_COST_SHIFT unit-cost impact copy
  const m2 = Resumen.computeResumenModel(buildScenario2().state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  I18n.setLanguage('en', memStore);
  const h2En = Resumen.renderResumenHTML(m2, I18n);
  assert.ok(h2En.includes('now $7.98/unit vs. $6.63'));
  assert.ok(h2En.includes('All set. Your products and materials have sufficient stock.'));
  I18n.setLanguage('es', memStore);
  const h2Es = Resumen.renderResumenHTML(m2, I18n);
  assert.ok(h2Es.includes('ahora $7.98/ud. frente a $6.63'));

  // Scenario 3: Cold start home CTA
  const m3 = Resumen.computeResumenModel(Core.empty(), Core, { periodDays: 7, nowMs: REF_NOW_MS });
  I18n.setLanguage('en', memStore);
  const h3En = Resumen.renderResumenHTML(m3, I18n);
  assert.ok(h3En.includes('data-resumen-nav="home"') && h3En.includes('Go to Home'));
  assert.ok(h3En.includes('Get started'));

  // Scenario 4: Calm blue .alerta-info + Go to History button
  const m4 = Resumen.computeResumenModel(buildScenario4().state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  const h4En = Resumen.renderResumenHTML(m4, I18n);
  assert.ok(h4En.includes('Only production with recorded time above zero is included.'));assert.ok(!h4En.includes('is hidden until'));assert.equal(m4.card2.avgHourlyCents,1270);
  assert.ok(!/\{\w+\}/.test(h4En));

  // Blank zero time (zero_recorded) shows No recorded duration (not Incomplete time)
  const r = createRunner();
  const p = r.run('product', { name: 'Plain Wax' }, 2);
  r.run('produce', { productId: p.id, qty: 4, minutes: '', materials: [], noMaterials: true }, 1.5);
  r.run('sell', { productId: p.id, qty: 1, payment: 15, minutes: '' }, 0.5);
  const mZero = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  const hZeroEn = Resumen.renderResumenHTML(mZero, I18n);
  assert.ok(hZeroEn.includes('No recorded duration'));
  assert.ok(!hZeroEn.includes('data-resumen-nav="cash"'));
});

test('HTML smoke (XSS & untranslated user names + negative money): escapes HTML and preserves user names verbatim', () => {
  const r = createRunner();
  const xssName = 'Ventas <script>alert("x")</script>';
  const matName = 'Resumen & <b>Wax</b>';
  const p = r.run('product', { name: xssName }, 2);
  const m = r.run('purchase', { name: matName, qty: 10, unit: 'kg', payment: 100 }, 1.9);
  r.run('produce', { productId: p.id, qty: 5, minutes: 60, timeKnown: true, materials: [{ materialId: m.materialId, qty: 5 }] }, 1.5);
  r.run('sell', { productId: p.id, qty: 1, payment: 6, minutes: 0, timeKnown: true }, 0.5); // -$4.00 net

  I18n.setLanguage('en', memStore);
  const model = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, nowMs: REF_NOW_MS });
  const html = Resumen.renderResumenHTML(model, I18n);
  assert.ok(!html.includes('<script>'), 'Raw <script> tag must be escaped');
  assert.ok(html.includes('Ventas &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'), 'User product name must stay untranslated and escaped');
  assert.ok(html.includes('-$94.00') && !html.includes('$-'), 'Negative money must render minus before $');
});

test('Card 3 Top 2 + Bottom 2 expandable gap: 2/3/4 products show all with no divider; 5 shows singular; 7 shows plural + bottom busyWork + identical hairline collapsed vs expanded', () => {
  function buildNProducts(n) {
    const r = createRunner();
    for (let i = 0; i < n; i++) {
      const p = r.run('product', { name: `Product ${i + 1}` }, 5);
      // Higher index = lower hourly pay and more units/hours so bottom rows get busyWork
      const prodMin = 60 + i * 30;
      const qtySold = i >= n - 2 ? 4 : 2;
      const payment = Math.max(12, 120 - i * 16);
      r.run('produce', { productId: p.id, qty: 10, minutes: prodMin * 5, timeKnown: true, materials: [], noMaterials: true }, 4);
      r.run('sell', { productId: p.id, qty: qtySold, payment, minutes: 0, timeKnown: true }, 1);
    }
    return r.state;
  }

  // 2, 3, and 4 products: all shown directly, no gap divider, subtitle = All products
  for (const n of [2, 3, 4]) {
    const st = buildNProducts(n);
    const m = Resumen.computeResumenModel(st, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
    assert.equal(m.card3.allRows.length, n);
    assert.equal(m.card3.visibleRows.length, n);
    assert.equal(m.card3.hiddenCount, 0);
    assert.equal(m.card3.expanded, false);
    assert.deepEqual(m.card3.allRows.map(x => x.rank), Array.from({ length: n }, (_, k) => k + 1));
    assert.ok(m.card3.allRows.every(x => x.barPct > 0), `All ${n} rows must have computed barPct`);
    I18n.setLanguage('en', memStore);
    const en = Resumen.renderResumenHTML(m, I18n);
    assert.ok(!en.includes('data-resumen-expand'), `${n} products must not render expand divider`);
    assert.ok(en.includes('All products by return per production hour'));
    for (let k = 1; k <= n; k++) assert.ok(en.includes(`#${k} `), `${n} products must render #${k}`);
  }

  // 5 products: singular "Show 1 more product" / "Ver 1 producto más", ranks #1,#2,#4,#5
  const st5 = buildNProducts(5);
  const m5 = Resumen.computeResumenModel(st5, Core, { periodDays: 7, metric: 'hourly', nowMs: REF_NOW_MS });
  assert.equal(m5.card3.hiddenCount, 1);
  assert.deepEqual(m5.card3.visibleRows.map(x => x.rank), [1, 2, 4, 5]);
  assert.equal(m5.card3.top3.length, 3, 'top3 preserved for backwards compatibility');
  I18n.setLanguage('en', memStore);
  const en5 = Resumen.renderResumenHTML(m5, I18n);
  assert.ok(en5.includes('View all 5 products') && en5.includes('aria-expanded="false"') && en5.includes('aria-controls="resumen-p-list"'));
  assert.ok(en5.includes('Top 2 and bottom 2 by return per production hour'));
  assert.ok(en5.includes('#1 ') && en5.includes('#2 ') && !en5.includes('#3 ') && en5.includes('#4 ') && en5.includes('#5 '));
  I18n.setLanguage('es', memStore);
  const es5 = Resumen.renderResumenHTML(m5, I18n);
  assert.ok(es5.includes('Ver los 5 productos'));
  assert.ok(es5.includes('2 mejores y 2 menores según rendimiento por hora de fabricación'));

  // 7 products: collapsed (#1,#2 -> Show 3 more products -> #6,#7) vs expanded (#1..#7 + Show less)
  const st7 = buildNProducts(7);
  const m7Col = Resumen.computeResumenModel(st7, Core, { periodDays: 7, metric: 'hourly', expanded: false, nowMs: REF_NOW_MS });
  const m7Exp = Resumen.computeResumenModel(st7, Core, { periodDays: 7, metric: 'hourly', expanded: true, nowMs: REF_NOW_MS });
  assert.equal(m7Col.card3.allRows.length, 7);
  assert.equal(m7Col.card3.hiddenCount, 3);
  assert.equal(m7Col.card3.expanded, false);
  assert.deepEqual(m7Col.card3.topRows.map(x => x.rank), [1, 2]);
  assert.deepEqual(m7Col.card3.bottomRows.map(x => x.rank), [6, 7]);
  assert.deepEqual(m7Col.card3.visibleRows.map(x => x.rank), [1, 2, 6, 7]);
  assert.equal(m7Exp.card3.expanded, true);
  assert.equal(m7Exp.card3.hiddenCount, 0);
  assert.deepEqual(m7Exp.card3.visibleRows.map(x => x.rank), [1, 2, 3, 4, 5, 6, 7]);
  // Bar scale & Avg hairline must be 100% identical collapsed vs expanded
  assert.equal(m7Col.card3.hairlinePct, m7Exp.card3.hairlinePct);
  assert.deepEqual(m7Col.card3.allRows.map(x => x.barPct), m7Exp.card3.allRows.map(x => x.barPct));
  // Bottom rows (#6, #7) have real barPct, hourlyBarColor, and busyWork surfaced while collapsed
  const row7 = m7Col.card3.allRows[6];
  assert.ok(row7.barPct > 0 && row7.payBarColor && row7.payBarColor.startsWith('hsl('));
  assert.equal(row7.busyWork, true);

  I18n.setLanguage('en', memStore);
  const en7Col = Resumen.renderResumenHTML(m7Col, I18n);
  const en7Exp = Resumen.renderResumenHTML(m7Exp, I18n);
  assert.ok(en7Col.includes('View all 7 products') && en7Col.includes('aria-expanded="false"'));
  assert.ok(en7Col.includes('#1 ') && en7Col.includes('#2 ') && en7Col.includes('#6 ') && en7Col.includes('#7 '));
  assert.ok(!en7Col.includes('#3 ') && !en7Col.includes('#4 ') && !en7Col.includes('#5 '));
  assert.ok(en7Col.includes('Many hours'), 'Bottom busy-work badge must be visible while collapsed');
  assert.ok(en7Exp.includes('Show less') && en7Exp.includes('aria-expanded="true"'));
  assert.ok(en7Exp.includes('All products by return per production hour'));
  for (let k = 1; k <= 7; k++) assert.ok(en7Exp.includes(`#${k} `), `Expanded 7-product list must render #${k}`);

  I18n.setLanguage('es', memStore);
  const es7Col = Resumen.renderResumenHTML(m7Col, I18n);
  const es7Exp = Resumen.renderResumenHTML(m7Exp, I18n);
  assert.ok(es7Col.includes('Ver los 7 productos') && es7Col.includes('Muchas horas'));
  assert.ok(es7Exp.includes('Ver menos') && es7Exp.includes('Todos los productos según rendimiento por hora de fabricación'));

  // Also verify margin & revenue subtitles and identical collapsed/expanded hairline in EN & ES
  for (const [metric, colEn, allEn] of [
    ['margin', 'Top 2 and bottom 2 by margin after product costs', 'All products by margin after product costs'],
    ['revenue', 'Top 2 and bottom 2 by total revenue', 'All products by total revenue']
  ]) {
    I18n.setLanguage('en', memStore);
    const mc = Resumen.computeResumenModel(st7, Core, { periodDays: 7, metric, expanded: false, nowMs: REF_NOW_MS });
    const me = Resumen.computeResumenModel(st7, Core, { periodDays: 7, metric, expanded: true, nowMs: REF_NOW_MS });
    assert.ok(Resumen.renderResumenHTML(mc, I18n).includes(colEn));
    assert.ok(Resumen.renderResumenHTML(me, I18n).includes(allEn));
    assert.equal(mc.card3.hairlinePct, me.card3.hairlinePct, `Hairline identical collapsed vs expanded under metric=${metric}`);
    assert.ok(mc.card3.allRows.every(x => x.barPct > 0), `All 7 rows have barPct under metric=${metric}`);
  }
});

test('Card 3 Margin tab: includes both manufactured and resale products, handles incomplete time, discounted baskets, and negative margins', () => {
  const r = createRunner();
  const mat = r.run('purchase', { name: 'Wax', qty: 10, unit: 'kg', payment: 100 }, 5); // $10/kg
  const pMade = r.run('product', { name: 'Handmade Candle' }, 5);
  const pNoMat = r.run('product', { name: 'Custom Engraving' }, 5);
  const pResaleHigh = r.run('product', { name: 'Resale Lighter' }, 5);
  const pResaleLoss = r.run('product', { name: 'Resale Tray' }, 5);

  // Manufactured with materials + unknown time (timeKnown: false) -> Margin must STILL rank it!
  r.run('produce', { productId: pMade.id, qty: 5, minutes: 0, timeKnown: false, materials: [{ materialId: mat.materialId, qty: 2 }] }, 4);
  // Manufactured with zero materials + known time -> 100% margin
  r.run('produce', { productId: pNoMat.id, qty: 5, minutes: 30, timeKnown: true, materials: [], noMaterials: true }, 4);
  // Resale products (source === 'resale', excluded from Return/h but included in Margin)
  r.run('resale', { productId: pResaleHigh.id, qty: 10, payment: 40 }, 4); // $4/unit cost
  r.run('resale', { productId: pResaleLoss.id, qty: 5, payment: 100 }, 4); // $20/unit cost

  // Mixed cart sale with a $10 discount: Handmade Candle (2 @ $15 = $30) + Resale Lighter (2 @ $10 = $20) -> list $50, paid $40
  // Proportional allocation: Candle gets $24 (cost $8 -> net $16, 67%), Lighter gets $16 (cost $8 -> net $8, 50%)
  r.run('sellCart', {
    items: [
      { productId: pMade.id, qty: 2, unitPrice: 15 },
      { productId: pResaleHigh.id, qty: 2, unitPrice: 10 }
    ],
    payment: 40,
    minutes: 0,
    timeKnown: true
  }, 2);
  // Zero-material product sale: 1 @ $20 -> cost $0, net $20, 100% margin
  r.run('sell', { productId: pNoMat.id, qty: 1, payment: 20, minutes: 0, timeKnown: true }, 1.5);
  // Loss-making resale sale: 1 @ $16 -> cost $20, net -$4, -25% margin
  r.run('sell', { productId: pResaleLoss.id, qty: 1, payment: 16, minutes: 0, timeKnown: true }, 1);

  // Verify Return/h remains production-only (excludes both resale items; pMade unranked)
  const mHourly = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, metric: 'hourly', expanded: true, nowMs: REF_NOW_MS });
  assert.deepEqual(mHourly.card3.allRows.map(x => [x.name, x.rank]), [
    ['Custom Engraving', 1],
    ['Handmade Candle', null]
  ]);

  // Verify Margin includes ALL 4 products (manufactured + resale + unknown time)
  const m = Resumen.computeResumenModel(r.state, Core, { periodDays: 7, metric: 'margin', nowMs: REF_NOW_MS });
  assertNoInvalidNumbers(m);

  // Total rev = 2400 + 1600 + 2000 + 1600 = 7600; Total cost = 800 + 800 + 0 + 2000 = 3600; Total net = 4000 -> 4000/7600 = 52.63% -> 53%
  assert.equal(m.card3.showHairline, true);
  assert.equal(m.card3.personalAvgMarginPct, 53);
  assert.equal(m.card3.hairlinePct, 53);

  assert.deepEqual(m.card3.allRows.map(x => [x.rank, x.name, x.marginPct, x.netCents, x.barPct, x.isNegative]), [
    [1, 'Custom Engraving', 100, 2000, 100, false],
    [2, 'Handmade Candle', 67, 1600, 67, false],
    [3, 'Resale Lighter', 50, 800, 50, false],
    [4, 'Resale Tray', -25, -400, 0, true]
  ]);
  assert.equal(m.card3.allRows[0].marginBarTone, 'green');
  assert.equal(m.card3.allRows[3].marginBarTone, 'red');
  assert.equal(m.card3.allRows[3].marginBarColor, 'hsl(0,68%,50%)');

  // Verify EN & ES HTML rendering for Margin tab
  I18n.setLanguage('en', memStore);
  const en = Resumen.renderResumenHTML(m, I18n, { periodDays: 7, metric: 'margin' });
  const c3En = en.slice(en.indexOf('resumen-c3'));
  assert.ok(!/\{\w+\}/.test(en), 'No unresolved placeholders in EN Margin HTML');
  assert.ok(!en.includes('$-'), 'No $- negative formatting');
  assert.ok(c3En.includes('Avg: 53%') && c3En.includes('resumen-hairline'));
  assert.ok(c3En.includes('100%') && c3En.includes('67%') && c3En.includes('50%') && c3En.includes('-25%'));
  assert.ok(c3En.includes('2 units · $16.00 margin') && c3En.includes('2 units · $8.00 margin') && c3En.includes('1 units · -$4.00 margin'));
  assert.ok(c3En.includes('resumen-bar-neg'), 'Loss-making product renders red negative bar marker');
  assert.ok(!c3En.includes('Many hours'), 'Margin tab omits hourly busy-work badge');

  I18n.setLanguage('es', memStore);
  const es = Resumen.renderResumenHTML(m, I18n, { periodDays: 7, metric: 'margin' });
  const c3Es = es.slice(es.indexOf('resumen-c3'));
  assert.ok(!/\{\w+\}/.test(es), 'No unresolved placeholders in ES Margin HTML');
  assert.ok(c3Es.includes('Media: 53%'));
  assert.ok(c3Es.includes('2 uds. · $16.00 margen') && c3Es.includes('1 uds. · -$4.00 margen'));
  assert.ok(c3Es.includes('Todos los productos según margen tras coste de productos'));

  // Edge: when overall business net <= 0, Margin suppresses hairline cleanly without NaN
  const rLoss = createRunner();
  const pa = rLoss.run('product', { name: 'Resale A' }, 4);
  const pb = rLoss.run('product', { name: 'Resale B' }, 4);
  rLoss.run('resale', { productId: pa.id, qty: 2, payment: 40 }, 3); // $20/u
  rLoss.run('resale', { productId: pb.id, qty: 2, payment: 40 }, 3); // $20/u
  rLoss.run('sell', { productId: pa.id, qty: 1, payment: 10, minutes: 0 }, 1); // -100%
  rLoss.run('sell', { productId: pb.id, qty: 1, payment: 25, minutes: 0 }, 1); // +20% (total net -$5)
  const mLoss = Resumen.computeResumenModel(rLoss.state, Core, { periodDays: 7, metric: 'margin', nowMs: REF_NOW_MS });
  assertNoInvalidNumbers(mLoss);
  assert.equal(mLoss.card3.showHairline, false);
  assert.equal(mLoss.card3.hairlinePct, null);
  assert.equal(mLoss.card3.personalAvgMarginPct, -14);
  assert.deepEqual(mLoss.card3.allRows.map(x => [x.name, x.marginPct, x.isNegative]), [
    ['Resale B', 20, false],
    ['Resale A', -100, true]
  ]);
});
