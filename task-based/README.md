# Integrated task-based application

## Current release — v2.29.7, 3 December 2026

The integrated release includes the current operational app and Sigvard Lindell's Summary. Four tabs: Home, Inventory, History, Summary. It includes production-only hourly return, Card 3 `Return/h` / `Margin` / `Revenue` comparison, the combined cash/sales card with Sales / Expenses payment bars, and direct Home access to due monthly-payment confirmations and the monthly-expenses manager. The dated sections below are a development history: statements such as "local only" describe those earlier stages.

Local preview: http://127.0.0.1:8081/task-based/

Created 20 November 2026 from the preserved `batch-production/` baseline (`9dfefe9`). Public user-test link: https://aleexjohanssonn.github.io/PWA_TFG/task-based/. Start a local server from the repository root with `python3 -m http.server 8081 --bind 127.0.0.1`.

## Usability simplification — local v2.24.3, 30 November 2026

Researcher-led review following the expanded local iteration; not a new participant result. Three primary tasks remain. Record a purchase offers materials versus finished products for resale. Expenses/backup, onboarding, optional references, advanced filters and backup restore are progressively disclosed with explicit labels. Receipt/payment use separate radio groups and an impact preview. Cash and sales return per hour are visually separate, with /h, exclusions and an honest no-sales state. Due payments and pending purchases have counted expandable queues; active filters have visible status/reset. Relevant form/heading focus, duration grouping and touch targets were improved. The monthly manager returns correctly after its form closes.

Recovery from unreadable saved records now permits previewing/restoring a valid backup while preserving concurrent-change checks and a prior raw snapshot; raw exports are identified as recovery files. This fixes an existing UI block rather than changing the financial model. The core.js file is byte-identical to the preceding iteration. See `outputs/usability-review-2026-11-30.txt` in the research workspace for rationale, sources, trade-offs and verification. Public GitHub Pages remains v2.20.

## Local iteration — v2.21.3, 30 November 2026

This iteration is **local only**. GitHub Pages still serves the v2.20 user-test release. The snapshot in `work/local-iteration-2026-11-30/before/` preserves the preceding local code. These are development changes following I01/P01 feedback and the request for monthly rent; they have not been evaluated in a new participant session.

- Time entry uses separate whole-hour and 0–59-minute fields. Blank known time remains zero; explicitly unknown time still suppresses incomplete hourly values.
- First-use tasks follow purchasing → production → selling. Material creation/selection, basket selection/addition and the editable nature of another production run are clearer. Record editing is visible above the detail content.
- Cash/history groups entries by month, filters by year/type, searches optional references and initially shows ten entries. Expense grouping uses its payment date; other records retain their registration date.
- Material purchases distinguish cost, payment and receipt. Only received quantities enter usable inventory. An order may be unpaid or paid before receipt; full receipt and full payment are confirmed separately and cannot be recorded twice. Partial deliveries, deposits and supplier returns are not supported.
- Finished products can be bought for resale without inventing a production event. FIFO allocates the acquisition cost to sold units. Such stock is represented by a product entry in `batches` with `source: 'resale'`, no material consumption and zero production time. Purchasing/handling time is outside the current measure.
- Other paid expenses affect recorded cash. Monthly expense rules are reminders, checked on open/reopening. They do not insert payments in the background. Each due month needs an explicit payment confirmation (with editable amount/date), can be skipped, and can occur only once while active. The first due date anchors the monthly day; shorter months use their last day without permanently shifting the day. Stopping a rule preserves past payments.
- The hourly card now says **after product costs**: material costs for own production and acquisition costs for resale. It still excludes rent, other overheads, purchasing work and unsold production. Its explanation includes current recorded sales/cost/time and explicitly distinguishes the result from cash and overall profitability.
- Data/backup offers JSON export, validated restore with preview and a recoverable previous snapshot. Browser-only storage and its limitations remain explicit. A pre-iteration snapshot is retained before the first new write. There is still no cloud sync or user account.

### Data contract for integration

`schemaVersion: 1` and the existing storage key are retained with additive, validated fields. Older snapshots without `expenses` or `recurring` remain readable, are not rewritten merely on load, and receive the optional arrays on the next successful transaction. Older application code does **not** understand the new costs/expenses; use the new core for totals rather than opening extended data in an old release.

