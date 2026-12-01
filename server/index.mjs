import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {database} from './db.mjs';
import {makeApi} from './api.mjs';
import {sqlStore} from './sql-store.mjs';
import {cloudbaseStore} from './cloudbase-store.mjs';

const root=fileURLToPath(new URL('../dist/',import.meta.url)).replace(/[\\/]$/,'');
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.txt':'text/plain; charset=utf-8'};

export async function createApp({db,store=db&&sqlStore(db),staticDirectory=root,apiPrefix='',...options}) {
  if(apiPrefix && !/^\/(?:[\w-]+\/)*[\w-]+$/.test(apiPrefix)) throw Error('Invalid API_PREFIX');
  const api=makeApi(store,options);
  const app=createServer(async(req,res)=>{
    res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    try {
      const url=new URL(req.url,'http://localhost');
      if(apiPrefix && url.pathname.startsWith(apiPrefix+'/api/')) {
        url.pathname=url.pathname.slice(apiPrefix.length);
        return await api(req,res,url);
      }
      if(url.pathname.startsWith('/api/')) return await api(req,res,url);
      if(req.method!=='GET'&&req.method!=='HEAD') {res.writeHead(405);return res.end();}
      const name=decodeURIComponent(url.pathname);
      const location=resolve(staticDirectory,'.'+(name==='/'?'/index.html':name));
      if(!location.startsWith(staticDirectory+sep)) {res.writeHead(404);return res.end();}
      const size=await stat(location).catch(()=>null);
      if(!size?.isFile() || !types[extname(location)]) {res.writeHead(404);return res.end('Not found');}
      res.writeHead(200,{'Content-Type':types[extname(location)],'Content-Length':size.size,'Cache-Control':'no-cache'});
      if(req.method==='HEAD') return res.end();
      createReadStream(location).on('error',()=>res.destroy()).pipe(res);
    } catch(error) {
      if(!res.headersSent) res.writeHead(500);
      res.end('Server error');
    }
  });
  app.requestTimeout=18000;
  app.headersTimeout=12000;
  return app;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  let db,store;
  if(process.env.STORAGE_BACKEND==='cloudbase') {
    const env=process.env.CLOUDBASE_ENV_ID||process.env.TCB_ENV, accessKey=process.env.CLOUDBASE_APIKEY;
    if(!env||!accessKey)throw Error('CloudBase environment ID and server API key are required');
    const {default:sdk}=await import('@cloudbase/node-sdk');
    store=cloudbaseStore(sdk.init({env,accessKey,timeout:6000}).database());
  } else {
    if(process.env.NODE_ENV==='production'&&!process.env.DATABASE_URL)throw Error('DATABASE_URL is required for the PostgreSQL deployment');
    db=await database({url:process.env.DATABASE_URL,filename:process.env.SQLITE_PATH});
  }
  const app=await createApp({db,store,origins:(process.env.CORS_ORIGINS||'').split(',').map(v=>v.trim()).filter(Boolean),
    adminToken:process.env.ADMIN_TOKEN,trustProxy:process.env.TRUST_PROXY==='1',apiPrefix:process.env.API_PREFIX});
  const host=process.env.HOST||'127.0.0.1',port=Number(process.env.PORT||4173);
  app.listen(port,host,()=>console.log('Skillet Butter · http://'+host+':'+port));
  for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>app.close(()=>db?.close()));
}

