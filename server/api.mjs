import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { replay, VERSION, HZ } from '../public/physics.mjs';

const SESSION_MS=60*60*1000;
const sha = value => createHash('sha256').update(value).digest('hex');
const segments=new Intl.Segmenter('zh',{granularity:'grapheme'});
const stages=['circle','square','heart','total'];
const UUID=/^[0-9a-f-]{36}$/;

class RequestError extends Error {
  constructor(status,message) { super(message);this.status=status; }
}
const fail=(status,message)=>{throw new RequestError(status,message);};

function nickname(value) {
  const normalized=typeof value==='string'?value.normalize('NFC').trim().replace(/ +/g,' '):'';
  if(!normalized || normalized.length>80 || Array.from(segments.segment(normalized)).length>16 ||
    !/^[\p{L}\p{N}\p{M}\p{P}\p{S}\u200d ]+$/u.test(normalized) ||
    !/[\p{L}\p{N}\p{P}\p{S}]/u.test(normalized)) fail(400,'请输入 1–16 个字符的昵称');
  return normalized;
}

async function body(req, max=102400) {
  if(!/^application\/json\b/i.test(req.headers['content-type']||'')) fail(415,'需要 JSON 请求');
  if(Number(req.headers['content-length'])>max) {req.resume();fail(413,'请求内容过长');}
  const pieces=[];
  let length=0;
  for await(const piece of req) {
    length+=piece.length;
    if(length<=max) pieces.push(piece);
  }
  if(length>max) fail(413,'请求内容过长');
  try {
    const result=JSON.parse(Buffer.concat(pieces).toString());
    if(!result || typeof result!=='object' || Array.isArray(result)) throw Error();
    return result;
  } catch {fail(400,'请求格式无效');}
}

function authHeader(req) {
  return /^Bearer ([A-Za-z0-9_-]{32,160})$/.exec(req.headers.authorization||'')?.[1];
}

async function getPlayer(store,req,optional=false) {
  const token=authHeader(req);
  const player=token && await store.player(sha(token));
  if(!player && !optional) fail(401,'身份已失效，请重新选择玩家');
  return player||null;
}

async function limit(store,key,max,seconds,now) {
  const period=Math.floor(now/(seconds*1000))*seconds;
  if(await store.hitLimit(key,period)>max) fail(429,'操作过于频繁，稍后再试');
}

async function personal(store,id) {
  return Object.fromEntries(await Promise.all(stages.map(async (name,i)=>[
    name, (await store.rank(i,id)) ?? null,
  ])));
}