- `purchases`: `costCents` (full agreed cost), `paymentCents` (zero or full payment), `status` (`pending`/`received`), optional `expectedDate`, `receivedAt`, `paidAt`, `reference`. Legacy purchases imply received and fully paid. Cancelling an incorrect unused purchase excludes its payment and stock effects.
- `batches`: own production remains unchanged, with optional `reference`; resale entries additionally carry `source: 'resale'` and `purchaseCents`. Sales allocations still point to these entries using the same FIFO mechanism.
- `expenses`: description `name`, actual `paymentCents`, `paidDate`, cancellation/revision metadata; scheduled payments additionally have `ruleId` and immutable `dueDate`.
- `recurring`: description, usual payment amount, `startDate`, `skippedDates` and cancellation flag. `dueExpenses(state, today)` is a pure query. An occurrence is identified by rule ID + due date; creating a reminder never changes cash.
- `totals(state)` includes actual paid material/resale purchases and non-cancelled expenses. `saleTotals` and `hourlySummary` use sold-product cost and attributed time, not general expenses. Do not equate `netCents` with full business profit.

Verification: 115 automated checks passed (97 retained + 18 new domain cases). Browser checks used isolated fictional records on `localhost:8081`, separate from the normal `127.0.0.1:8081` preview. They covered rent confirmation/reload, independent receipt/payment, resale and mixed sales, 2 h 30 min entry, invalid minutes, backup export/restore, year filtering, ten-record pagination, expense corrections/voiding, languages and narrow-screen editing. This is developer verification, not participant usability evidence.

## Basket stock limits — v2.18, 21 November 2026

Each basket quantity is capped at available stock. Plus at the cap leaves the quantity unchanged and shows a localized message in that product row. Typing above the cap clamps to the maximum with the same message. Adding an already-selected product reuses that check. Decreasing to a valid quantity clears the warning. The input also carries the matching HTML max attribute. The core still validates stock atomically at save.

When editing a sale, the limit includes that sale's original units, excludes units reserved by other sales and excludes production recorded after the original sale. Product choices and displayed available quantities follow the same rule, using the new pure `saleAvailability(state, productId, saleId)` helper. No new sale or inventory movement occurs while adjusting a draft.

Verification: 97 automated checks passed (93 previous + four stock-limit cases). Browser checks covered plus at the cap, direct input, adding the same product again, warning clearing, ES/EN and editing. The actual open app was refreshed and checked with its existing two available candle units: 2 remained 2 after another plus click. Draft discarded without saving. No business data changed.

## Current totals and time defaults — v2.17, 21 November 2026

The basket no longer offers a discount, an editable received total or a restore-total button. New sales always charge the sum of the entered quantities × unit prices. Change a row's price to change what is charged. The displayed total is read-only; the save command derives the payment from the product rows rather than trusting that display field. Receipts no longer show a discount section or discount-allocation wording. Shared selling time is still counted once and allocated by product value.

For production, legacy-sale edits, basket sales and their corrections: blank time means recorded **0 minutes** when the unrecorded-time checkbox is not selected. Empty/whitespace/omitted time is normalized to zero by the domain model. Blur also shows 0 in an empty enabled time input. Explicit unknown time remains unknown and suppresses hourly figures as before. Negative, non-numeric and boolean time values remain invalid. Form dirty checks treat blank and default zero consistently, so merely focusing/leaving an empty time input does not cause a false discard warning.

Earlier stored payments are preserved. If an earlier basket had a total below its original line sum, changing time alone preserves that payment. A note explains the historical total. Changing quantities/prices recalculates a full line-sum total, shown in the correction preview. Legacy discount fields/calculation support remain internally for reading and validating old data; there is no new discount entry in the interface. Existing unknown flags and older records are not rewritten on load.

Verification: 93 automatic checks passed, including seven new time-default cases. Browser tests on isolated port 8082 covered full-sum checkout with blank time, blank production time, time correction without changing a historic payment and recalculation after quantity change. Actual open tab 1 on port 8081 was refreshed, both languages checked, and its balance 5350 / finished stock 0 preserved. No transaction saved there. The basket and time-default sections below describe earlier iterations where superseded by this section.

## Basket sales — v2.16, 21 November 2026

Record a sale now opens one basket for one customer's purchase. Add products, change quantities with +/− or direct input, and review unit-price suggestions. The most recent active sale supplies the suggestion (a previous basket's entered unit price, or a legacy sale's average receipt per unit). Products with no previous price start blank. All prices remain editable.

