# App change log

## v2.29.6 — 3 December 2026 (Card 3 Margin tab)

### Product comparison (`Margin` / `Margen`)
- Replaced the `Sales` (`Ventas` / `units`) tab in Card 3 with `Margin` (`Margen`), showing gross margin after product costs: `(Revenue − Product cost) / Revenue`.
- Includes **both** manufactured products (FIFO material costs) and resale products (`source === 'resale'`, FIFO purchase costs), independent of recorded production time, while leaving production-only `Return/h` untouched.
- Displays a revenue-weighted period average hairline (`Avg: XX%` / `Media: XX%`), the same continuous red-to-green performance gradient (`hourlyBarColor`) with red `3 px` markers for loss-making products (`<= 0%`), and net margin after product costs in each row's meta line (`{qty} units · {net} margin`).
- Keeps `Top 2 + Bottom 2` expandable comparison (`> 4` products) with identical bar scale and hairline alignment collapsed vs. expanded, and bumps SW/asset lockstep to `v2.29.6`.

## v2.29.5 — 3 December 2026 (review branch)

### Included integration and compatibility fixes
- Includes Sigvard’s Summary audit changes through `db6582f` without overwriting his branch.
- Pending material deliveries suppress duplicate buy recommendations when already covered.
- A new unused material purchase can be edited after earlier production used that material; subsequent consumption remains protected.
- Expandable Return/h comparison selects its highest and lowest products from calculable values, leaving unknown/zero-time products unranked after View all.
- Summary uses a framed bar-chart icon.

### Production-only hourly return
- Removed selling-time inputs. Historical selling-time fields remain stored and validated but do not enter current indicators.
- Per-sale, product and total Return/h use sold manufactured units with known, positive allocated production time.
- Resale and unknown/zero-time production portions are excluded from both hourly earnings and duration. Partial averages remain usable and are time weighted.
- Mixed-source FIFO receipts are allocated per product unit with integer-cent conservation.
- Resale products remain in Sales/Revenue, while cash and total product-cost earnings keep their original definitions. The future Margin tab is not implemented here.
- Help text, worked examples and advice match the new scope.

### Interface
- Dialogs inherit the selected app language.
- Purchase-choice arrows are larger and right aligned; text no longer competes with the arrow column.
- Home keeps fixed action order, more comfortable spacing and the offline note below the cards.
- Monthly-payment reminder and empty-Summary Go to Home button use a 20 px section gap.

### Verification
- 183 automated tests passed; no failures.
- Manual sale creation/edit, partial-time and mixed-source arithmetic, ES/EN mobile layout at 320/360 px, and offline reload checked locally.
- Browser records, downloaded backups and demonstration fixtures are not repository assets.
