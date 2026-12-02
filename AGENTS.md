# AGENTS.md — Shared Engineering Guardrails (`PWA_TFG`)

This repository is the shared codebase for the ETSEIB-UPC Bachelor's Thesis (TFG) Progressive Web Application (`task-based/`). It combines Alexander Johansson's operational capture/accounting core with Sigvard Lindell's read-only Summary (`Resumen`) decision-support module.

Both collaborators and AI assistants MUST preserve every invariant below.

---

## 1. Architecture & Module Boundaries

- **Zero runtime dependencies & offline-first:** Plain ES/HTML/CSS only (no bundler, no framework, no CDN fonts or external network calls). Local font: `task-based/fonts/nunito-latin.woff2`.
- **Single source of truth for business state:** `localStorage` key `pwa_tfg_tasks_v1` (`schemaVersion: 1`), mutated exclusively through `BatchCore.apply()` in `task-based/core.js` and validated by `BatchCore.validate()`.
  - Browser safety backups (`pwa_tfg_tasks_v1_before_v221`, `pwa_tfg_tasks_v1_before_restore`) are written only by `task-based/app.js` during `transact()` / `restoreBackup()`.
- **File ownership & separation:**
  - `task-based/core.js` — pure domain model & accounting engine (zero DOM, storage, or network access).
  - `task-based/resumen.js` — strictly **read-only** analytics & rendering (`computeResumenModel`, `renderResumenHTML`). **0-byte `localStorage` footprint**: MUST NEVER read/write `localStorage`, mutate `state`, or invent parallel accounting formulas outside `BatchCore` helpers.
  - `task-based/summary.css` — dedicated stylesheet for `#view-summary` and 4-tab `.navigation` fit. Do not leak Summary-only styles into `styles.css`.
  - `task-based/styles.css` — core operational UI and unified spacing scale (`--space-field: 8px`, `--space-related: 12px`, `--space-module: 20px`, `.form-flow`).
  - `task-based/select-controls.js` — accessible combobox enhancement over native `<select>` elements (native `<select>` stays the form source of truth).
  - `task-based/i18n.js` — ES→EN bilingual dictionary (`EN`), additive updates only; never overwrite or delete existing keys without verifying all callers and tests. User-entered names must never be translated and must always be HTML-escaped.
  - `task-based/sw.js` — scoped offline precache (`RELEASE`, `APP`).

---

## 2. Operational & Accounting Invariants (`core.js` / v2.27+)

1. **Integer cents & conservation:** All monetary values are stored in integer cents (`paymentCents`, `costCents`, `purchaseCents`, `valueCents`). Largest-remainder allocation (`splitAmount`, FIFO sale/edit rounding) must conserve every cent and second across full consumption/sales.
2. **Paid vs. unpaid cash (`totals(state)`):**
   - `incomingCents` = active non-cancelled sales (`s.paymentCents`).
   - `outgoingCents` = active material purchases (`p.paymentCents`, which is `0` when unpaid) + active resale batches (`b.source === 'resale'`, `b.purchaseCents`) + active confirmed ordinary expenses (`e.paymentCents`).
   - Unconfirmed recurring monthly reminders (`state.recurring` / `dueExpenses()`) NEVER auto-deduct cash.
3. **Pending vs. received material inventory:**
   - Material purchases with `status === 'pending'` (`received: false`) do NOT increase `material.qty` or `material.valueCents` until explicitly confirmed via `receivePurchase`.
   - Pending materials are strictly unavailable for production (`produce` / `editProduction` and Summary `makeNext` readiness check received `material.qty` only).
   - Fallback unit-cost estimation for zero-stock materials uses agreed `costCents ?? paymentCents` (so unpaid orders are never valued at `$0`).
4. **Finished-goods FIFO vs. material valuation:**
   - Finished product sales allocate from the oldest active batches (`state.batches`) with `remainingQty > 0` (FIFO).
   - Raw material inventory uses moving weighted average (`valueCents / qty`) at production time; later purchases never rewrite past production or sale costs.
5. **Resale batches (`source: 'resale'`):**
   - Stored in `state.batches` with `consumptions: []`, `timeSeconds: 0`, `timeKnown: true`, `purchaseCents === costCents`.
   - Excluded from `productionDraft()`, rejected by `editProduction()` (edited via `editResale`), and excluded from the material-consumption observation span (`minBatch`).
6. **Known-zero vs. unrecorded time (`timeKnown`):**
   - Blank time defaults to `0` minutes with `timeKnown: true` (known zero).
   - Explicit `"No tengo registrado este tiempo"` stores `timeKnown: false` with `0` seconds.
   - Any sale (or linked FIFO batch) with unknown time marks `timeComplete: false` and suppresses aggregate hourly return (`hourlyCents: null`) rather than inflating it. Do not change `productionSeconds + sellingSeconds` hourly math.
7. **Ordinary expenses vs. product-cost earnings:**
   - Rent, transport, and other `state.expenses` reduce recorded cash (`totals(state)`) and join period `Expenses` cash-flow bars, but NEVER enter `saleTotals` / `Earnings after product costs` / `Sales return per hour`. Summary earnings are **not** operating profit.
8. **Backward compatibility:** Legacy `schemaVersion: 1` snapshots without `expenses`, `recurring`, `reference`, `status`, `costCents`, or `timeKnown` must validate cleanly and remain unmutated on read.

---

## 3. Locked Summary (`Resumen`) & Phase 4B Guardrails

