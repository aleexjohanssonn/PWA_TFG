// Refresh the public /app/ copy after changing task-based/. No browser records are involved.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
fs.cpSync(path.join(root,'task-based'),path.join(root,'app'),{recursive:true});
