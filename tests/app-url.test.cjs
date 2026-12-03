const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
test('public /app/ contains exactly the current task-based PWA assets',()=>{
 const root=path.resolve(__dirname,'..');
 const files=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)).map(p=>e.name+'/'+p):[e.name]).sort();
 const source=path.join(root,'task-based'),target=path.join(root,'app');
 assert.deepEqual(files(target),files(source));
 for(const name of files(source))assert.deepEqual(fs.readFileSync(path.join(target,name)),fs.readFileSync(path.join(source,name)),name);
});
