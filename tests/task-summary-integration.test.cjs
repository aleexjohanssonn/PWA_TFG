const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../task-based/core.js');
const R=require('../task-based/resumen.js');
const DAY=86400000, NOW=Date.parse('2026-12-02T18:00:00Z');
function runner(){let state=C.empty();return {get state(){return state;},run(cmd,input,days=1){const out=C.apply(state,cmd,input);state=out.state;const row=[...state.products,...state.purchases,...state.batches,...state.sales].find(x=>x.id===out.result.id);if(row)row.createdAt=new Date(NOW-days*DAY).toISOString();return out.result;}};}
const model=s=>R.computeResumenModel(s,C,{nowMs:NOW});
test('integration: mixed manufactured/resale sale reconciles product costs and time; rent changes cash only',()=>{
 const r=runner(),a=r.run('product',{name:'Made'}),b=r.run('product',{name:'Resold'}),m=r.run('purchase',{name:'Wax',qty:2,unit:'kg',payment:20});
 r.run('produce',{productId:a.id,qty:10,minutes:100,materials:[{materialId:m.materialId,qty:2}]});
 r.run('resale',{productId:b.id,qty:10,payment:100});
 const sale=r.run('sellCart',{items:[{productId:a.id,qty:2,unitPrice:10},{productId:b.id,qty:2,unitPrice:20}],minutes:10});
 r.run('expense',{name:'Rent',payment:30,paidDate:'2026-12-02'});
 const before=JSON.stringify(r.state),x=model(r.state),expected=C.saleTotals(sale,r.state);
 assert.equal(x.card2.netCents,3600);assert.equal(x.card2.netCents,expected.netCents);assert.equal(x.card2.avgHourlyCents,4800);assert.equal(x.card2.attributedSeconds,1200);
 assert.equal(x.card2.purchaseOutCents,12000);assert.equal(x.cashCents,-9000);assert.equal(x.card3.allRows.reduce((n,x)=>n+x.hourlyNetCents,0),x.card2.hourlyNetCents);assert.equal(JSON.stringify(r.state),before);
});
test('integration: settled older order belongs to its payment date; unpaid cost is not zero',()=>{
 const r=runner(),buy=r.run('purchase',{name:'Wax',unit:'kg',qty:2,payment:80,paid:false,received:false},20);
 r.run('receivePurchase',{id:buy.id,date:'2026-12-01'});r.run('payPurchase',{id:buy.id,date:'2026-12-02'});
 const p=r.run('product',{name:'Candle'});r.run('produce',{productId:p.id,qty:2,minutes:60,materials:[{materialId:buy.materialId,qty:2}]});r.run('sell',{productId:p.id,qty:1,payment:50,minutes:0});
 const x=model(r.state);assert.equal(x.card2.purchaseOutCents,8000);assert.equal(x.card2.netCents,1000);
});
test('integration: pending order is unavailable for production, covers restocking when sufficient, and estimates uncovered shortfall using agreed unpaid cost',()=>{
 const r=runner(),p=r.run('product',{name:'Candle'}),buy=r.run('purchase',{name:'Wax',unit:'kg',qty:2,payment:80,paid:false},10);
 r.run('produce',{productId:p.id,qty:2,minutes:60,materials:[{materialId:buy.materialId,qty:2}]},9);
 r.run('sell',{productId:p.id,qty:1,payment:50,minutes:0},8);
 // Partial pending order (1 kg < 1.56 kg need): last agreed cost ($50/kg, even unpaid) estimates only uncovered remainder (0.5556 kg)
 const partial=r.run('purchase',{materialId:buy.materialId,name:'Wax',unit:'kg',qty:1,payment:50,paid:false,received:false});
 const xPart=model(r.state),wPart=xPart.card4.buyNext[0];
 assert.equal(wPart.qty,0);assert.equal(wPart.pendingQty,1);assert.equal(wPart.pendingCovered,false);assert.equal(wPart.tone,'red');assert.equal(wPart.buyQty,0.6);assert.equal(wPart.estCostCents,3000);assert.equal(xPart.cashCents,5000);
 assert.throws(()=>C.apply(r.state,'produce',{productId:p.id,qty:1,minutes:30,materials:[{materialId:buy.materialId,qty:1}]}),'pending material must remain unavailable for production');
 // Additional 4 kg pending (total 5 kg >= 1.56 kg need): fully covered, excluded from cost/shortfall and Card 1 Buy now
 r.run('purchase',{materialId:buy.materialId,name:'Wax',unit:'kg',qty:4,payment:200,paid:false,received:false});
 const xFull=model(r.state),wFull=xFull.card4.buyNext[0];
 assert.equal(wFull.qty,0);assert.equal(wFull.pendingQty,5);assert.equal(wFull.pendingCovered,true);assert.equal(wFull.tone,'info');assert.equal(wFull.estCostCents,null);assert.equal(xFull.card4.totalEstBuyCents,0);
 assert.notEqual(xFull.card1.code,'P1_BUY_NOW');assert.notEqual(xFull.card1.code,'P1_BUY_FALLBACK');
 // If Candle sells out, production waits for delivery; pending stock is still unavailable.
 r.run('sell',{productId:p.id,qty:1,payment:50,minutes:0},1);
 const xEmpty=model(r.state);assert.equal(xEmpty.card4.makeNext[0].materialStatus,'pending');assert.equal(xEmpty.card4.buyNext[0].pendingCovered,true);
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 const htmlPart=R.renderResumenHTML(xPart,L);assert.ok(htmlPart.includes('Buy ~0.6 kg more (~$30.00)')&&htmlPart.includes('Delivery pending: 1 kg'));
 const htmlFull=R.renderResumenHTML(xFull,L);assert.ok(htmlFull.includes('Delivery pending')&&htmlFull.includes('Delivery pending: 5 kg')&&!htmlFull.includes('Buy ~'));
 assert.ok(partial.id);
});
test('integration: low resale stock recommends purchasing, never fictitious manufacturing',()=>{
 const r=runner(),p=r.run('product',{name:'Resold'});r.run('resale',{productId:p.id,qty:2,payment:10});r.run('sell',{productId:p.id,qty:2,payment:30,minutes:0});
 const x=model(r.state);assert.equal(x.card1.code,'P1_BUY_RESALE');assert.equal(x.card4.makeNext[0].materialStatus,'resale');assert.equal(x.card2.avgHourlyCents,null);assert.equal(x.card2.timeState,'zero_recorded');assert.equal(x.card2.netCents,2000);
});
test('integration: sale edits and removal refresh all summary totals without counting cancelled stock',()=>{
 const r=runner(),p=r.run('product',{name:'Resold'}),b=r.run('resale',{productId:p.id,qty:5,payment:25}),sale=r.run('sell',{productId:p.id,qty:2,payment:20,minutes:10});
 r.run('editSale',{id:sale.id,productId:p.id,qty:2,payment:30,minutes:10});assert.equal(model(r.state).card2.netCents,2000);
 r.run('cancelSale',{id:sale.id});assert.equal(model(r.state).card2.empty,true);assert.equal(model(r.state).readyUnitsTotal,5);
 r.run('cancelProduction',{id:b.id});assert.equal(model(r.state).readyUnitsTotal,0);assert.equal(model(r.state).cashCents,0);
});
test('integration: old resale purchases do not extend the material-consumption observation window',()=>{
 const r=runner(),old=r.run('product',{name:'Bought'});r.run('resale',{productId:old.id,qty:10,payment:10},30);
 const p=r.run('product',{name:'Made'}),buy=r.run('purchase',{name:'Wax',qty:4,unit:'kg',payment:4},3);r.run('produce',{productId:p.id,qty:10,minutes:10,materials:[{materialId:buy.materialId,qty:3}]},2);
 const wax=model(r.state).card4.buyNext[0];assert.equal(wax.daysLeft,null,'not enough production history for a velocity estimate');
});
test('integration: every local script and stylesheet URL exactly matches the offline precache',()=>{
 const fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'../task-based');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const app=sw.match(/const APP = (\[[^;]+\]);/)[1],cached=vmList(app);
 for(const match of html.matchAll(/<(?:script\b[^>]*src|link\b[^>]*href)="([^"]+)"/g)){
  const url=match[1];assert.ok(cached.includes('./'+url),url+' must be cached under its exact URL');
 }
 function vmList(a){return require('node:vm').runInNewContext(a);}
});
test('summary clarity: paid expenses join purchases, while earnings and return per hour stay unchanged',()=>{
 const r=runner(),p=r.run('product',{name:'Resold'});r.run('resale',{productId:p.id,qty:10,payment:100});r.run('sell',{productId:p.id,qty:2,payment:40,minutes:20});
 const before=model(r.state);r.run('expense',{name:'Rent',payment:30,paidDate:'2026-12-02'});
 const x=model(r.state);assert.equal(x.card2.purchaseOutCents,10000);assert.equal(x.card2.expenseOutCents,13000);assert.equal(x.card2.otherExpensesCents,3000);assert.equal(x.card2.netCents,before.card2.netCents);assert.equal(x.card2.avgHourlyCents,before.card2.avgHourlyCents);assert.equal(x.card2.expenseBarPct,100);
});
test('summary clarity: outflows appear with no sales; dates, removals and unconfirmed reminders are respected',()=>{
 const r=runner();r.run('purchase',{name:'Unpaid wax',unit:'kg',qty:1,payment:100,paid:false,received:false});
 r.run('expense',{name:'Older rent',payment:50,paidDate:'2026-11-15'});const removed=r.run('expense',{name:'Mistake',payment:90,paidDate:'2026-12-02'});r.run('cancelExpense',{id:removed.id});r.run('expense',{name:'Transport',payment:20,paidDate:'2026-12-02'});r.run('recurring',{name:'Not paid yet',payment:999,startDate:'2026-11-01'});
 const week=model(r.state),month=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:30});assert.equal(week.card2.empty,true);assert.equal(week.card2.expenseOutCents,2000);assert.equal(week.card2.salesInCents,0);assert.equal(month.card2.expenseOutCents,7000);
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});const html=R.renderResumenHTML(week,L);assert.ok(html.includes('Expenses')&&html.includes('$20.00'));assert.ok(html.includes('Last 7 days')&&html.includes('Last 30 days'));assert.ok(!html.includes('This week')&&!html.includes('This month'));
});
test('summary clarity: period cash movements are separate from product-cost performance and help remains accessible',()=>{
 const r=runner(),p=r.run('product',{name:'Made'});r.run('produce',{productId:p.id,qty:2,minutes:60,noMaterials:true,materials:[]});r.run('sell',{productId:p.id,qty:1,payment:20,minutes:0});
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});const html=R.renderResumenHTML(model(r.state),L);assert.ok(html.includes('Cash and sales'));assert.ok(html.includes('Recorded cash change'));assert.ok(html.includes('Only production with recorded time above zero is included.'));assert.ok(html.includes('Recorded money in and out'));assert.ok(html.includes('data-resumen-help'));assert.ok(html.includes('Return per production hour'));assert.ok(!html.includes('Your pay/h'));
});
test('compat fix: non-causal negative cash copy in EN & ES',()=>{
 const r=runner(),p=r.run('product',{name:'Candle'}),buy=r.run('purchase',{name:'Wax',unit:'kg',qty:2,payment:20},10);
 r.run('produce',{productId:p.id,qty:10,minutes:60,materials:[{materialId:buy.materialId,qty:1.5}]},9);
 r.run('sell',{productId:p.id,qty:1,payment:25,minutes:0},1);
 r.run('expense',{name:'Rent',payment:500,paidDate:'2026-12-02'});
 // Wax left = 0.5 kg -> burn ~0.167/d -> 3 daysLeft <= 3 (red) -> wait, make it amber (daysLeft ~4.5) so P2 fires instead of P1_BUY_NOW
 const r2=runner(),p2=r2.run('product',{name:'Candle'}),b2=r2.run('purchase',{name:'Wax',unit:'kg',qty:2.5,payment:100},10);
 r2.run('produce',{productId:p2.id,qty:10,minutes:60,materials:[{materialId:b2.materialId,qty:1.5}]},9);
 r2.run('sell',{productId:p2.id,qty:1,payment:25,minutes:0},1);
 r2.run('expense',{name:'Rent',payment:500,paidDate:'2026-12-02'});
 const x=model(r2.state);assert.equal(x.card1.code,'P2_NEGATIVE_CASH_TIED_UP');
 const L=require('../task-based/i18n.js');
 L.setLanguage('en',{getItem(){},setItem(){}});const en=R.renderResumenHTML(x,L);
 assert.ok(en.includes('Your recorded balance is negative')&&en.includes('You also have')&&!en.includes('because you have'));
 L.setLanguage('es',{getItem(){},setItem(){}});const es=R.renderResumenHTML(x,L);
 assert.ok(es.includes('Tu saldo registrado es negativo')&&es.includes('También tienes')&&!es.includes('porque tienes'));
});
test('compat fix: unified local calendar-day 7d/30d boundaries align sales, purchases, resale and expenses',()=>{
 const now=new Date(2026,11,2,18,0,0).getTime(); // 2026-12-02 18:00 local -> 7d = [2026-11-26 .. 2026-12-02]
 const r=runner(),p=r.run('product',{name:'Candle'});
 const pResale=r.run('product',{name:'Resold'});
 const mkLocal=(y,m,d,h)=>new Date(y,m-1,d,h,0,0).toISOString();
 // Day today-6 (2026-11-26): morning sale, morning resale, expense paidDate, settled purchase paidAt -> ALL in 7d
 const b=r.run('produce',{productId:p.id,qty:10,minutes:60,noMaterials:true,materials:[]});b.createdAt=mkLocal(2026,11,20,9);
 const sEdge=r.run('sell',{productId:p.id,qty:1,payment:30,minutes:0});sEdge.createdAt=mkLocal(2026,11,26,8);
 const sPrior=r.run('sell',{productId:p.id,qty:1,payment:20,minutes:0});sPrior.createdAt=mkLocal(2026,11,25,22);
 const resEdge=r.run('resale',{productId:pResale.id,qty:2,payment:12});resEdge.createdAt=mkLocal(2026,11,26,7);
 const buy=r.run('purchase',{name:'Wax',unit:'kg',qty:1,payment:15,paid:false,received:true});buy.createdAt=mkLocal(2026,11,10,9);
 r.run('payPurchase',{id:buy.id,date:'2026-11-26'});
 r.run('expense',{name:'Edge rent',payment:25,paidDate:'2026-11-26'});
 r.run('expense',{name:'Prior rent',payment:40,paidDate:'2026-11-25'});
 const w7=R.computeResumenModel(r.state,C,{nowMs:now,periodDays:7});
 assert.equal(w7.card2.salesInCents,3000,'today-6 sale included in 7d');
 assert.equal(w7.card2.priorNetCents,2000,'today-7 sale belongs to prior 7d');
 assert.equal(w7.card2.purchaseOutCents,2700,'today-6 resale ($12) + settled purchase ($15) included in 7d');
 assert.equal(w7.card2.otherExpensesCents,2500,'today-6 expense ($25) included in 7d, today-7 ($40) excluded');
 const w30=R.computeResumenModel(r.state,C,{nowMs:now,periodDays:30});
 assert.equal(w30.card2.salesInCents,5000);assert.equal(w30.card2.otherExpensesCents,6500);
});
test('compat fix: synced Card 1 copy (P4_NO_SALES_7D, P1_LOSS_SALE, P4_TOP_RESALE)',()=>{
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 // P4_NO_SALES_7D -> references 30 days or All time, never This month
 const r1=runner(),p1=r1.run('product',{name:'Seasonal'});r1.run('produce',{productId:p1.id,qty:10,minutes:60,noMaterials:true,materials:[]},20);r1.run('sell',{productId:p1.id,qty:1,payment:20,minutes:0},15);
 const h1=R.renderResumenHTML(model(r1.state),L);assert.ok(h1.includes('30 days or All time')&&!h1.includes('This month'));
 // P1_LOSS_SALE on resale -> references product costs, never material costs
 const r2=runner(),p2=r2.run('product',{name:'Resold'});r2.run('resale',{productId:p2.id,qty:5,payment:100});r2.run('sell',{productId:p2.id,qty:1,payment:10,minutes:0});
 const h2=R.renderResumenHTML(model(r2.state),L);assert.ok(h2.includes('product costs')&&!h2.includes('material costs'));
 // P4_TOP_RESALE -> references return per production hour, never best-paying
 const r3=runner(),p3=r3.run('product',{name:'Resold'});r3.run('resale',{productId:p3.id,qty:10,payment:50});r3.run('sell',{productId:p3.id,qty:2,payment:60,minutes:30});
 const h3=R.renderResumenHTML(model(r3.state),L);assert.equal(model(r3.state).card2.avgHourlyCents,null);assert.ok(!h3.includes('best-paying'));
});
test('compat fix: resale-only product with legacy template stays resale (never overwritten to manufacturing)',()=>{
 const r=runner(),p=r.run('product',{name:'Resold'}),m=r.run('purchase',{name:'Wax',unit:'kg',qty:5,payment:20});
 r.run('saveTemplate',{productId:p.id,qty:2,materials:[{materialId:m.materialId,qty:1}]});
 r.run('resale',{productId:p.id,qty:2,payment:10});r.run('sell',{productId:p.id,qty:2,payment:30,minutes:0});
 const x=model(r.state);assert.equal(x.card4.makeNext[0].materialStatus,'resale');assert.equal(x.card1.code,'P1_BUY_RESALE');
});
test('compat fix: pending deliveries with insufficient history do not trigger unsubstantiated duplicate purchases',()=>{
 // Short history: show a pending delivery without claiming quantified coverage.
 const r1=runner(),p1=r1.run('product',{name:'Candle'});
 r1.run('produce',{productId:p1.id,qty:5,minutes:60,noMaterials:true,materials:[]},2);
 r1.run('sell',{productId:p1.id,qty:1,payment:20,minutes:0},1);
 r1.run('purchase',{name:'Wax',unit:'kg',qty:3,payment:30,received:false,paid:true},1);
 const x1=model(r1.state);assert.equal(x1.card4.buyNext[0].pendingCovered,false);assert.equal(x1.card4.buyNext[0].awaitingDelivery,true);assert.equal(x1.card4.buyNext[0].tone,'info');assert.equal(x1.card1.code,'P4_TOP_PRODUCT');
 // A one-unit order is not insufficient merely because the old generic threshold was two.
 const r2=runner(),p2=r2.run('product',{name:'Candle'});
 r2.run('produce',{productId:p2.id,qty:5,minutes:60,noMaterials:true,materials:[]},2);
 r2.run('sell',{productId:p2.id,qty:1,payment:20,minutes:0},1);
 r2.run('purchase',{name:'Wax',unit:'kg',qty:1,payment:10,received:false,paid:true},1);
 const x2=model(r2.state);assert.equal(x2.card4.buyNext[0].pendingCovered,false);assert.equal(x2.card4.buyNext[0].awaitingDelivery,true);assert.equal(x2.card4.buyNext[0].tone,'info');assert.notEqual(x2.card1.code,'P1_BUY_FALLBACK');
});
test('presentation: continuous performance gradient bar on Card 3 replaces blue normal bar and retains amber low-stock badge',()=>{
 const r=runner(),pHigh=r.run('product',{name:'High'}),pMid=r.run('product',{name:'Mid'}),pLow=r.run('product',{name:'Low'});
 r.run('produce',{productId:pHigh.id,qty:5,minutes:60,noMaterials:true,materials:[]},2);
 r.run('produce',{productId:pMid.id,qty:3,minutes:60,noMaterials:true,materials:[]},2); // 1 sold -> 2 ready (amber stock)
 r.run('produce',{productId:pLow.id,qty:10,minutes:120,noMaterials:true,materials:[]},2);
 r.run('sell',{productId:pHigh.id,qty:1,payment:30,minutes:0},1); // $150/h
 r.run('sell',{productId:pMid.id,qty:1,payment:18,minutes:0},1);  // $54/h (near avg)
 r.run('sell',{productId:pLow.id,qty:2,payment:8,minutes:0},1);   // $20/h
 const x=model(r.state),mid=x.card3.top3.find(row=>row.name==='Mid');
 assert.equal(mid.payBarTone,'avg');assert.ok(mid.payBarColor&&mid.payBarColor.startsWith('hsl('));assert.equal(mid.stockTone,'amber');
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 const html=R.renderResumenHTML(x,L);
 assert.ok(html.includes('resumen-bar-avg')&&html.includes(`background:${mid.payBarColor}`)&&!html.includes('resumen-bar-blue')&&html.includes('badge-alerta')&&html.includes('2 ready'));
});
test('presentation: History rename and cumulative Recorded cash balance placement on Home & Summary (above sticky toggle)',()=>{
 const fs=require('node:fs'),path=require('node:path'),root=path.join(__dirname,'../task-based');
 const htmlFile=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const appFile=fs.readFileSync(path.join(root,'app.js'),'utf8');
 assert.ok(!htmlFile.includes('Caja e historial'),'index.html must rename Caja e historial to Historial');
 assert.ok(htmlFile.includes('aria-label="Historial"')&&htmlFile.includes('>Historial</button>'));
 assert.ok(htmlFile.includes('id="home-cash"'),'Home keeps recorded balance card');
 assert.ok(!htmlFile.includes('id="cash-total"'),'History removes duplicate headline balance card');
 assert.ok(!htmlFile.includes('id="recurring-due"')&&htmlFile.includes('id="history-list"')&&htmlFile.includes('id="storage-help"'),'History retains list and backup after due reminders move to Home');
 const homeSection=htmlFile.slice(htmlFile.indexOf('id="view-home"'),htmlFile.indexOf('id="view-inventory"'));
 const extraDialog=htmlFile.slice(htmlFile.indexOf('id="extra-dialog"'),htmlFile.indexOf('id="action-dialog"'));
 assert.ok(homeSection.includes('id="home-due"')&&homeSection.includes('id="manage-monthly"'),'Home hosts due reminders and View my monthly expenses button');
 assert.ok(homeSection.indexOf('id="home-cash"')<homeSection.indexOf('id="manage-monthly"')&&homeSection.indexOf('id="manage-monthly"')<homeSection.indexOf('id="offline-status"'),'View my monthly expenses sits between Home summary cards and offline status');
 assert.ok(!extraDialog.includes('id="manage-monthly"'),'Record an expense dialog no longer contains View my monthly expenses button');
 assert.ok(appFile.includes("$('home-due').innerHTML=")&&appFile.includes('id="monthly-due-details"')&&!appFile.includes('recurring-due')&&!appFile.includes("$('manage-monthly').hidden"),'app.js renders collapsible due-payments module directly into #home-due and never hides #manage-monthly');
 assert.ok(!appFile.includes("'Caja e historial'"),'app.js page titles use Historial');
 // Summary places cumulative balance card above sticky toggle, invariant across 7d & 30d
 const r=runner(),p=r.run('product',{name:'Candle'});
 r.run('produce',{productId:p.id,qty:5,minutes:60,noMaterials:true,materials:[]},20);
 r.run('sell',{productId:p.id,qty:1,payment:40,minutes:0},15);
 r.run('expense',{name:'Old rent',payment:10,paidDate:'2026-11-15'});
 r.run('sell',{productId:p.id,qty:1,payment:25,minutes:0},1);
 const m7=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:7});
 const m30=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:30});
 assert.equal(m7.cashCents,5500);assert.equal(m30.cashCents,5500);assert.equal(m7.incomingCents,6500);assert.equal(m7.outgoingCents,1000);
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 const out=R.renderResumenHTML(m7,L);
 const i4=out.indexOf('resumen-c4'),iBal=out.indexOf('resumen-balance'),iToggle=out.indexOf('resumen-period-bar'),i2=out.indexOf('resumen-c2');
 assert.ok(iBal===-1&&i4<iToggle&&iToggle<i2,'One cash/sales card must follow the selector');
 assert.ok(out.includes('Recorded cash change')&&out.includes('$25.00'));
 const all=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:'all'});
 assert.ok(R.renderResumenHTML(all,L).includes('Recorded cash balance'));assert.equal(all.card2.cashChangeCents,5500);
});

