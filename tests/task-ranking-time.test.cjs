const {test}=require('node:test'),assert=require('node:assert/strict');const C=require('../task-based/core.js'),R=require('../task-based/resumen.js'),L=require('../task-based/i18n.js');
function fixture(valid=4,unknown=1,zero=1){let s=C.empty();function run(cmd,input){const x=C.apply(s,cmd,input);s=x.state;return x.result;}
 const prices=[100,80,60,40,20,10];
 for(let i=0;i<valid+unknown+zero;i++){const known=i<valid,missing=i>=valid&&i<valid+unknown,name=known?'Rated '+(i+1):missing?'Unknown '+i:'Zero '+i,p=run('product',{name});run('produce',{productId:p.id,qty:1,minutes:known?60:0,timeKnown:!missing,noMaterials:true,materials:[]});run('sell',{productId:p.id,qty:1,payment:known?prices[i]:50,minutes:0});}return s;}
const model=(s,extra={})=>R.computeResumenModel(s,C,{periodDays:'all',...extra});
test('hourly collapsed view keeps true lowest results and hides unknown/zero-time products until View all',()=>{
 const s=fixture(),before=JSON.stringify(s),x=model(s),full=model(s,{expanded:true});
 assert.deepEqual(x.card3.visibleRows.map(r=>r.name),['Rated 1','Rated 2','Rated 3','Rated 4']);assert.equal(x.card3.hiddenCount,2);assert.equal(x.card3.showHairline,true);
 assert.equal(full.card3.visibleRows.length,6);assert.deepEqual(full.card3.visibleRows.slice(-2).map(r=>r.rank),[null,null]);
 for(const lang of ['en','es']){L.setLanguage(lang,{getItem(){},setItem(){}});const card3 = html => html.slice(html.indexOf('class="card resumen-card resumen-c3"'));const html=card3(R.renderResumenHTML(x,L)),expanded=card3(R.renderResumenHTML(full,L));
 assert.ok(!html.includes('Unknown 4')&&!html.includes('Zero 5'));assert.ok(html.includes(lang==='en'?'View all 6 products':'Ver los 6 productos'));
 assert.ok(expanded.indexOf('Rated 4')<expanded.indexOf('Unknown 4'));assert.ok(expanded.includes('data-unranked="true"'));
 assert.ok(!expanded.includes('#5 ')&&!expanded.includes('#6 '));assert.ok(expanded.includes(lang==='en'?'Recorded time: 0 min':'Tiempo registrado: 0 min'));}assert.equal(JSON.stringify(s),before);
});
test('Top 2 and Bottom 2 use calculable results when unranked products follow',()=>{
 const s=fixture(6,1,1),x=model(s),full=model(s,{expanded:true});assert.deepEqual(x.card3.visibleRows.map(r=>r.rank),[1,2,5,6]);assert.deepEqual(x.card3.visibleRows.map(r=>r.hourlyCents),[10000,8000,2000,1000]);assert.equal(full.card3.allRows.at(-1).rank,null);assert.equal(x.card3.hiddenCount,4);assert.deepEqual(x.card3.allRows.map(r=>r.barPct),full.card3.allRows.map(r=>r.barPct));
});
test('Margin and Revenue still rank all products regardless of recorded time',()=>{
 const s=fixture();for(const metric of ['margin','revenue']){const x=model(s,{metric,expanded:true});assert.deepEqual(x.card3.allRows.map(r=>r.rank),[1,2,3,4,5,6]);assert.equal(x.card3.visibleRows.length,6);}
});
test('an entirely unassessable hourly list can still be opened without inventing ranks',()=>{
 const s=fixture(0,1,1),x=model(s);assert.equal(x.card3.visibleRows.length,0);assert.equal(x.card3.hiddenCount,2);const full=model(s,{expanded:true});assert.equal(full.card3.visibleRows.length,2);assert.ok(full.card3.visibleRows.every(r=>r.rank===null));L.setLanguage('en',{getItem(){},setItem(){}});assert.ok(R.renderResumenHTML(x,L).includes('View all 2 products'));
});