The received total initially follows the sum of the product rows. Enter a smaller received total to record a discount; Use product total restores the calculated total. A received amount above the product total is rejected: correct unit prices first. The whole purchase has one selling-time field, or explicit unknown time. At least one row and a positive payment are required; a zero-price item can accompany paid items. This is not a credit sale, market work session or customer-return feature.

Saving validates and writes the entire purchase at once. A failure for any product saves nothing. FIFO runs separately for each product. A single sales record contains `items` and the shared payment/time, plus flat batch allocations. Each item stores product identity/name, quantity, entered unit price, gross value, attributed received amount and selling seconds. `subtotalCents` and `discountCents` preserve the receipt calculation. `saleLineTotals(sale,state)` exposes attributed per-product cost/time/net figures for later statistics. Legacy single-product sales remain readable and editable through their existing form; they are not silently rewritten into baskets.

Discount and shared selling time are allocated by pre-discount line value, using integer largest remainders with stable row-order tie breaking. All cents and seconds reconcile exactly to the purchase. Aggregate cash and hourly figures count the sale and its time once. The receipt shows gross line amounts and the total discount; attributed amounts are available under Allocation by product. A zero-value line receives no share of discount/payment/selling time under this documented rule.

New commands/helpers: `sellCart`, `editCart`, `cartQuote`, `priceSuggestion`, `saleLineTotals`. Basket editing preserves identity, original date and revisions. Unchanged quantities preserve exact historical allocations; decreases release the original quantities/cost/time and increases can use only currently available production recorded before the original sale. Adding a later-created product is rejected. Other sales keep their allocations. Void record reverses the whole purchase. Production corrections update affected basket allocations without changing its receipts.

Draft protection, ES/EN and offline resource caching cover the basket. The no-stock state gives a direct production shortcut. Latest interface was verified in the actual open 8081 tab; test transactions were confined to 8082. No business event was saved in the ordinary app.

Verification: 86 automated checks passed, including 12 new basket cases in `tests/task-cart.test.cjs`. To run all tests use `node --test tests/*.test.cjs`. Browser checks included two products, discount, shared time, draft protection, ES/EN, full-basket editing/annulment, persistence, legacy-sale editing, no-stock shortcut and 320 CSS-pixel layout. Updated participant tasks should be reviewed before the next user study because new sales now use a basket. No participant findings are claimed.

## Current production workflow — v2.12, 21 November 2026

The separate Material recipe editor and automatic scaling have been replaced by a simpler repeat-production workflow. Choose a product in Record production, or select Repeat production in inventory. The most recent active saved production for that product suggests finished units, material quantities and production time. All values remain editable. Changing the finished-unit count does not automatically change materials or time. No event, inventory movement or cost is saved until Save production is pressed.

Each newly saved production becomes the next suggestion for its product. Cancelled runs are ignored; corrected values of the most recent run are used. Material costs are calculated from current inventory when the new run is saved, rather than copied from the old event. Unknown time stays unknown. The form shows available material quantities and validates insufficient stock at save. Product changes protect unsaved edits.

Previously saved material templates are preserved in storage and used only as an initial suggestion if the product has no active saved production. Their time is unknown. The older template commands/helpers remain compatible with saved data and prior domain tests; they no longer have a separate UI. The v2.10 notes below describe the earlier iteration, superseded here for production reuse.

Verification: 74 automated checks passed, including seven new repeat-production scenarios in tests/task-repeat-production.test.cjs. Add this file to the test command below as well as tests/task-workflows.test.cjs. Browser checks covered product selection, repeated quantities/time/materials, manual changes, no automatic scaling, unsaved-edit protection, insufficient materials, a new saved event on an isolated test origin, persistence, ES/EN and 320 CSS-pixel layout. Ordinary app records were not changed.

## Scope of this iteration

- A home screen organised around recording a sale, production or material purchase.
- One inventory view with finished products and raw materials; a separate cash/history view with text search.
- Short first-use guidance, visible offline-readiness text, improved navigation contrast and missing-time presentation.
- Direct editing from history, prefilled forms, a before/after review and a final save. Existing cancellation remains a separate action for a record that should not exist.

The 21 November updates add repeat production, repeat purchases and explicit time completeness (see below). General expenses, capital injections, backup/restore, opening inventory and market-session sales remain proposals.

## Isolation

Its source is in `task-based/`. Records use `pwa_tfg_tasks_v1`; baseline `pwa_tfg_batch_v1` and legacy keys are never read or written. It starts empty and does not automatically copy or migrate prior data. Its worker uses a separate `pwa-tfg-tasks:` cache prefix and its own scope. The baseline and Alfonso's original repository/site remain unchanged. The domain module is intentionally copied for this experimental variant; future shared-core refactoring is a separate decision.