function pendingProductionFixture({waxPending=10,withWicks=false,wickPending=0}={}) {
 const r=runner(),p=r.run('product',{name:'Small candle'});
 const wax=r.run('purchase',{name:'Wax',qty:1,unit:'kg',payment:10},11);
 const materials=[{materialId:wax.materialId,qty:1}];
 let wick;
 if(withWicks){wick=r.run('purchase',{name:'Wicks',qty:10,unit:'unidades',payment:2},11);materials.push({materialId:wick.materialId,qty:10});}
 r.run('produce',{productId:p.id,qty:10,minutes:60,materials},10);
 r.run('sell',{productId:p.id,qty:10,payment:100,minutes:10},9);
 const order=r.run('purchase',{materialId:wax.materialId,name:'Wax',unit:'kg',qty:waxPending,payment:100,received:false,paid:false});
 if(wickPending)r.run('purchase',{materialId:wick.materialId,name:'Wicks',unit:'unidades',qty:wickPending,payment:2,received:false,paid:false});
 return {r,p,wax,order};
}
test('pending production: covered delivery prevents duplicate purchase advice and remains unavailable until receipt',()=>{
 const {r,p,wax,order}=pendingProductionFixture(),before=JSON.stringify(r.state),x=model(r.state);
 assert.equal(x.card4.buyNext[0].pendingCovered,true);
 assert.equal(x.card4.makeNext[0].materialStatus,'pending');
 assert.equal(x.card1.code,'P1_DELIVERY_PENDING');
 assert.equal(r.state.materials[0].qty,0);
 assert.throws(()=>C.apply(r.state,'produce',{productId:p.id,qty:8,minutes:30,materials:[{materialId:wax.materialId,qty:0.8}]}));
 assert.equal(JSON.stringify(r.state),before,'analytics and failed production must not alter records');
 const L=require('../task-based/i18n.js');
 for(const lang of ['en','es']){
  L.setLanguage(lang,{getItem(){},setItem(){}});
  const html=R.renderResumenHTML(x,L);
  assert.ok(html.includes(lang==='en'?'Confirm receipt in Inventory':'Confirma la recepción en Inventario'));
  assert.ok(!html.includes(lang==='en'?'Buy Wax first':'Compra Wax primero'));
 }
 r.run('receivePurchase',{id:order.id,date:'2026-12-02'});
 const received=model(r.state);assert.equal(received.card4.makeNext[0].materialStatus,'ready');assert.equal(received.card1.code,'P1_MAKE_NOW');
});
test('pending production: partial delivery still identifies uncovered material',()=>{
 const {r}=pendingProductionFixture({waxPending:0.5}),x=model(r.state),missing=x.card4.makeNext[0].missingMaterials[0];
 assert.equal(x.card4.makeNext[0].materialStatus,'missing');assert.equal(missing.uncoveredDeficit,0.3);
 assert.equal(x.card1.code,'P1_BUY_FIRST_TO_MAKE');assert.equal(x.card1.material,'Wax');
});
test('pending production: a covered first material must not mask a second uncovered material',()=>{
 const {r}=pendingProductionFixture({withWicks:true}),x=model(r.state);
 assert.equal(x.card4.makeNext[0].missingMaterials[0].uncoveredDeficit,0);
 assert.equal(x.card4.makeNext[0].materialStatus,'missing');assert.equal(x.card1.code,'P1_BUY_FIRST_TO_MAKE');assert.equal(x.card1.material,'Wicks');
});
test('pending production: all materials must be covered, and cancelled orders do not count',()=>{
 const {r,order}=pendingProductionFixture({withWicks:true,wickPending:10});
 assert.equal(model(r.state).card1.code,'P1_DELIVERY_PENDING');
 r.run('cancelPurchase',{id:order.id});const x=model(r.state);
 assert.equal(x.card4.makeNext[0].materialStatus,'missing');assert.equal(x.card1.material,'Wax');
});