1. **Two-zone DOM structure (exact order):**
   - **Zone 1 (Live / All-time, period-independent):**
     1. Card 1 (`resumen-c1`): *What to do now* (`Qué hacer ahora`) — priority cascade (`EMPTY` → `P1` urgent loss/stock/buy → `P2` liquidity/negative cash → `P3` cost shift/busy work → `P4` period drop/incomplete time/top product).
     2. Card 4 (`resumen-c4`): *What to make and buy* (`Qué fabricar y comprar`) — 14-day velocity/burn alerts with `< 7d` low-stock fallback, resale-only guard (`materialStatus: 'resale'`), and pending-delivery coverage guard.
     - The separate cumulative balance module was removed at Alexander's explicit request in local v2.28.0. This later design has not yet been evaluated with users.
   - **Sticky Period Toggle (`resumen-period-bar`):**
     - Governs **Cards 2 & 3 only**: 7 days, 30 days, All time. The app starts on All time; model APIs accept `periodDays: 7 | 30 | "all"`. Card 1 and current inventory recommendations remain period-independent.
     - No outer container rectangle/border around the toggle buttons; sticky `background: var(--fondo)` prevents scrolling bleed-through; buttons maintain `>= 44px` touch targets and clear `:focus-visible`.
   - **Zone 2 (Selected rolling local calendar-day window):**
     4. Card 2 (`resumen-c2`): *Cash and sales* (`Caja y ventas`) — a single cash headline and `Sales − (purchases + expenses)` formula, Sales/Expenses bars and separate attributed-time/hourly-return controls. No duplicate Money in/Money out module. All time shows the cumulative **Recorded cash balance** from Core totals. For 7/30 days the label is **Recorded cash change**, representing receipts minus payments in that window, not a closing balance. Do not display product-earnings delta/status as if it described cash. Hourly return and ranking still use earnings after sold-product costs, never cash divided by hours. The hourly help follows the selected period, including All time.
     5. Card 3 (`resumen-c3`): *Product comparison* (`Comparación de productos`) — `Return/h` / `Sales` / `Revenue` metrics.
2. **Unified local calendar-day boundaries:**
   - Period windows use inclusive local calendar days via `Core.localDate`: for `N` (`7` or `30`), current window is `[today - (N - 1) .. today]` and prior window is `[today - (2N - 1) .. today - N]`, applied uniformly to `createdAt`, `paidAt`, and `paidDate`. All time includes all active recorded operations and has no invented previous-period comparison.
3. **Phase 4B visual & copy rules (evidence-locked):**
   - Card 3 **must never** render `High` / `Normal` / `Low` (`Alto` / `Normal` / `Bajo`) pay-tier text pills.
   - Card 3 hourly bar colors use a continuous performance gradient anchored to the personal average (`hourlyBarColor`): strong green (`>= 1.50 × avg`) → muted desaturated yellow-green at average (`1.00 × avg`, fallback class `resumen-bar-avg`) → warm yellow slightly below average (`0.85 × avg`) → strong red (`<= 0.45 × avg` or loss), with neutral grey (`resumen-bar-neutral`) for unknown/zero time. Blue (`resumen-bar-blue`) is reserved for informational metrics (`Sales` / `Revenue`), not hourly performance, so average bars never read as informational or negative. Keep `1–2 ready` low-stock badges **amber** (`badge-alerta`).
   - Card 3 must show `Avg` pill with dashed tick + hairline when `avg > 0` and time is complete, explicit `h total`, and `Many hours` (`Muchas horas`) clock badge for busy-work products.
   - Negative cash copy (`P2_NEGATIVE_CASH_TIED_UP`) must stay **non-causal** (never claim unsold stock caused negative cash).
   - Pending deliveries (`status === 'pending'`) remain unavailable for production; in Card 4 `buyNext`, fully covered materials show a calm blue `Delivery pending` badge and suppress Card 1 `Buy now` / cash shortfall, while partially covered materials show both pending qty and uncovered shortfall cost only.
4. **Navigation & Cash placement:**
   - Bottom navigation has 4 tabs: `Home` (`Inicio`), `Inventory` (`Inventario`), `History` (`Historial`, route id `view-cash`), `Summary` (`Resumen`).
   - Cumulative Recorded cash balance lives on **Home** (`#home-cash`) and in the combined **Summary** cash/sales card when All time is selected. History uses a history/clock icon and contains no balance hero.

---

## 4. Service Worker, Tests & PR Workflow

- **Asset & SW lockstep:** Whenever any precached asset in `task-based/` changes, bump `RELEASE` in `task-based/sw.js`, `<meta name="app-version">` in `task-based/index.html`, and matching `?v=<release>` query strings in BOTH `task-based/index.html` and `task-based/sw.js` `APP`. Every `<script src>` / `<link href>` in `index.html` must appear verbatim in `sw.js` `APP`.
- **Mandatory verification before opening a PR:**
  1. Run full test suite: `node --test tests/*.test.cjs` — all tests must pass (0 failures).
  2. Verify mobile layout (`320px` and `360px` viewports, both ES and EN) for zero horizontal overflow, sticky period toggle behavior, and `>= 44px` touch targets.
  3. Verify offline reload via Service Worker cache (DevTools Offline mode).
- **Collaboration & Git rules:**
  - `main` is the live GitHub Pages deployment — **never push directly to `main`**.
  - Branch from the latest `origin/main`, keep compatibility fixes and presentation changes cleanly separated in commits and PR descriptions, and wait for collaborator review before merging.
