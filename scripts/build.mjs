import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const api = (process.env.PUBLIC_API_URL||'').replace(/\/+$/,'');
if(api && !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/[a-zA-Z0-9_/-]+)?$/.test(api)) {
  throw Error('PUBLIC_API_URL must be an HTTPS endpoint without a query or credentials');
}
await mkdir('dist',{recursive:true});
for(const file of ['index.html','app.css','admin.html','favicon.png']) {
  await cp('public/'+file,'dist/'+file);
}
await build({entryPoints:{app:'public/app.mjs',admin:'public/admin.mjs'},bundle:true,
  outdir:'dist',minify:true,format:'esm',target:['es2020'],define:{__API_URL__:JSON.stringify(api)}});
await writeFile('dist/.nojekyll','');
await writeFile('dist/THREE-LICENSE.txt',await readFile('node_modules/three/LICENSE','utf8'));

