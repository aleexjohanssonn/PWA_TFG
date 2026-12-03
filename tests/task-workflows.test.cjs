const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../task-based/core.js');
function model() {let state=C.empty();return {get state(){return state;},run(command,input){const r=C.apply(state,command,input);state=r.state;return r.result;}};}
function setup(){const m=model(),p=m.run('product',{name:'Candle'}),buy=m.run('purchase',{name:'Wax',qty:3,unit:'kg',payment:300});return {m,p,materialId:buy.materialId};}
test('partial average excludes unknown production earnings and time',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:1,minutes:60,timeKnown:true,materials:[],noMaterials:true});
 const sale=m.run('sell',{productId:p.id,qty:1,payment:100,minutes:0,timeKnown:true});
 assert.equal(C.saleTotals(sale,m.state).hourlyCents,10000);
 m.run('produce',{productId:p.id,qty:1,minutes:'',timeKnown:false,materials:[],noMaterials:true});
 const second=m.run('sell',{productId:p.id,qty:1,payment:100,minutes:0,timeKnown:true});
 assert.equal(C.saleTotals(second,m.state).hourlyCents,null);assert.equal(C.hourlySummary(m.state).hourlyCents,10000);assert.equal(C.hourlySummary(m.state).incomplete,1);
});
test('legacy unknown selling time does not affect production hourly',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:1,minutes:60,timeKnown:true,materials:[],noMaterials:true});
 const sale=m.run('sell',{productId:p.id,qty:1,payment:100,minutes:'',timeKnown:false});assert.equal(C.saleTotals(sale,m.state).timeComplete,true);
 m.run('editSale',{id:sale.id,productId:p.id,qty:1,payment:100,minutes:0,timeKnown:true});assert.equal(C.hourlySummary(m.state).hourlyCents,10000);
});
test('explicit zero production is complete; zero denominator still has no hourly value',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:2,minutes:0,timeKnown:true,materials:[],noMaterials:true});
 const a=m.run('sell',{productId:p.id,qty:1,payment:100,minutes:60,timeKnown:true});assert.equal(C.saleTotals(a,m.state).hourlyCents,null);
 const b=m.run('sell',{productId:p.id,qty:1,payment:100,minutes:0,timeKnown:true});assert.equal(C.saleTotals(b,m.state).timeComplete,true);assert.equal(C.saleTotals(b,m.state).hourlyCents,null);
});
test('correcting production time updates all related sales and preserves cash, quantities and costs',()=>{
 const {m,p,materialId}=setup();const batch=m.run('produce',{productId:p.id,qty:3,minutes:'',timeKnown:false,materials:[{materialId,qty:3}]});
 const sale=m.run('sell',{productId:p.id,qty:1,payment:150,minutes:0,timeKnown:true});const before=C.totals(m.state);
 m.run('editProduction',{id:batch.id,productId:p.id,qty:3,minutes:180,timeKnown:true,materials:[{materialId,qty:3}]});
 assert.equal(C.hourlySummary(m.state).hourlyCents,5000);assert.equal(C.stock(m.state,p.id),2);assert.deepEqual(C.totals(m.state),before);assert.equal(C.saleTotals(m.state.sales[0],m.state).costCents,10000);
 m.run('editProduction',{id:batch.id,productId:p.id,qty:3,minutes:0,timeKnown:false,materials:[{materialId,qty:3}]});assert.equal(C.hourlySummary(m.state).incomplete,1);assert.equal(m.state.sales[0].id,sale.id);
});
test('legacy zero production stays unknown and legacy positive time remains usable without rewriting state',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:1,minutes:0,materials:[],noMaterials:true});m.run('sell',{productId:p.id,qty:1,payment:10,minutes:10});
 const old=JSON.parse(JSON.stringify(m.state));for(const b of old.batches)delete b.timeKnown;for(const s of old.sales){delete s.timeKnown;for(const a of s.allocations)delete a.productionTimeKnown;}
 const before=JSON.stringify(old);C.validate(old);assert.equal(C.hourlySummary(old).incomplete,1);assert.equal(JSON.stringify(old),before);
 old.batches[0].timeSeconds=60;old.sales[0].allocations[0].productionSeconds=60;C.validate(old);assert.equal(C.hourlySummary(old).incomplete,0);
});
test('FIFO crossing unknown and complete production remains incomplete; void sales leave aggregate',()=>{
 const {m,p}=setup();for(const timeKnown of [false,true])m.run('produce',{productId:p.id,qty:1,minutes:60,timeKnown,materials:[],noMaterials:true});
 const s=m.run('sell',{productId:p.id,qty:2,payment:200,minutes:0,timeKnown:true});assert.equal(C.saleTotals(s,m.state).timeComplete,false);m.run('cancelSale',{id:s.id});assert.equal(C.hourlySummary(m.state).incomplete,0);assert.equal(C.hourlySummary(m.state).count,0);
});
test('rounding a small share of known time down to zero does not mark it unknown',()=>{
 const {m,p}=setup();m.run('produce',{productId:p.id,qty:1000,minutes:1,timeKnown:true,materials:[],noMaterials:true});const s=m.run('sell',{productId:p.id,qty:1,payment:1,minutes:1,timeKnown:true});assert.equal(s.allocations[0].productionSeconds,0);assert.equal(C.saleTotals(s,m.state).timeComplete,true);
});
test('buy again reuses material identity and takes changed quantity and payment',()=>{
 const {m,materialId}=setup();const r=m.run('purchase',{materialId,unit:'kg',qty:2,payment:250});assert.equal(r.materialId,materialId);assert.equal(m.state.materials.length,1);assert.equal(m.state.materials[0].qty,5);assert.equal(m.state.materials[0].valueCents,55000);assert.equal(C.totals(m.state).cashCents,-55000);
 const before=JSON.stringify(m.state);assert.throws(()=>m.run('purchase',{materialId:'missing',unit:'kg',qty:1,payment:2}));assert.equal(JSON.stringify(m.state),before);
});
test('saving and scaling a recipe does not consume materials, create production or change cash',()=>{
 const {m,p,materialId}=setup();const before={cash:C.totals(m.state),material:JSON.stringify(m.state.materials)};
 m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId,qty:1}]});assert.deepEqual(C.templateMaterials(m.state,p.id,30),[{materialId,qty:3}]);assert.deepEqual(C.templateMaterials(m.state,p.id,5),[{materialId,qty:0.5}]);assert.equal(m.state.batches.length,0);assert.deepEqual(C.totals(m.state),before.cash);assert.equal(JSON.stringify(m.state.materials),before.material);
});
test('recipe quantities remain editable and changing recipe never rewrites old production or sales',()=>{
 const {m,p,materialId}=setup();m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId,qty:1}]});const rows=C.templateMaterials(m.state,p.id,10);rows[0].qty=0.8;
 m.run('produce',{productId:p.id,qty:10,minutes:60,timeKnown:true,materials:rows});m.run('sell',{productId:p.id,qty:1,minutes:0,timeKnown:true,payment:20});const before=JSON.stringify({b:m.state.batches,s:m.state.sales,m:m.state.materials});m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId,qty:2}]});assert.equal(JSON.stringify({b:m.state.batches,s:m.state.sales,m:m.state.materials}),before);assert.equal(m.state.batches[0].consumptions[0].qty,0.8);
});
test('recipe with insufficient stock can be saved, but production is rejected atomically',()=>{
 const {m,p,materialId}=setup();m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId,qty:4}]});const before=JSON.stringify(m.state);assert.throws(()=>m.run('produce',{productId:p.id,qty:10,minutes:60,timeKnown:true,materials:C.templateMaterials(m.state,p.id,10)}),/suficiente/);assert.equal(JSON.stringify(m.state),before);
});
test('recipe groups duplicate material rows, validates references and supports explicit no-material products',()=>{
 const {m,p,materialId}=setup();m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId,qty:0.2},{materialId,qty:0.3}]});assert.deepEqual(C.templateMaterials(m.state,p.id,20),[{materialId,qty:1}]);
 const before=JSON.stringify(m.state);assert.throws(()=>m.run('saveTemplate',{productId:p.id,qty:0,materials:[]}));assert.throws(()=>m.run('saveTemplate',{productId:p.id,qty:10,materials:[{materialId:'missing',qty:1}]}));assert.equal(JSON.stringify(m.state),before);
 m.run('saveTemplate',{productId:p.id,qty:10,materials:[],noMaterials:true});assert.deepEqual(C.templateMaterials(m.state,p.id,30),[]);assert.deepEqual(C.validate(JSON.parse(JSON.stringify(m.state))),m.state);
});
