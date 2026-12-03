const {test}=require('node:test'),assert=require('node:assert/strict');
const C=require('../task-based/core.js'),R=require('../task-based/resumen.js'),L=require('../task-based/i18n.js');
function runner(){let s=C.empty();return {get state(){return s;},run(cmd,data){const x=C.apply(s,cmd,data);s=x.state;return x.result;}};}
const summary=s=>R.computeResumenModel(s,C,{periodDays:'all',expanded:true});
test('partial production average excludes unknown and zero-time revenue, including within one FIFO sale',()=>{
 const r=runner(),p=r.run('product',{name:'Mixed time'});
 for(const [minutes,timeKnown] of [[60,true],[0,false],[0,true]])r.run('produce',{productId:p.id,qty:1,minutes,timeKnown,noMaterials:true,materials:[]});
 const sale=r.run('sell',{productId:p.id,qty:3,payment:90,minutes:120,timeKnown:true});
 const before=JSON.stringify(r.state),t=C.saleTotals(sale,r.state),m=summary(r.state);
 assert.equal(t.netCents,9000);assert.equal(t.hourlyNetCents,3000);assert.equal(t.hourlySeconds,3600);assert.equal(t.hourlyQty,1);assert.equal(t.hourlyCents,3000);
 assert.equal(C.hourlySummary(r.state).hourlyCents,3000);assert.equal(m.card2.avgHourlyCents,3000);assert.equal(m.card2.timeState,'partial');assert.equal(m.card3.allRows[0].hourlyCents,3000);
 assert.equal(JSON.stringify(r.state),before);C.validate(r.state);
});
test('resale is absent from Return/h but remains in Margin, Revenue and cash; mixed source receipts use exact cents',()=>{
 const r=runner(),a=r.run('product',{name:'Hybrid'}),b=r.run('product',{name:'Resale only'});
 r.run('produce',{productId:a.id,qty:2,minutes:60,noMaterials:true,materials:[]});r.run('resale',{productId:a.id,qty:1,payment:3});r.run('resale',{productId:b.id,qty:1,payment:5});
 const sale=r.run('sellCart',{items:[{productId:a.id,qty:3,unitPrice:10},{productId:b.id,qty:1,unitPrice:100}],minutes:600});
 const t=C.saleTotals(sale,r.state),before=JSON.stringify(r.state),m=summary(r.state);
 assert.equal(t.netCents,12200);assert.equal(t.hourlyNetCents,2000);assert.equal(t.hourlySeconds,3600);assert.equal(t.hourlyCents,2000);assert.equal(m.card2.avgHourlyCents,2000);
 assert.equal(m.card2.salesInCents,13000);assert.equal(m.cashCents,12200);assert.equal(m.card3.allRows.length,1);assert.equal(m.card3.allRows[0].hourlyCents,2000);
 for(const metric of ['margin','revenue'])assert.equal(R.computeResumenModel(r.state,C,{periodDays:'all',metric}).card3.allRows.length,2);
 assert.equal(JSON.stringify(r.state),before);
});
test('average is time weighted and legacy selling fields never change results or stored data',()=>{
 const r=runner();for(const [name,minutes,payment]of [['A',60,60],['B',180,90]]){
 const p=r.run('product',{name});r.run('produce',{productId:p.id,qty:1,minutes,noMaterials:true,materials:[]});r.run('sell',{productId:p.id,qty:1,payment,minutes:'',timeKnown:false});}
 const before=JSON.stringify(r.state);assert.equal(summary(r.state).card2.avgHourlyCents,3750);assert.equal(C.hourlySummary(r.state).hourlyCents,3750);
 for(const s of r.state.sales)assert.equal(C.saleTotals(s,r.state).timeComplete,true);
 assert.equal(JSON.stringify(r.state),before);C.validate(r.state);
});
test('UI has no sale-time inputs or popup language switches and the production-only explanation is bilingual',()=>{
 const fs=require('node:fs'),path=require('node:path'),dir=path.join(__dirname,'../task-based'),html=fs.readFileSync(path.join(dir,'index.html'),'utf8'),app=fs.readFileSync(path.join(dir,'app.js'),'utf8');
 assert.ok(!html.includes('Tiempo adicional de venta')&&!html.includes('Tiempo de venta de toda la compra'));assert.ok(!app.includes('cloneNode(true)'));assert.ok(!html.includes('Un paso a la vez'));
 assert.ok(html.indexOf('id="offline-status"')>html.indexOf('id="home-cash"'));
 for(const lang of ['en','es']){L.setLanguage(lang,{getItem(){},setItem(){}});assert.ok(L.t('Rendimiento por hora de fabricación').includes(lang==='en'?'production':'fabricación'));}
});

test('expanded known-zero products retain their actual sold quantity rather than zero eligible units',()=>{
 const r=runner(),p=r.run('product',{name:'Known zero'});r.run('produce',{productId:p.id,qty:2,minutes:0,noMaterials:true,materials:[]});r.run('sell',{productId:p.id,qty:1,payment:50});
 L.setLanguage('en',{getItem(){},setItem(){}});const html=R.renderResumenHTML(summary(r.state),L);assert.ok(html.includes('1 units · 0 h total'));assert.ok(!html.includes('0 units · 0 h total'));assert.equal(summary(r.state).card2.avgHourlyCents,null);
});