## Editing rules

All commands validate a deep copy before the complete new state is saved. An invalid edit leaves the original state unchanged. The UI computes a preview without saving and revalidates at confirmation. Ordinary stale-tab checks also apply to edits. Storage errors do not intentionally adopt unsaved state.

- **Sale:** edit quantity, total paid and additional selling minutes. Keep identity and creation date. Price/time-only edits preserve exact cost allocations. Decreasing quantity restores from the sale's most recent allocations; increasing it allocates from currently available batches that existed before that sale's recording sequence. Other sales retain their allocations. The UI keeps the product fixed; a wrong-product sale can still be annulled and recorded correctly.
- **Production:** edit quantity, material consumption and total time. The UI keeps the product fixed. Quantity cannot be less than the already-sold quantity. Revised cost/time is allocated across its active related sales in recording order, with rounding remainder conserved. Their receipts do not change. Other production events retain their costs.
- **Material valuation on production edits:** unchanged consumption keeps its original cost. Reduced consumption returns its proportional recorded value. Additional consumption uses the current remaining raw-material value; this is a correction-time valuation, not a full chronological reconstruction of all historical purchases. The review screen explains this. Full depletion consumes any remaining cent. Related sales' attributed figures can change, and the preview warns about them.
- **Purchase:** edit quantity and total paid only while no active production consumes the same material. Once used, the UI explains the restriction before offering an edit. The domain command independently rejects it. Purchase identity/name/unit are fixed. More general historic purchase correction requires a separate valuation design.
- **History:** changed records retain `editedAt` and a `revisions` array with the prior record and change timestamp. Snapshots omit earlier revision arrays to avoid recursive growth. Related sales also receive snapshots when their production allocations are recalculated. These snapshots are inspection history, not a full undo/restore interface.

Money, inventory, time, cash and FIFO definitions otherwise follow the baseline. Actual production time and production time allocated to sales must not be counted twice. Cancellation corrects a record; it does not represent a real return, waste or refund.

## Verification on 20 November 2026

55 automated checks pass across the baseline and new variant: 13 original domain scenarios per version, four worker scenarios per version, 14 new edit scenarios, and seven language scenarios. Run:

```sh
node --test tests/batch-core.test.cjs tests/batch-sw.test.cjs tests/task-core.test.cjs tests/task-sw.test.cjs tests/task-edits.test.cjs tests/task-i18n.test.cjs
```

Browser walkthrough with fictional data: buy 3 kg for 300; produce 30 units in 180 minutes; sell eight for 400. Edit the sale receipt to 450: cash becomes 150 and inventory stays at 22. Attempt to reduce production to seven: rejected. Change production to 40 units, 2 kg and 200 minutes: 32 finished units and 1 kg remain, and cash stays 150. Back from the review preserves entered fields. Reload preserves saved changes. Search and the used-purchase restriction were checked.

Home, cash/history and inventory had no document overflow at 320 CSS pixels. A home screenshot was saved at 360 pixels. Reload and navigation worked after stopping the local server, using cached assets; this is not disconnected installed-phone or update testing. No console errors/warnings were observed during the walkthrough. No participant usability findings are claimed. The local preview contains the clearly named fictional test product/material used in this walkthrough.

## Spanish and English

The header and modal dialogs offer flag + ES/EN buttons. Spanish is the default; the preference is saved separately under `pwa_tfg_tasks_language`. Both languages are in the local `i18n.js` resource and included in the offline precache. Switching languages updates labels, help, placeholders, validation messages, record details and dates without clearing form values or saving business operations. Product/material names, internal unit codes, currency and business records are not translated or migrated. Core errors carry translation keys and parameters while preserving their Spanish messages for the existing domain contract.

Literal UI markup is translated before interpolated user values are inserted, so names that happen to match a UI phrase are preserved. Static text is captured separately from editable values. If browser storage blocks preference saving, the chosen language still works for the current visit and a message explains the limit.

Measured precached resource size after language support: 156,599 bytes, up 31,420 bytes from 125,179 bytes (uncompressed files, excluding business records and browser overhead). Browser checks included language persistence, preserved production/sale drafts, unchanged unit codes, translated review dialogs and switching languages with the server stopped.

## Interface wording and icons — 21 November 2026

