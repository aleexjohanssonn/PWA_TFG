const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
function fixture(){
 let clock=Date.parse('2026-12-03T10:00:00Z');class Clock extends Date{constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}
 const context=vm.createContext({module:{exports:{}},Date:Clock});vm.runInContext(fs.readFileSync(require.resolve('../task-based/core.js'),'utf8'),context);const C=context.module.exports;
 let state=C.empty();function run(command,input){const out=C.apply(state,command,input);state=out.state;clock+=1000;return out.result;}
 const p=run('product',{name:'Candle'}),buy=run('purchase',{name:'Wax',qty:2,unit:'kg',payment:20}),batch=run('produce',{productId:p.id,qty:10,minutes:60,materials:[{materialId:buy.materialId,qty:1}]}),sale=run('sell',{productId:p.id,qty:3,payment:30,minutes:10});
 return {C,run,p,buy,batch,sale,get state(){return state;}};
}
test('new purchase can be edited after older production used the material, without rewriting historical batches or sales',()=>{
 const f=fixture(),newBuy=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});
 const batches=JSON.stringify(f.state.batches),sales=JSON.stringify(f.state.sales);
 assert.equal(f.C.purchaseHasDependentProduction(f.state,newBuy),false);
 f.run('editPurchase',{id:newBuy.id,qty:2,payment:90});
 assert.equal(f.state.materials[0].qty,3);assert.equal(f.state.materials[0].valueCents,10000);assert.equal(f.C.totals(f.state).cashCents,-8000);
 assert.equal(JSON.stringify(f.state.batches),batches);assert.equal(JSON.stringify(f.state.sales),sales);f.C.validate(f.state);
});
test('new unused purchase can be removed despite older production, restoring only that purchase',()=>{
 const f=fixture(),beforeMat=JSON.stringify(f.state.materials),beforeCash=f.C.totals(f.state).cashCents;
 const b=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});f.run('cancelPurchase',{id:b.id});
 assert.equal(JSON.stringify(f.state.materials),beforeMat);assert.equal(f.C.totals(f.state).cashCents,beforeCash);
});
test('subsequent production still blocks editing and removing its preceding purchase atomically',()=>{
 const f=fixture(),b=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});
 const later=f.run('produce',{productId:f.p.id,qty:5,minutes:30,materials:[{materialId:f.buy.materialId,qty:1}]});const before=JSON.stringify(f.state);
 assert.equal(f.C.purchaseHasDependentProduction(f.state,b),true);
 assert.throws(()=>f.run('editPurchase',{id:b.id,qty:2,payment:40}));assert.throws(()=>f.run('cancelPurchase',{id:b.id}));assert.equal(JSON.stringify(f.state),before);
 f.run('cancelProduction',{id:later.id});f.run('editPurchase',{id:b.id,qty:2,payment:40});f.C.validate(f.state);
});
test('increasing an older production after the new purchase keeps that purchase protected',()=>{
 const f=fixture(),b=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});
 f.run('editProduction',{id:f.batch.id,productId:f.p.id,qty:10,minutes:60,materials:[{materialId:f.buy.materialId,qty:2}]});
 assert.equal(f.C.purchaseHasDependentProduction(f.state,b),true);const before=JSON.stringify(f.state);
 assert.throws(()=>f.run('editPurchase',{id:b.id,qty:2,payment:40}));assert.throws(()=>f.run('cancelPurchase',{id:b.id}));assert.equal(JSON.stringify(f.state),before);
});
test('time-only corrections to older production do not block an otherwise unused new purchase',()=>{
 const f=fixture(),b=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});
 f.run('editProduction',{id:f.batch.id,productId:f.p.id,qty:10,minutes:90,materials:[{materialId:f.buy.materialId,qty:1}]});
 assert.equal(f.C.purchaseHasDependentProduction(f.state,b),false);f.run('editPurchase',{id:b.id,qty:2,payment:40});f.C.validate(f.state);
});
test('material corrections completed before a new purchase do not block it',()=>{
 const f=fixture();f.run('editProduction',{id:f.batch.id,productId:f.p.id,qty:10,minutes:60,materials:[{materialId:f.buy.materialId,qty:1.5}]});
 const b=f.run('purchase',{materialId:f.buy.materialId,name:'Wax',unit:'kg',qty:3,payment:60});
 assert.equal(f.C.purchaseHasDependentProduction(f.state,b),false);f.run('editPurchase',{id:b.id,qty:2,payment:40});f.C.validate(f.state);
});