test('short-history pending orders: two kg and small fractional quantities suppress generic buy prompts without adding stock',()=>{
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 for(const pendingQty of [2,0.1]){
  const r=runner(),p=r.run('product',{name:'Candle'});
  r.run('produce',{productId:p.id,qty:10,minutes:60,noMaterials:true,materials:[]},2);
  r.run('sell',{productId:p.id,qty:1,payment:20,minutes:0},1);
  const order=r.run('purchase',{name:'Wax',unit:'kg',qty:pendingQty,payment:20,received:false,paid:false});
  const before=JSON.stringify(r.state),x=model(r.state),material=x.card4.buyNext[0];
  assert.equal(material.qty,0);assert.equal(material.awaitingDelivery,true);assert.equal(material.pendingCovered,false);assert.equal(material.tone,'info');
  assert.notEqual(x.card1.code,'P1_BUY_FALLBACK');assert.equal(JSON.stringify(r.state),before);
  assert.ok(R.renderResumenHTML(x,L).includes('Delivery pending'));
  r.run('cancelPurchase',{id:order.id});assert.equal(model(r.state).card1.code,'P1_BUY_FALLBACK');
 }
});
test('short-history pending orders: concrete production shortage still requires an uncovered purchase',()=>{
 for(const pendingQty of [0.5,1]){
  const r=runner(),p=r.run('product',{name:'Candle'}),wax=r.run('purchase',{name:'Wax',unit:'kg',qty:1,payment:10},2);
  r.run('produce',{productId:p.id,qty:10,minutes:60,materials:[{materialId:wax.materialId,qty:1}]},2);
  r.run('sell',{productId:p.id,qty:10,payment:100,minutes:0},1);
  r.run('purchase',{materialId:wax.materialId,name:'Wax',unit:'kg',qty:pendingQty,payment:10,received:false,paid:false});
  const x=model(r.state);
  assert.equal(x.card4.buyNext[0].awaitingDelivery,true);
  assert.equal(x.card1.code,pendingQty<1?'P1_BUY_FIRST_TO_MAKE':'P1_DELIVERY_PENDING');
  assert.equal(r.state.materials[0].qty,0);
 }
});

