import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { database } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';

const dir=resolve('.test-artifacts/browser');
await mkdir(dir,{recursive:true});
for(const file of ['app.css','favicon.png','admin.html','admin.js']) await cp('dist/'+file,dir+'/'+file);
await writeFile(dir+'/index.html',await readFile('dist/index.html','utf8'));
await build({entryPoints:['test/browser-driver.mjs'],outfile:dir+'/app.js',bundle:true,format:'esm',target:['es2020'],
  define:{__API_URL__:JSON.stringify('')}});
const db=await database({filename:':memory:'});
const adminToken=randomBytes(32).toString('base64url');
const app=await createApp({db,staticDirectory:dir,adminToken});
await writeFile('.test-artifacts/browser-admin-token.txt',adminToken);
app.listen(4189,'127.0.0.1',()=>console.log('Browser QA only: http://127.0.0.1:4189/'));