Release v2.8 replaces the abstract home symbols with inline receipt, factory and material-shopping-cart icons. Bottom navigation uses a house, inventory box and wallet. Text labels remain the primary explanation; SVGs are decorative to assistive technology and need no extra download.

Spanish and English copy was reviewed for consistent action labels, whole-run production time, additional selling time, recorded cash versus amounts after material costs, correction consequences and singular/plural units. These are wording/presentation changes; calculation rules and stored unit codes remain unchanged. All 55 automated checks passed after the revision. Home and selected forms were checked in both languages, with home at 320/360 CSS pixels and cash at 320 pixels. No participant usability finding is claimed.


## Lokala förbättringar 21 november 2026 — v2.10

- **Tid:** Tillverkning och försäljning skiljer uttryckligen okänd tid från registrerad nolltid. Ny försäljning kräver inmatad tid (0 är tillåtet) eller valet att tiden inte registrerats. När en aktiv försäljning har ofullständig tillverknings- eller försäljningstid döljs den samlade timsiffran och antalet berörda försäljningar visas. Även försäljningsdetaljer använder samma regel. Tidsrättelser uppdaterar beroende försäljningar utan ändrad betalning eller antal. Allt arbete med osålda produkter ingår fortfarande inte i timmåttet.
- **Äldre uppgifter:** Befintliga positiva tillverkningstider behålls som registrerade. Äldre tillverkning med noll minuter behandlas som okänd tills användaren bekräftar/rättar den. Äldre försäljningars extra minuter, inklusive den tidigare uttryckliga nollan, behålls som registrerade. Ingen automatisk omskrivning sker vid läsning. schemaVersion 1 har fått valfria tilläggsfält, och äldre poster utan dem stöds.
- **Osparade ändringar:** Stängning med kryss/Escape och navigering erbjuder fortsatt redigering eller uttryckligt kassering. Detta gäller även nya produkter, materialmallar och direkt redigering. Jämförelsen görs med värdena när formuläret öppnades, så orörd redigering ger ingen falsk varning. Lämna/omladdning använder webbläsarens före-lämna-varning. Det är inget löfte om återställning efter avslutad webbläsare; utkast lagras inte permanent och vissa mobila avslut kan ske utan varning.
- **Köp igen:** Varje material i inventory har en knapp. Namn och enhet väljs från befintligt material och senaste köpta mängd/belopp föreslås. Mängd och totalt betalt kan ändras innan en ny inköpshändelse sparas. Inköpsformuläret har även val mellan befintligt och nytt material. Detta ändrar inte den tidigare begränsningen för rättelse av redan använda inköp.
- **Produktmallar/recept:** Öppnas via produkten i inventory eller tillverkningsformuläret. Spara referensantal och materialmängder. ”Usar plantilla / Apply recipe” skalar till tillverkningens antal; faktisk förbrukning kan ändras. Om mängderna inte justerats manuellt skalar en efterföljande ändring av tillverkningsantal om förslaget. Efter manuella avvikelser behålls inmatningen och användaren uppmanas att kontrollera den. Att ersätta befintliga materialrader kräver bekräftelse. En malländring påverkar bara framtida förslag; sparade tillverkningar, lager och pengar ändras inte av mallen. Tid ingår inte i mallen och måste registreras eller markeras okänd för varje tillverkning. En mall kan finnas även när material är slut, men verklig tillverkning stoppas om material saknas.

Nya domänkommandon: `saveTemplate`, tillvalet `materialId` på `purchase`, `timeKnown` på tillverkning/försäljning. Nya läshjälpare: `hourlySummary`, `templateMaterials`, `productionTimeKnown`. Mallar finns som `product.template`; tidsfullständighet finns i händelser och nya FIFO-tilldelningar. Pengar, FIFO och separata lagringsnycklar bevaras. Offlineversionen uppdaterad till v2.10.

Verifiering och skärmbilder dokumenteras i projektets ändringslogg. Endast den lokala uppgiftsversionen är ändrad; ingen publicering på GitHub Pages ingår.

Final verification for v2.10: 67 automated checks passed (55 existing and 12 new workflow checks). Add `tests/task-workflows.test.cjs` to the command above. New browser checks used isolated fictional records on port 8082; the ordinary app on port 8081 retained its existing balance and quantities.


## 23 November 2026: contextual hourly help (v2.19)
The entire hourly statistic in Cash and history is now a keyboard-accessible button with a question mark. It opens an ES/EN dialog explaining the formula, a worked example, excluded costs/work, missing-time rules and how the figure may inform decisions. Existing calculation and storage rules are unchanged. No GitHub deployment is included.


