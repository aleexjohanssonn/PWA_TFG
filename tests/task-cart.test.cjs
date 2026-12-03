const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../task-based/core.js');
function model(){let state=C.empty();return {get state(){return state;},run(command,input){const r=C.apply(state,command,input);state=r.state;return r.result;}};}
function setup(){const m=model(),a=m.run('product',{name:'Candle'}),b=m.run('product',{name:'Soap'}),p=m.run('purchase',{name:'Material',qty:20,unit:'kg',payment:200});
 const batchA=m.run('produce',{productId:a.id,qty:10,minutes:100,timeKnown:true,materials:[{materialId:p.materialId,qty:5}]});
 const batchB=m.run('produce',{productId:b.id,qty:10,minutes:50,timeKnown:true,materials:[{materialId:p.materialId,qty:5}]});
 return {m,a,b,materialId:p.materialId,batchA,batchB};}
function input(x,extra={}){return {items:[{productId:x.a.id,qty:3,unitPrice:50},{productId:x.b.id,qty:2,unitPrice:30}],payment:200,minutes:7,timeKnown:true,...extra};}
test('one basket records two products, exact discount shares and shared time only once',()=>{
 const x=setup(),sale=x.m.run('sellCart',input(x));assert.equal(x.m.state.sales.length,1);assert.equal(sale.qty,5);assert.equal(sale.paymentCents,20000);assert.equal(sale.discountCents,1000);assert.equal(sale.subtotalCents,21000);
 assert.deepEqual(sale.items.map(i=>i.paymentCents),[14286,5714]);assert.deepEqual(sale.items.map(i=>i.sellingSeconds),[300,120]);assert.equal(C.stock(x.m.state,x.a.id),7);assert.equal(C.stock(x.m.state,x.b.id),8);
 assert.equal(C.totals(x.m.state).incomingCents,20000);assert.equal(C.saleTotals(sale,x.m.state).costCents,2500);assert.equal(C.saleTotals(sale,x.m.state).seconds,2400);assert.equal(C.hourlySummary(x.m.state).count,1);
 const lines=C.saleLineTotals(sale,x.m.state);assert.equal(lines.reduce((s,l)=>s+l.netCents,0),17500);assert.equal(lines.reduce((s,l)=>s+l.seconds,0),2400);
});
test('failure in second product leaves all quantities, costs, time, cash and IDs unchanged',()=>{
 const x=setup(),before=JSON.stringify(x.m.state),bad=input(x);bad.items[1].qty=11;assert.throws(()=>x.m.run('sellCart',bad));assert.equal(JSON.stringify(x.m.state),before);
});
test('one product can be a basket and price suggestions follow latest active recorded unit price',()=>{
 const x=setup();assert.equal(C.priceSuggestion(x.m.state,x.a.id),null);
 x.m.run('sell',{productId:x.a.id,qty:2,payment:100,minutes:0});assert.equal(C.priceSuggestion(x.m.state,x.a.id),5000);
 const sale=x.m.run('sellCart',{items:[{productId:x.a.id,qty:1,unitPrice:60}],payment:55,minutes:0,timeKnown:true});assert.equal(C.priceSuggestion(x.m.state,x.a.id),6000);
 x.m.run('cancelSale',{id:sale.id});assert.equal(C.priceSuggestion(x.m.state,x.a.id),5000);assert.equal(C.saleLineTotals(x.m.state.sales[0],x.m.state)[0].qty,2);
});
test('cent and second remainders are deterministic and conserved even at large totals',()=>{
 const items=['a','b','c'].map(productId=>({productId,qty:1,unitPrice:0.01}));const q=C.cartQuote(items,0.01,1);assert.deepEqual(q.items.map(i=>i.paymentCents),[1,0,0]);assert.equal(q.items.reduce((s,i)=>s+i.sellingSeconds,0),60);
 const big=C.cartQuote([{productId:'a',qty:1,unitPrice:5000000},{productId:'b',qty:1,unitPrice:4999999.99}],9999999.98,1000000);assert.equal(big.items.reduce((s,i)=>s+i.paymentCents,0),999999998);assert.equal(big.items.reduce((s,i)=>s+i.sellingSeconds,0),60000000);
});
test('invalid baskets and discounts are rejected without any partial write',()=>{
 const x=setup(),before=JSON.stringify(x.m.state);
 const bad=[{items:[]},{items:[{productId:x.a.id,qty:1,unitPrice:0}]},{payment:211},{payment:0},{items:[{productId:x.a.id,qty:1,unitPrice:50},{productId:x.a.id,qty:1,unitPrice:50}]},{items:[{productId:x.a.id,qty:1.5,unitPrice:50}]},{items:[{productId:x.a.id,qty:1,unitPrice:''}]}];
 for(const changes of bad)assert.throws(()=>x.m.run('sellCart',input(x,changes)));assert.equal(JSON.stringify(x.m.state),before);
});
test('price/time-only edit preserves allocations, stable identity and other sales',()=>{
 const x=setup(),sale=x.m.run('sellCart',input(x)),alloc=JSON.stringify(sale.allocations);const other=x.m.run('sell',{productId:x.a.id,qty:1,payment:50,minutes:1});
 x.m.run('purchase',{materialId:x.materialId,unit:'kg',qty:10,payment:900});
 const edited=x.m.run('editCart',{...input(x,{payment:190,minutes:8}),id:sale.id});assert.equal(edited.id,sale.id);assert.equal(edited.createdAt,sale.createdAt);assert.equal(JSON.stringify(edited.allocations),alloc);assert.equal(edited.revisions.length,1);assert.deepEqual(x.m.state.sales[1],other);assert.equal(x.m.state.sales.length,2);
});
test('quantity correction, product removal and addition restore correct stock without rewriting another sale',()=>{
 const x=setup(),sale=x.m.run('sellCart',input(x)),other=x.m.run('sell',{productId:x.a.id,qty:1,payment:50,minutes:0});
 let edited=x.m.run('editCart',{id:sale.id,items:[{productId:x.a.id,qty:2,unitPrice:50}],payment:100,minutes:1,timeKnown:true});assert.equal(C.stock(x.m.state,x.a.id),7);assert.equal(C.stock(x.m.state,x.b.id),10);
 edited=x.m.run('editCart',{id:sale.id,...input(x,{items:[{productId:x.a.id,qty:4,unitPrice:50},{productId:x.b.id,qty:1,unitPrice:30}],payment:220})});assert.equal(C.stock(x.m.state,x.a.id),5);assert.equal(C.stock(x.m.state,x.b.id),9);assert.deepEqual(x.m.state.sales[1],other);C.validate(x.m.state);
});
test('editing cannot consume future production; failed edit leaves revisions and other rows unchanged',()=>{
 const x=setup(),sale=x.m.run('sellCart',input(x));x.m.run('sell',{productId:x.a.id,qty:7,payment:350,minutes:0});x.m.run('produce',{productId:x.a.id,qty:10,minutes:1,materials:[],noMaterials:true});
 const before=JSON.stringify(x.m.state);assert.throws(()=>x.m.run('editCart',{id:sale.id,...input(x,{items:[{productId:x.a.id,qty:4,unitPrice:50}],payment:200})}),/anteriores/);assert.equal(JSON.stringify(x.m.state),before);
});
test('cancelling a basket restores all exact allocations and cash and is idempotently rejected',()=>{
 const x=setup(),before=JSON.stringify(x.m.state.batches),sale=x.m.run('sellCart',input(x));x.m.run('cancelSale',{id:sale.id});assert.equal(JSON.stringify(x.m.state.batches),before);assert.equal(C.totals(x.m.state).incomingCents,0);assert.throws(()=>x.m.run('cancelSale',{id:sale.id}));
});
test('production edits update basket costs and time without changing shared payment distribution',()=>{
 const x=setup(),sale=x.m.run('sellCart',input(x)),payments=sale.items.map(i=>i.paymentCents);
 x.m.run('editProduction',{id:x.batchA.id,productId:x.a.id,qty:10,minutes:120,timeKnown:true,materials:[{materialId:x.materialId,qty:6}]});const after=x.m.state.sales[0];assert.deepEqual(after.items.map(i=>i.paymentCents),payments);assert.equal(after.paymentCents,20000);assert.equal(C.saleTotals(after,x.m.state).costCents,2800);assert.equal(C.saleTotals(after,x.m.state).productionSeconds,2760);C.validate(x.m.state);
});
test('legacy selling time is ignored; unknown production is excluded from basket hourly',()=>{
 const x=setup();let sale=x.m.run('sellCart',input(x,{minutes:'',timeKnown:false}));assert.equal(C.saleTotals(sale,x.m.state).hourlyCents,26250);assert.equal(C.hourlySummary(x.m.state).incomplete,0);
 sale=x.m.run('editCart',{id:sale.id,...input(x,{minutes:0,timeKnown:true})});assert.equal(C.saleTotals(sale,x.m.state).timeComplete,true);
 x.m.run('editProduction',{id:x.batchB.id,productId:x.b.id,qty:10,minutes:'',timeKnown:false,materials:[{materialId:x.materialId,qty:5}]});assert.equal(C.hourlySummary(x.m.state).incomplete,1);
});
test('round trip validates cart data and detects inconsistent lines or allocations',()=>{
 const x=setup();x.m.run('sellCart',input(x));assert.deepEqual(C.validate(JSON.parse(JSON.stringify(x.m.state))),x.m.state);
 for(const corrupt of [s=>s.sales[0].items[0].paymentCents++,s=>s.sales[0].items[0].sellingSeconds++,s=>s.sales[0].items[0].qty++,s=>s.sales[0].discountCents++]) {const state=JSON.parse(JSON.stringify(x.m.state));corrupt(state);assert.throws(()=>C.validate(state));}
});
