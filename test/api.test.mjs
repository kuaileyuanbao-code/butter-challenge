import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../server/index.mjs';
import { database } from '../server/db.mjs';
import { cloudbaseStore } from '../server/cloudbase-store.mjs';
import { memoryCloudBase } from './cloudbase-memory.mjs';
import { replay, sample, outline, createPan, step, butterScale, oilRadius, wallClearance, HZ, VERSION } from '../public/physics.mjs';
import { sweep } from './sweep.mjs';

const paths=[0,1,2].map(kind=>sweep(kind));
const key='test-administrator-token-only-0123456789';
const allowed='https://example.github.io';

async function setup(test,backend) {
  let now=1720000000000;
  const db=backend==='SQLite'?await database({filename:':memory:'}):null;
  const store=db?undefined:cloudbaseStore(memoryCloudBase());
  const app=await createApp({db,store,now:()=>now,adminToken:key,origins:[allowed],apiPrefix:'/butter'});
  await new Promise((resolve,reject)=>app.listen(0,'127.0.0.1',resolve).once('error',reject));
  test.after(async()=>{await new Promise(resolve=>app.close(resolve));await db?.close();});
  async function request(path,{token,data,method=data?'POST':'GET',headers={}}={}) {
    if(token) headers.authorization='Bearer '+token;
    if(data) headers['content-type']='application/json';
    const r=await fetch('http://127.0.0.1:'+app.address().port+'/butter/api'+path,{method,headers,body:data?JSON.stringify(data):undefined});
    return {status:r.status,body:r.status===204?null:await r.json(),headers:r.headers};
  }
  async function player(nick='同名玩家 🧈') {
    const res=await request('/players',{data:{nickname:nick}});
    assert.equal(res.status,201);
    return res.body;
  }
  async function run(token) {
    const res=await request('/runs',{token,data:{version:VERSION}});
    assert.equal(res.status,201);
    return res.body.id;
  }
  function stageOp(id,i,token,op,controls) {
    return request('/runs/'+id+'/'+op,{token,data:{stage:i,version:VERSION,controls}});
  }
  async function finish(id,i,token,lag=0) {
    assert.equal((await stageOp(id,i,token,'start')).status,200);
    now+=Math.ceil(paths[i].pan.ticks*1000/HZ)+lag;
    const result=await stageOp(id,i,token,'finish',paths[i].controls);
    assert.equal(result.status,200,result.body.error);
    now+=4500;
    return result.body;
  }
  return {request,player,run,stageOp,finish,advance:ms=>{now+=ms;}};
}

for(let i=0;i<paths.length;i++) {
  test('pan '+i+' reaches every eligible cell and replays exactly',()=>{
    const {pan,controls}=paths[i];
    assert.equal(pan.count,pan.total);
    assert.equal(replay(i,controls),pan.ticks);
    assert.equal(replay(i,[...controls,[1,0,0]]),null);
    assert.equal(replay(i,[[250,101,0]]),null);
    const edge=createPan(i);
    let seed=456;
    for(let t=0;t<6500;t++) {
      if(t%16===0)seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      step(edge,(seed%201)-100,((seed>>>8)%201)-100);
      assert.ok(sample(outline(i),edge.x,edge.z).distance >= wallClearance(edge)-.0002);
    }
    for(let t=0;t<240;t++)step(edge,0,0);
    assert.equal(edge.vx,0);assert.equal(edge.vz,0);
  });
}

test('melting follows movement, and the minimum trail still covers every pan',()=>{
  const state=createPan(0);
  const startRadius=oilRadius(state);
  for(let t=0;t<HZ*35;t++) step(state,0,0);
  assert.equal(state.travel,0);
  assert.equal(oilRadius(state),startRadius);
  assert.equal(butterScale(state),1);
  for(let i=0;i<3;i++) {
    const {pan}=sweep(i,{travel:24});
    assert.equal(pan.count,pan.total);
    assert.equal(oilRadius(pan),.27);
    assert.equal(butterScale(pan),.52);
  }
});