## Public test release — v2.20, 23 November 2026
The Inventory actions are vertically centred with their adjacent headings in English and Spanish. The hourly help added in v2.19 remains included. Open the public task-based URL on each participant's device; business records remain in that browser. No local test records, backups or research documents are part of this release. Developer verification is not participant evaluation.


## Self-review refinements — local v2.24.3, 30 November 2026

- Home has green sales, neutral production, and pale red purchase/expense cards. Expenses appear only as a Home action; monthly reminder creation and management are reached from the expense form. Monthly payment confirmations remain in Cash and history.
- Selecting a basket product adds it immediately, with quantity and price editable on its row. No separate Add product button is required.
- Short dialogs are centred; long dialogs retain bounded scrolling. Year/type filters align. History has All months and month chips for months containing matching records; these filter records, not financial totals. Data and backup is at the bottom of Cash and history.
- Select controls retain native form values and add consistent tap-to-toggle lists with arrow/Home/End/type-ahead selection and Escape dismissal. The enhancement is cached offline with the rest of the app. Without that script native selects remain available.
- Existing calculation/storage rules are unchanged. 115 automatic checks pass; browser interactions, ES/EN, 320/375px layout and draft protection were checked. No new participant evidence is claimed. This remains local and unpublished.


### Basket product picker — local v2.24.3
The empty basket shows Choose a product. After a selection, the picker is hidden and + Add another product appears below the lines. That button reveals and opens the picker; choosing another product hides it again. Removing every line restores the initial picker. Existing sales open with their rows and the same button; focus goes to the first quantity. Calculations and storage rules are unchanged.


### Expense return and shorter history — local v2.24.3
Closing View my monthly expenses returns to the original expense form with its fields and unsaved-change status preserved, including after opening a new monthly reminder from that overview. Reload protection also covers the temporarily suspended expense draft. The single-payment option reads One-time payment / Pago único. History initially shows five records, with five more per click. A real QA Download backup was downloaded and validated as JSON using Core.validate; it includes the current business state. No calculation/storage model changes or publication.


### Less visible explanatory text — local v2.24.3
Removed the research-prototype note, the inventory movement hint and the basket selling-time allocation disclosure. Expense action now uses a wallet/outgoing-arrow symbol. Cash card reads Sales − purchases − expenses; a collapsed explanation sits immediately beneath the hourly figure, before record search/history. Its short explanation specifies recorded receipts/payments and distinguishes cash from the sales hourly return. The visible hourly note is shortened; detailed scope remains accessible by tapping the hourly figure. Both complete explanation paragraphs have exact ES/EN translations to avoid mixed-language partial matches. Core calculations unchanged.


### Functional colour and numeric hierarchy — local v2.24.3
Reviewed Home actions, inventory, cash/hourly cards, history, status queues and forms. Retained existing green sales/red payments, neutral ordinary surfaces, blue navigation/help and textual labels. The sales hourly card now uses the existing pale blue and the same font weight/size as the cash balance (900, 48px; 40px below 360px). Missing-time/no-sales messages retain smaller text. Negative hourly values use dark red. Empty finished-product and material cards gain pale red to reinforce existing zero quantities/disabled sale controls; available product cards are neutral rather than uniformly orange. Pending-order and monthly-payment groups use pale amber to signal an action awaiting confirmation. No financial/storage change.

### Local update 2.24.4 — 1 December 2026

Record removal is labelled Remove and hides cancelled records from history and its filters. Original data remains available in backups for traceability. Expense removal is separated below the details. Confirmed edits return directly to history for all record types. Accounting rules and dependency checks are unchanged.

### Local update 2.24.5 — 1 December 2026

Removal confirmations use Remove record / Yes, remove record / Keep record, including expenses. Expense explanations describe the effect on cash without unrelated sales warnings. Prototype wording and obsolete translations were removed from the application interface; the current local app is the base for integration of the statistics pages.

### Local update 2.24.7 — 1 December 2026

The basket total is displayed as Total: and a calculated amount instead of a locked number input. An incomplete basket shows a dash. Existing currency and historical sale-total preservation are unchanged.

### Local update 2.24.8 — 1 December 2026

Production selection now explains “Making more of the same product? Select it here.” The separate creation action reads “+ Create a new product”, with equivalent Spanish wording. This clarifies reuse; it does not add similar-name detection or merge products.

### Local update 2.24.9 — 1 December 2026

