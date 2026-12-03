const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../task-based/core.js');
function model(){let state=C.empty();return {get state(){return state;},run(command,input){const r=C.apply(state,command,input);state=r.state;return r.result;}};}
function setup(){const m=model(),p=m.run('product',{name:'Item'});return {m,p};}
test('blank or omitted production time is recorded as known zero without changing other inputs',()=>{
 for(const minutes of ['', '  ', undefined, null]) {const {m,p}=setup();const b=m.run('produce',{productId:p.id,qty:2,minutes,materials:[],noMaterials:true});assert.equal(b.timeSeconds,0);assert.equal(b.timeKnown,true);assert.equal(C.stock(m.state,p.id),2);}
});
test('blank selling time defaults to known zero and production still contributes to hourly calculation',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:1,minutes:60,materials:[],noMaterials:true});const sale=m.run('sell',{productId:p.id,qty:1,minutes:'',payment:100});assert.equal(sale.sellingSeconds,0);assert.equal(sale.timeKnown,true);assert.equal(C.saleTotals(sale,m.state).hourlyCents,10000);
});
test('clearing time on a legacy-sale edit sets zero and keeps identity, payment and allocations',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:2,minutes:60,materials:[],noMaterials:true});const sale=m.run('sell',{productId:p.id,qty:1,minutes:10,payment:100});const before=JSON.stringify(sale.allocations);const edited=m.run('editSale',{id:sale.id,productId:p.id,qty:1,payment:100,minutes:''});assert.equal(edited.sellingSeconds,0);assert.equal(edited.timeKnown,true);assert.equal(JSON.stringify(edited.allocations),before);assert.equal(edited.id,sale.id);
});
test('clearing production time on correction recomputes dependent allocation to known zero',()=>{
 const {m,p}=setup();const b=m.run('produce',{productId:p.id,qty:2,minutes:60,materials:[],noMaterials:true});m.run('sell',{productId:p.id,qty:1,minutes:10,payment:100});m.run('editProduction',{id:b.id,productId:p.id,qty:2,minutes:'',materials:[],noMaterials:true});assert.equal(m.state.batches[0].timeSeconds,0);assert.equal(m.state.batches[0].timeKnown,true);const totals=C.saleTotals(m.state.sales[0],m.state);assert.equal(totals.productionSeconds,0);assert.equal(totals.timeComplete,true);assert.equal(totals.hourlyCents,null);
});
test('basket total defaults to full line sum and blank time to known zero',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:5,minutes:60,materials:[],noMaterials:true});const sale=m.run('sellCart',{items:[{productId:p.id,qty:2,unitPrice:12.5}],minutes:''});assert.equal(sale.paymentCents,2500);assert.equal(sale.discountCents,0);assert.equal(sale.sellingSeconds,0);assert.equal(sale.timeKnown,true);const edited=m.run('editCart',{id:sale.id,items:[{productId:p.id,qty:3,unitPrice:10}],minutes:''});assert.equal(edited.paymentCents,3000);assert.equal(edited.discountCents,0);assert.equal(edited.sellingSeconds,0);assert.equal(C.stock(m.state,p.id),2);
});
test('explicit unrecorded time remains unknown in production, sale and basket',()=>{
 const {m,p}=setup();const b=m.run('produce',{productId:p.id,qty:3,minutes:'',timeKnown:false,materials:[],noMaterials:true});const a=m.run('sell',{productId:p.id,qty:1,payment:10,minutes:'',timeKnown:false}),cart=m.run('sellCart',{items:[{productId:p.id,qty:1,unitPrice:10}],minutes:'',timeKnown:false});assert.equal(b.timeKnown,false);assert.equal(a.timeKnown,false);assert.equal(cart.timeKnown,false);assert.equal(C.hourlySummary(m.state).incomplete,2);
});
test('negative, non-numeric and boolean time are still rejected atomically',()=>{
 const {m,p}=setup(),before=JSON.stringify(m.state);for(const minutes of [-1,'bad',false,true,NaN,Infinity])assert.throws(()=>m.run('produce',{productId:p.id,qty:1,minutes,materials:[],noMaterials:true}));assert.equal(JSON.stringify(m.state),before);
});
