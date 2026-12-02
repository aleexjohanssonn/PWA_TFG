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
 assert.equal(x.card2.netCents,3600);assert.equal(x.card2.netCents,expected.netCents);assert.equal(x.card2.avgHourlyCents,7200);assert.equal(x.card2.attributedSeconds,1800);
 assert.equal(x.card2.purchaseOutCents,12000);assert.equal(x.cashCents,-9000);assert.equal(x.card3.allRows.reduce((n,x)=>n+x.netCents,0),x.card2.netCents);assert.equal(JSON.stringify(r.state),before);
});
test('integration: settled older order belongs to its payment date; unpaid cost is not zero',()=>{
 const r=runner(),buy=r.run('purchase',{name:'Wax',unit:'kg',qty:2,payment:80,paid:false,received:false},20);
 r.run('receivePurchase',{id:buy.id,date:'2026-12-01'});r.run('payPurchase',{id:buy.id,date:'2026-12-02'});
 const p=r.run('product',{name:'Candle'});r.run('produce',{productId:p.id,qty:2,minutes:60,materials:[{materialId:buy.materialId,qty:2}]});r.run('sell',{productId:p.id,qty:1,payment:50,minutes:0});
 const x=model(r.state);assert.equal(x.card2.purchaseOutCents,8000);assert.equal(x.card2.netCents,1000);
});
test('integration: pending order is unavailable; last agreed cost estimates restocking even if unpaid',()=>{
 const r=runner(),p=r.run('product',{name:'Candle'}),buy=r.run('purchase',{name:'Wax',unit:'kg',qty:2,payment:80,paid:false},10);
 r.run('produce',{productId:p.id,qty:2,minutes:60,materials:[{materialId:buy.materialId,qty:2}]},9);
 r.run('sell',{productId:p.id,qty:1,payment:50,minutes:0},8);
 r.run('purchase',{materialId:buy.materialId,name:'Wax',unit:'kg',qty:5,payment:250,paid:false,received:false});
 const x=model(r.state),wax=x.card4.buyNext[0];assert.equal(wax.qty,0);assert.equal(wax.estCostCents,7778);assert.equal(x.cashCents,5000);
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
 const L=require('../task-based/i18n.js');L.setLanguage('en',{getItem(){},setItem(){}});const html=R.renderResumenHTML(model(r.state),L);assert.ok(html.includes('Sales performance'));assert.ok(html.includes('Earnings after product costs'));assert.ok(html.includes('Recorded money in and out'));assert.ok(html.includes('data-resumen-help'));assert.ok(html.includes('Sales return per hour'));assert.ok(!html.includes('Your pay/h'));
});