Spacing review separates create-product actions from the next field, restores space after paired purchase inputs, and adds consistent breathing room around basket actions, expense/product secondary buttons, first-use guidance, recurring lists and backup controls. Label-to-input grouping and compact basket/material row alignment are preserved.

### Local update 2.24.10 — 1 December 2026

Material and unknown-time checkboxes share the same text weight and first-line alignment. Numeric-field/label styling no longer stretches the time checkbox or overrides its layout. Applies to production, individual sales and basket sales.

### Local update 2.25.0 — 1 December 2026

Entry forms now use a shared spacing system: 8px inside fields, 12px between related controls and 20px between modules. Product selection/creation and receipt/payment guidance are grouped structurally. Checkbox hit areas stay 44px while their visible text uses the same optical separation as other groups. Card insets, dialog headings, basket rows and record actions follow the same scale. Calculations and stored data are unchanged.


### Summary integration — local v2.26.1, 2 December 2026

Integrated Sigvard Lindell's read-only Summary view from Sigge-L/PWA-TFG---Resumen, branch feat/resumen-tab, commit 6eb290fc51f13f6ff9733e99bcef582407c59c7c. The latest local v2.25.0 is the base; its core.js, existing styles.css, storage key and registration workflows are preserved. Summary is the fourth tab; summary.css contains its own original styling and the four-tab navigation fit. Summary uses the same state and BatchCore helpers. It does not write or migrate business records.

Preserved: four cards/sections, priority cascade, rolling 7/30-day comparisons, per-product revenue/unit/hourly rankings, 14-day sales/material-use estimates, thresholds and rounding. The original 15 Summary checks pass against the current core. Compatibility additions: resale payments enter the purchase-flow bar; resale-only products receive restocking guidance rather than manufacturing advice; delayed material payments use paidAt and fallback unit-cost estimates use agreed costCents rather than zero unpaid paymentCents. Resale entries do not extend the manufacturing observation span. Costs and time still belong to sold units; rent and other expenses affect recorded cash, not sales return per hour. This is not operating profit. Current or pending order quantities are not subtracted from restocking suggestions, and supplier lead time is not modelled.

Summary recalculates on entry, relevant writes, language changes and page resume rather than retaining a stale time-window cache. ES/EN terms were merged additively without replacing existing translations. Exact asset URLs in HTML are checked against precache; a version-address mismatch found during offline QA was corrected in v2.26.1.

137 developer checks pass (115 retained + 15 Sigge checks + 7 integration checks). Identical fictional legacy data produced the original values and the same measured Summary styles/geometry; 320px side-by-side cards matched, with no horizontal overflow in checked 320/360px EN layouts and the checked 320px ES layout. Existing main stylesheet and calculation core are byte-identical to the backup. Browser checks covered period/metric switching, language, unsaved-entry protection and cached reopening/navigation/period switching with the local server stopped after the cache fix. The real preview retained cash215 and stock1; no transaction was saved. These are developer checks, not participant validation.

Code/test backup: research workspace outputs/backups/pwa-before-summary-2026-12-02.zip, also unpacked in work/summary-integration-2026-12-02/before/. Review and verification notes: outputs/summary-integration-review-2026-12-02.txt. Integration branch: integration-summary-2026-12-02. Local only; GitHub Pages remains the previous public release.

### Fixed Home order — local v2.26.2, 2 December 2026
Home actions always remain Sale → Production → Purchase → Expense, including empty/first-use state. Removed the state-dependent reordering and obsolete empty-start styling. The first-use guide remains. 137 existing checks pass; the empty app's order was verified in the browser without saving records.


### Clearer Summary and cash roles — local v2.27.1, 2 December 2026
The aggregate sales return per hour and its help now live only on Summary. Cash and history retains recorded cash, receipts/payments, reminders, retrieval and corrections; individual sale details retain their own attributed figures. Summary uses Sales performance, Earnings after product costs, Sales return per hour and Return/h consistently for the selected rolling window. Its help example reads the selected 7/30-day model rather than all-history totals.

The selectors read Last 7 days / Last 30 days, labelled Period for sales and payments. Stock is explicitly current stock. What to do now and the stock/action list were retained unchanged. Payment bars are separately headed Recorded money in and out and labelled Sales / Expenses. Expenses means all confirmed purchase payments plus other paid expenses (as confirmed by the user), using actual payment dates where recorded, ignoring removed/unpaid entries and unconfirmed reminders. Flows appear even with no sales. These outflows do not change the earnings-after-product-costs or hourly formulas.