for(const backend of ['SQLite','CloudBase'])test(backend,async group=>{
await group.test('identity, emoji, rename, integer rank and shared public boards',async t=>{
  const {request,player,run,finish}=await setup(t,backend);
  const a=await player(), b=await player();
  assert.notEqual(a.player.id,b.player.id);
  assert.notEqual(a.token,b.token);
  for(const user of [a,b]) await finish(await run(user.token),0,user.token);
  const rank=(await request('/rankings?board=circle',{token:b.token})).body;
  assert.deepEqual(rank.entries.map(r=>r.rank),[1,2]);
  assert.equal(rank.mine.rank,2);
  assert.deepEqual(rank.entries.map(r=>r.nickname),['同名玩家 🧈','同名玩家 🧈']);
  await request('/me',{method:'PATCH',token:b.token,data:{nickname:'奶油小厨 👩‍🍳'}});
  const next=(await request('/rankings?board=circle')).body;
  assert.equal(next.entries[1].nickname,'奶油小厨 👩‍🍳');
  assert.equal(next.entries[1].centis,rank.mine.centis);
  assert.equal((await request('/players',{data:{nickname:' '}})).status,400);
  assert.equal((await request('/home')).body.challenges,2);
});

await group.test('single-stage records persist on exit; total is exact for a single completed challenge',async t=>{
  const {request,player,run,finish}=await setup(t,backend);
  const {token}=await player();
  const partial=await run(token);
  const a=await finish(partial,0,token);
  await request('/runs/'+partial+'/abort',{token,data:{}});
  assert.equal((await request('/rankings?board=circle')).body.total,1);
  assert.equal((await request('/rankings')).body.total,0);
  const full=await run(token);
  const results=[];
  for(let i=0;i<3;i++)results.push(await finish(full,i,token,1100));
  assert.equal(results[0].record,false);
  assert.equal(results[2].totalRecord,true);
  const report=(await request('/runs/'+full,{token})).body;
  assert.equal(report.scores[3].centis,results.reduce((sum,item)=>sum+item.centis,0));
  assert.equal(report.bests.circle.centis,a.centis);
  assert.equal(report.bests.total.centis,report.scores[3].centis);
  assert.equal((await request('/home')).body.fastest,report.scores[3].centis);
});

await group.test('correct owner and stage, time comparison, elapsed gaps, and idempotent race',async t=>{
  const {request,player,run,stageOp,advance}=await setup(t,backend);
  const a=await player(),b=await player();
  const id=await run(a.token);
  assert.equal((await stageOp(id,0,b.token,'start')).status,404);
  assert.equal((await stageOp(id,1,a.token,'start')).status,409);
  assert.equal((await stageOp(id,0,a.token,'finish',paths[0].controls)).status,409);
  assert.equal((await stageOp(id,0,a.token,'start')).status,200);
  assert.equal((await stageOp(id,0,a.token,'finish',paths[0].controls)).status,422);
  advance(2000);
  assert.equal((await stageOp(id,0,a.token,'finish',[[80,100,0]])).status,422);
  const time=Math.ceil(paths[0].pan.ticks*1000/HZ);
  advance(time-2000);
  const attempts=await Promise.all([0,1].map(()=>stageOp(id,0,a.token,'finish',paths[0].controls)));
  assert.deepEqual(attempts.map(entry=>entry.status),[200,200]);
  assert.equal(attempts.filter(entry=>entry.body.duplicate).length,1);
  assert.equal((await request('/runs/'+id,{token:a.token})).body.scores.length,1);
  const late=await run(a.token);
  await stageOp(late,0,a.token,'start');
  advance(time+18000);
  assert.equal((await stageOp(late,0,a.token,'finish',paths[0].controls)).status,422);
});

await group.test('pagination retains an off-page personal rank and stable ordering',async t=>{
  const {request,player,run,finish}=await setup(t,backend);
  let last;
  for(let i=0;i<15;i++) {
    last=await player('邻居 '+i);
    await finish(await run(last.token),0,last.token);
  }
  const first=(await request('/rankings?board=circle',{token:last.token})).body;
  const second=(await request('/rankings?board=circle&page=2',{token:last.token})).body;
  assert.equal(first.entries.length,12);
  assert.equal(second.entries.length,3);
  assert.equal(first.mine.rank,15);
  assert.equal(second.entries[2].player_id,last.player.id);
});

await group.test('admin authentication, backup, nickname reset and score moderation',async t=>{
  const {request,player,run,finish}=await setup(t,backend);
  const p=await player('需要重置');
  const id=await run(p.token);
  for(let i=0;i<3;i++)await finish(id,i,p.token);
  assert.equal((await request('/admin/backup',{token:p.token})).status,401);
  assert.equal((await request('/admin/players?q=重置',{token:key})).body.length,1);
  assert.equal((await request('/admin/moderate',{token:key,data:{operation:'nickname',id:p.player.id}})).status,200);
  assert.equal((await request('/admin/moderate',{token:key,data:{operation:'score',id,stage:1}})).status,200);
  const backup=(await request('/admin/backup',{token:key})).body;
  assert.equal(backup.moderation.length,2);
  assert.equal('credential' in backup.players[0],false);
  assert.ok(backup.players[0].nickname.startsWith('玩家 '));
  assert.equal((await request('/rankings')).body.total,0);
  assert.equal((await request('/rankings?board=circle')).body.total,1);
});

await group.test('moderation replaces a best time with its next valid finish',async t=>{
  const {request,player,run,finish}=await setup(t,backend);
  const {token}=await player();
  const fastest=await run(token),second=await run(token);
  const saved=[];
  for(let stage=0;stage<3;stage++)await finish(fastest,stage,token);
  for(let stage=0;stage<3;stage++)saved.push(await finish(second,stage,token,900));
  assert.equal((await request('/admin/moderate',{token:key,data:{operation:'score',id:fastest,stage:1}})).status,200);
  const square=(await request('/rankings?board=square',{token})).body;
  const total=(await request('/rankings',{token})).body;
  assert.equal(square.mine.centis,saved[1].centis);
  assert.equal(total.mine.centis,saved.reduce((sum,score)=>sum+score.centis,0));
});

await group.test('CORS and registration limits are enforced',async t=>{
  const {request,player}=await setup(t,backend);
  assert.equal((await request('/health')).body.version,VERSION);
  const preflight=await request('/players',{method:'OPTIONS',headers:{Origin:allowed}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),allowed);
  assert.equal((await request('/home',{headers:{Origin:'https://other.test'}})).status,403);
  for(let i=0;i<20;i++)await player();
  assert.equal((await request('/players',{data:{nickname:'触发限流'}})).status,429);
});
});