test('all time: cash reconciles with Core while earnings, hourly return and ranking include old sales',()=>{
 const r=runner(),made=r.run('product',{name:'Made'}),resold=r.run('product',{name:'Resold'});
 const wax=r.run('purchase',{name:'Wax',qty:2,unit:'kg',payment:20,paid:false},60);
 r.run('produce',{productId:made.id,qty:2,minutes:120,materials:[{materialId:wax.materialId,qty:2}]},55);
 r.run('sell',{productId:made.id,qty:1,payment:50,minutes:0},45);
 r.run('sell',{productId:made.id,qty:1,payment:70,minutes:0},1);
 r.run('payPurchase',{id:wax.id,date:'2026-12-01'});
 r.run('resale',{productId:resold.id,qty:4,payment:40},40);
 r.run('sell',{productId:resold.id,qty:1,payment:10,minutes:30},40);
 r.run('expense',{name:'Old rent',payment:30,paidDate:'2026-11-01'});
 r.run('purchase',{name:'Unpaid pending',qty:2,unit:'kg',payment:999,received:false,paid:false});
 const removed=r.run('expense',{name:'Wrong',payment:100,paidDate:'2026-12-01'});r.run('cancelExpense',{id:removed.id});
 const before=JSON.stringify(r.state),all=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:'all'}),week=model(r.state);
 assert.equal(all.periodDays,'all');assert.equal(all.card2.salesInCents,13000);assert.equal(all.card2.expenseOutCents,9000);
 assert.equal(all.card2.cashChangeCents,4000);assert.equal(all.card2.cashChangeCents,C.totals(r.state).cashCents);
 assert.equal(all.card2.netCents,10000);assert.equal(all.card2.attributedSeconds,7200);assert.equal(all.card2.avgHourlyCents,5000);
 assert.equal(all.card2.priorNetCents,null);assert.equal(all.card2.deltaPct,null);
 assert.equal(all.card3.allRows.length,1);assert.equal(week.card3.allRows.length,1);
 assert.equal(week.card2.cashChangeCents,5000);assert.equal(week.card2.netCents,6000);assert.equal(JSON.stringify(r.state),before);
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});
 const html=R.renderResumenHTML(all,L);assert.ok(html.includes('Recorded cash balance')&&html.includes('$40.00'));
 assert.ok(!html.includes('resumen-balance')&&!html.includes('Money in')&&!html.includes('Money out'));
 assert.ok(html.includes('data-resumen-period="all" aria-pressed="true"'));assert.ok(html.includes('Sales − (purchases + expenses)'));
});
test('all time: expenses without sales produce negative cash without an invented hourly value',()=>{
 const r=runner();r.run('expense',{name:'Rent',payment:30,paidDate:'2026-10-01'});
 const all=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:'all'}),week=model(r.state);
 assert.equal(all.card2.empty,true);assert.equal(all.card2.cashChangeCents,-3000);assert.equal(week.card2.cashChangeCents,0);
 for(const lang of ['en','es']){const L=require('../task-based/i18n.js');L.setLanguage(lang,{getItem(){},setItem(){}});
 const html=R.renderResumenHTML(all,L);assert.ok(html.includes('-$30.00'));assert.ok(!html.includes('undefined')&&!html.includes('NaN'));assert.ok(!html.includes('data-resumen-help'));}
});
test('all time: older unknown time is excluded without affecting complete recent sales',()=>{
 const r=runner(),old=r.run('product',{name:'Old'}),recent=r.run('product',{name:'Recent'});
 r.run('produce',{productId:old.id,qty:1,materials:[],noMaterials:true,timeKnown:false},50);
 r.run('sell',{productId:old.id,qty:1,payment:10,minutes:0},45);
 r.run('produce',{productId:recent.id,qty:1,materials:[],noMaterials:true,minutes:60},2);
 r.run('sell',{productId:recent.id,qty:1,payment:20,minutes:0},1);
 const all=R.computeResumenModel(r.state,C,{nowMs:NOW,periodDays:'all'});
 assert.equal(all.card2.timeState,'partial');assert.equal(all.card2.avgHourlyCents,2000);assert.equal(model(r.state).card2.avgHourlyCents,2000);
});