140 developer checks passed. Browser checks verified preserved demo cash120, earnings280, hourly350/h and flow totals360/240; removal of the Cash hourly card; selected-window help (7 and30days); EN/ES; period-toggle focus; and no horizontal overflow in reviewed320/360px EN and320px ES iframe layouts. No business records were modified. Latest local build2.27.1; no GitHub publication or participant validation included.


## Local v2.28.0 — 2 December 2026: one cash/sales card and All time

At Alexander's request, Summary now combines the previous cash module with the lower sales/payments card. All time is the initial selection and shows Core's cumulative recorded cash balance; 7/30-day selections show explicitly labelled recorded cash change for that local-calendar window. Sales and Expenses replace duplicate Money in/Money out figures, and the Sales − (purchases + expenses) formula remains visible. Hourly return, its worked example and product ranking continue to use sold-product costs and attributed time; they are not derived from cash. All time includes older records and has no previous-period comparison. What to do now and current-inventory guidance remain independent of the selected period. History now uses a history/clock icon. These are local changes, not a GitHub Pages release or participant test results. Validation: 156 automated checks; 320/360px EN/ES layout and period/help interactions checked with existing browser records preserved.


## Published release v2.28.1 — 2 December 2026

Includes the pending-order fallback correction, aligned Inventory action buttons, History clock icon, combined cash/sales card, All time filter, and corrected label/value order in hourly help. Prior sections describe intermediate local states. Business records are excluded from publication. Verification: 156 automated checks; mobile ES/EN period/help checks. This is developer verification, not new participant evaluation.


## Local v2.28.7 — 3 December 2026

Includes Sigvard's proposed v2.28.5 audit improvements, with Alexander's requested fixes: Return/h extrema exclude products without calculable time, which appear unranked at the end of View all; new unused material purchases can be corrected after earlier production used the same material; later consumption and increased consumption in corrected historical batches remain protected. History and Core share the same eligibility check. Summary has a framed bar-chart icon. This local version is not yet a GitHub Pages release.


## Local v2.29.3 — 3 December 2026

Hourly return now uses earnings and allocated production time from sold manufactured units with known, positive production duration. Selling-time capture is removed; historical fields are kept for backup/edit compatibility and ignored by the indicator. Resale, unknown-time and zero-time portions are excluded from both numerator and denominator. Receipts for mixed-source products are allocated per unit with cent conservation. Aggregate and product averages are time-weighted, and partial coverage no longer hides usable results. Cash, total sales and product-cost earnings retain their original scope; resale remains in Sales/Revenue but not Return/h. Home and chooser dialogs are more compact; the offline note is below the Home cards and dialogs inherit the selected language. These changes are local and have not been evaluated by participants or published.


## Review snapshot v2.29.5 — 3 December 2026

Includes the production-only hourly model above, more spacious Home cards, a 20 px gap below monthly-payment reminders, and a matching 20 px gap above the empty-Summary Go to Home button. Prepared on a review branch, not deployed to GitHub Pages. Verification: 183 tests passed; mobile ES/EN and offline checks completed locally.


## Release v2.29.6 — 3 December 2026

Replaced the Card 3 `Sales` (units) tab with **`Margin`** (`Margen`) showing gross margin after product costs `(Revenue − Product cost) / Revenue` across both manufactured and resale products, with a revenue-weighted `Avg` hairline, continuous performance gradient, negative-margin marker, and net dollar margin in each row's metadata. Production-only `Return/h` remains unchanged. Verification: 184 tests passed; mobile 320/360 px ES/EN and offline SW checks passed.


## Release v2.29.7 — 3 December 2026

Moved recurring monthly-expense controls onto the Home screen:
- Moved **View my monthly expenses** (`#manage-monthly`) from the **Record an expense** modal onto Home directly above the offline-status banner (`#offline-status`), removing it from the expense modal and simplifying `#recurring-dialog` open/close focus handling.
- Moved the collapsible amber **Monthly payments to confirm** card (`#monthly-due-details`, collapsed by default with `>= 44 px` action buttons) from **History** onto **Home** (`#home-due`), replacing the previous redirect button and removing `#recurring-due` from History.
- Updated Service Worker and HTML asset lockstep to `v2.29.7`. Verification: 184 automated checks passed (`node --test tests/*.test.cjs`); 320/360 px ES/EN layout, interactive Home/History/Expense flows, and offline SW reload verified locally.