export function makeApi(store,{origins=[],adminToken,trustProxy=false,now=Date.now} = {}) {
  const adminHash=adminToken && adminToken.length>=32 ? Buffer.from(sha(adminToken),'hex') : null;
  let lastCleanup=0;
  return async (req,res,url) => {
    const send=(status,data)=>{
      res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
      res.end(JSON.stringify(data));
    };
    const origin=req.headers.origin;
    if(origin) {
      const hostOrigin=(req.socket.encrypted?'https:':'http:')+'//'+req.headers.host;
      if(origins.includes(origin) || (!origins.length && origin===hostOrigin)) {
        res.setHeader('Access-Control-Allow-Origin',origin);
        res.setHeader('Vary','Origin');
      } else return send(403,{error:'此网站来源未获授权'});
    }
    if(req.method==='OPTIONS') {
      res.writeHead(204,{'Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'});
      return res.end();
    }
    const pathname=url.pathname.replace(/\/+$/,'');
    const method=req.method;
    const time=now();
    const forwarded=req.headers['x-forwarded-for'];
    const ip=(trustProxy&&typeof forwarded==='string'?forwarded.split(',')[0].trim():req.socket.remoteAddress)||'unknown';
    const ipKey=sha(ip).slice(0,32);
    try {
      if(pathname==='/api/health' && method==='GET') {
        await store.ready();
        return send(200,{ok:true,version:VERSION});
      }
      if(time-lastCleanup>3600000) {
        lastCleanup=time;
        await store.cleanup(time);
      }
      await limit(store,'http:'+ipKey,350,60,time);
      if(method==='GET' && pathname==='/api/home') {
        return send(200,await store.stats());
      }
      if(pathname==='/api/players' && method==='POST') {
        await limit(store,'register:'+ipKey,20,3600,time);
        const data=await body(req,2048);
        const token=randomBytes(32).toString('base64url');
        const player={id:randomUUID(),nickname:nickname(data.nickname)};
        await store.register(player,sha(token),time);
        return send(201,{player,token});
      }
      if(pathname==='/api/me' && (method==='PATCH'||method==='GET')) {
        const player=await getPlayer(store,req);
        if(method==='PATCH') {
          await limit(store,'rename:'+player.id,12,3600,time);
          player.nickname=nickname((await body(req,2048)).nickname);
          await store.rename(player.id,player.nickname);
        }
        return send(200,{player,bests:await personal(store,player.id)});
      }
      if(pathname==='/api/rankings' && method==='GET') {
        const board=url.searchParams.get('board')||'total', stage=stages.indexOf(board);
        const inputPage=Number(url.searchParams.get('page')||1);
        if(stage<0 || !Number.isInteger(inputPage) || inputPage<1 || inputPage>100000) fail(400,'排行榜参数无效');
        const player=await getPlayer(store,req,true);
        return send(200,{board,...await store.rankings(stage,inputPage,player?.id)});
      }
      if(pathname==='/api/runs' && method==='POST') {
        const player=await getPlayer(store,req);
        await limit(store,'runs:'+player.id,18,600,time);
        if((await body(req,2048)).version!==VERSION) fail(409,'请刷新页面以更新挑战规则');
        const id=randomUUID();
        await store.newRun(id,player.id,time);
        return send(201,{id});
      }
      const action=/^\/api\/runs\/([0-9a-f-]{36})\/(start|finish|abort)$/.exec(pathname);
      if(action && method==='POST') {
        const player=await getPlayer(store,req);
        await limit(store,'stages:'+player.id,90,600,time);
        const [,id,verb]=action;
        const data=await body(req,verb==='finish'?500000:2048);
        if(verb!=='abort' && (!Number.isInteger(data.stage)||data.stage<0||data.stage>2||data.version!==VERSION)) fail(409,'关卡参数无效，请刷新页面');
        const received=now();
        const result=await store.transactRun({id,playerId:player.id,finishing:verb==='finish',time:received},async tx=>{
          if(!tx)fail(404,'挑战不存在');
          const {run}=tx;
          if(verb==='abort') {
            if(run.next_stage<3)await tx.patch({invalid:1});
            return {ok:true};
          }
          if(verb==='finish' && data.stage<run.next_stage) {
            const existing=await tx.score(data.stage);
            if(existing && !existing.removed) return {...existing,duplicate:true};
          }
          if(run.invalid || received-run.created_at>SESSION_MS) fail(409,'这次挑战已结束，请重新开始');
          if(data.stage!==run.next_stage) fail(409,'请按关卡顺序完成挑战');
          if(verb==='start') {
            if(run.started_at===null)await tx.patch({started_at:received});
            return {ok:true};
          }
          if(run.started_at===null) fail(409,'关卡尚未开始');
          const elapsed=received-run.started_at;
          if(elapsed<1500||elapsed>370000) fail(422,'操作时间范围异常，请重新挑战');
          const ticks=replay(data.stage,data.controls);
          if(!ticks) fail(422,'回放未能覆盖完整锅底');
          const simulated=ticks*1000/HZ;
          if(simulated<1500 || simulated>elapsed+650 || elapsed-simulated>8000) fail(422,'操作记录与服务端计时不符');
          const centis=Math.round(Math.max(simulated,elapsed-250)/10);
          const record=await tx.saveScore(data.stage,centis);
          await tx.patch({next_stage:run.next_stage+1,started_at:null});
          let totalRecord=false;
          if(data.stage===2) {
            const first=await tx.score(0),second=await tx.score(1);
            if(first&&!first.removed&&second&&!second.removed)totalRecord=await tx.saveScore(3,first.centis+second.centis+centis);
          }
          return {centis,record,totalRecord};
        });
        return send(200,result);
      }
      const summary=/^\/api\/runs\/([0-9a-f-]{36})$/.exec(pathname);
      if(summary && method==='GET') {
        const player=await getPlayer(store,req);
        const [ ,id]=summary;
        const scores=await store.runScores(id,player.id);
        if(!scores.length) fail(404,'这次挑战暂无成绩');
        return send(200,{player,scores,bests:await personal(store,player.id)});
      }
      if(pathname.startsWith('/api/admin/')) {
        await limit(store,'admin:'+ipKey,45,60,time);
        const token=authHeader(req);
        if(!adminHash) fail(503,'后台管理尚未启用');
        if(!token || !timingSafeEqual(adminHash,Buffer.from(sha(token),'hex'))) fail(401,'管理员凭证无效');
        const page=Number(url.searchParams.get('page')||1);
        if(!Number.isInteger(page)||page<1||page>100000) fail(400,'页码无效');
        if(pathname==='/api/admin/players' && method==='GET') {
          const query=(url.searchParams.get('q')||'').slice(0,80);
          return send(200,await store.listPlayers(page,query));
        }
        if(pathname==='/api/admin/scores' && method==='GET') {
          return send(200,await store.listScores(page));
        }
        if(pathname==='/api/admin/moderate' && method==='POST') {
          const {operation,id,stage}=await body(req,2048);
          if(!UUID.test(id||'') || !['nickname','score'].includes(operation)) fail(400,'管理参数无效');
          if(operation==='score'&&![0,1,2,3].includes(stage))fail(400,'成绩类型无效');
          if(!await store.moderate({operation,id,stage,time,logId:randomUUID()}))fail(404,operation==='score'?'成绩不存在':'玩家不存在');
          return send(200,{ok:true});
        }
        if(pathname==='/api/admin/backup' && method==='GET') {
          res.setHeader('Content-Disposition','attachment; filename="skillet-backup.json"');
          return send(200,{version:VERSION,exported:new Date(time).toISOString(),...await store.backup()});
        }
      }
      send(404,{error:'接口不存在'});
    } catch(error) {
      if(!error.status) console.error('API failure:',error.code||error.message);
      send(error.status||500,{error:error.status?error.message:'服务暂时不可用，请稍后再试'});
    }
  };
}

