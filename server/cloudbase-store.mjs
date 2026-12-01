import { createHash } from 'node:crypto';

export const collections = Object.freeze({
  players:'butter_players',
  runs:'butter_runs',
  scores:'butter_scores',
  best:'butter_best',
  limits:'butter_limits',
  moderation:'butter_admin_log',
});

function checked(result) {
  if(result?.code) throw Object.assign(new Error('CloudBase database operation failed'),{code:result.code});
  return result;
}

async function get(ref) {
  try {
    const {data}=checked(await ref.get());
    const row=Array.isArray(data)?data[0]:data;
    if(!row?._id)return null;
    const {_id,...fields}=row;
    return fields;
  } catch(error) {
    if(error.code==='DATABASE_DOCUMENT_NOT_EXIST')return null;
    throw error;
  }
}

async function rows(query) {
  const result=checked(await query.get());
  if(!Array.isArray(result.data)) throw new Error('Unexpected CloudBase query response');
  return result.data;
}

async function count(query) {
  const result=checked(await query.count());
  if(!Number.isSafeInteger(result.total))throw new Error('Unexpected CloudBase count response');
  return result.total;
}

const set=async(ref,data)=>{checked(await ref.set(data));};
const patch=async(ref,data)=>{checked(await ref.update(data));};
const remove=async(ref)=>{checked(await ref.remove());};
const doc=(db,name,id)=>db.collection(collections[name]).doc(id);
const stageKey=(id,stage)=>id+'-'+stage;
const rankKey=({centis,achieved,player_id})=>String(centis).padStart(6,'0')+':'+String(achieved).padStart(13,'0')+':'+player_id;
const playerView=({id,nickname})=>({id,nickname});
const publicPlayer=({id,nickname,created_at})=>({id,nickname,created_at});
const scoreView=({stage,centis,removed})=>({stage,centis,removed});
const rankView=({player_id,centis},rank)=>({player_id,centis,rank});

export function cloudbaseStore(db) {
  const coll=name=>db.collection(collections[name]);
  const cmp=db.command;
  const tx=async apply=>{
    const result=checked(await db.runTransaction(apply));
    return result && Object.hasOwn(result,'result')?result.result:result;
  };
  const audit=(T,{id,operation,stage,time,logId})=>set(doc(T,'moderation',logId),{
    id:logId,action:operation,target:operation==='score'?id+'/'+stage:id,created_at:time,
  });
  const board=stage=>coll('best').where({stage});
  async function ranked(stage,id) {
    const row=await get(doc(db,'best',stageKey(id,stage)));
    return row?rankView(row,1+await count(coll('best').where({stage,key:cmp.lt(row.key)}))):null;
  }
  async function names(records) {
    if(!records.length)return [];
    const ids=[...new Set(records.map(item=>item.player_id))];
    const players=await rows(coll('players').where({_id:cmp.in(ids)}).field({id:1,nickname:1}).limit(ids.length));
    const nicknames=new Map(players.map(p=>[p.id,p.nickname]));
    return records.map(record=>({...record,nickname:nicknames.get(record.player_id)||'玩家'}));
  }
  async function all(name) {
    const result=[];
    let nextId;
    while(true) {
      const query=nextId?coll(name).where({_id:cmp.gt(nextId)}):coll(name);
      const batch=await rows(query.orderBy('_id','asc').limit(100));
      for(const {_id,...document} of batch)result.push(document);
      if(batch.length<100)return result;
      const lastId=batch.at(-1)?._id;
      if(!lastId||lastId===nextId)throw new Error('CloudBase export pagination did not advance');
      nextId=lastId;
    }
  }
  async function adjustScore(change) {
    const {id,stage,time}=change;
    for(let attempt=0;attempt<5;attempt++) {
      const run=await get(doc(db,'runs',id));
      if(!run)return false;
      const playerId=run.player_id;
      const owner=await get(doc(db,'players',playerId));
      if(!owner)return false;
      const affected=stage===3?[3]:[stage,3];
      const replacements=await Promise.all(affected.map(async value=>{
        const active=await rows(coll('scores').where({player_id:playerId,stage:value,removed:0})
          .orderBy('key','asc').orderBy('run_id','asc').limit(2));
        return active.find(item=>item.run_id!==id);
      }));
      const result=await tx(async T=>{
        const ownerRef=doc(T,'players',playerId);
        const current=await get(ownerRef);
        if(!current || current.score_revision!==owner.score_revision)return 'retry';
        const target=await get(doc(T,'scores',stageKey(id,stage)));
        if(!target||target.removed)return false;
        for(const [index,value] of affected.entries()) {
          const scoreRef=doc(T,'scores',stageKey(id,value));
          const row=value===stage?target:await get(scoreRef);
          if(!row||row.removed)continue;
          await patch(scoreRef,{removed:1});
          const bestRef=doc(T,'best',stageKey(playerId,value));
          const old=await get(bestRef);
          if(old?.run_id!==id)continue;
          const next=replacements[index];
          if(next) {
            const {_id,...rest}=next;
            await set(bestRef,rest);
          } else await remove(bestRef);
        }
        await patch(doc(T,'runs',id),{touched:time});
        await patch(ownerRef,{score_revision:current.score_revision+1});
        await audit(T,change);
        return true;
      });
      if(result!=='retry')return result;
    }
    throw new Error('Concurrent score updates prevented moderation');
  }
  return {
    async ready(){await Promise.all(Object.keys(collections).map(name=>rows(coll(name).limit(1))));},
    cleanup:time=>remove(coll('limits').where({period:cmp.lt(Math.floor(time/1000)-172800)})),
    hitLimit:(key,period)=>tx(async T=>{
      const ref=doc(T,'limits',createHash('sha256').update(key).digest('hex'));
      const prior=await get(ref);
      const actions=prior?.period===period?prior.actions+1:1;
      await set(ref,{period,actions});
      return actions;
    }),
    async stats() {
      const [players,challenges,total]=await Promise.all([
        count(coll('players')),count(coll('runs').where({has_started:true})),rows(board(3).orderBy('key','asc').limit(1)),
      ]);
      return {players,challenges,fastest:total[0]?.centis??null};
    },
    async player(credential) {
      const data=await rows(coll('players').where({credential}).field({id:1,nickname:1}).limit(1));
      return data[0]?playerView(data[0]):null;
    },
    register:(player,credential,time)=>set(doc(db,'players',player.id),{...player,credential,created_at:time,score_revision:0}),
    rename:(id,nickname)=>patch(doc(db,'players',id),{nickname}),
    async rank(stage,id) {
      const result=await ranked(stage,id);
      return result?{rank:result.rank,centis:result.centis}:null;
    },
    async rankings(stage,inputPage,id) {
      const total=await count(board(stage));
      const pages=Math.max(1,Math.ceil(total/12)),page=Math.min(inputPage,pages),offset=(page-1)*12;
      const [best,mine]=await Promise.all([
        rows(board(stage).orderBy('key','asc').skip(offset).limit(12)),
        id?ranked(stage,id):null,
      ]);
      const entries=await names(best.map((item,index)=>rankView(item,offset+index+1)));
      const personal=mine && (entries.find(item=>item.player_id===id)||((await names([mine]))[0]));
      return {total,page,pages,entries,mine:personal||null};
    },
    newRun:(id,playerId,time)=>set(doc(db,'runs',id),{
      id,player_id:playerId,created_at:time,touched:time,started_at:null,next_stage:0,invalid:0,has_started:false,
    }),
    async runScores(id,playerId) {
      const run=await get(doc(db,'runs',id));
      if(run?.player_id!==playerId)return [];
      const records=await Promise.all([0,1,2,3].map(stage=>get(doc(db,'scores',stageKey(id,stage)))));
      return records.filter(Boolean).map(scoreView);
    },
    transactRun:({id,playerId,finishing,time},apply)=>tx(async T=>{
      const runRef=doc(T,'runs',id);
      const run=await get(runRef);
      if(run?.player_id!==playerId)return apply(null);
      const ownerRef=doc(T,'players',playerId);
      const owner=finishing?await get(ownerRef):null;
      let wroteScore=false;
      const result=await apply({
        run,
        score:async stage=>{
          const result=await get(doc(T,'scores',stageKey(id,stage)));
          return result?{centis:result.centis,removed:result.removed}:null;
        },
        async saveScore(stage,centis) {
          const score={run_id:id,player_id:playerId,stage,centis,achieved:time,removed:0};
          score.key=rankKey(score);
          const bestRef=doc(T,'best',stageKey(playerId,stage));
          const best=await get(bestRef);
          await set(doc(T,'scores',stageKey(id,stage)),score);
          if(!best||score.key<best.key||(score.key===best.key&&id<best.run_id))await set(bestRef,score);
          wroteScore=true;
          return !best||centis<best.centis;
        },
        patch:fields=>patch(runRef,{...fields,touched:time,...(fields.started_at?{has_started:true}:{})}),
      });
      if(wroteScore)await patch(ownerRef,{score_revision:owner.score_revision+1});
      return result;
    }),
    async listPlayers(page,query) {
      const literal=query.replace(/[.*+?^$(){}\[\]\\|]/g,'\\$&');
      const scope=query?coll('players').where({nickname:db.RegExp({regexp:literal,options:'i'})}):coll('players');
      return (await rows(scope.orderBy('created_at','desc').orderBy('id','asc').skip(25*(page-1)).limit(25))).map(publicPlayer);
    },
    async listScores(page) {
      const data=await rows(coll('scores').where({removed:0}).orderBy('achieved','desc').orderBy('run_id','asc').orderBy('stage','asc').skip(25*(page-1)).limit(25));
      return names(data.map(({run_id,player_id,stage,centis,achieved})=>({run_id,player_id,stage,centis,achieved})));
    },
    moderate:change=>change.operation==='score'?adjustScore(change):tx(async T=>{
      const ref=doc(T,'players',change.id);
      if(!await get(ref))return false;
      await patch(ref,{nickname:'玩家 '+change.id.slice(0,6)});
      await audit(T,change);
      return true;
    }),
    async backup() {
      const [players,runs,scores,moderation]=await Promise.all(['players','runs','scores','moderation'].map(all));
      return {
        players:players.map(publicPlayer),
        runs:runs.map(({has_started,...item})=>item),
        scores:scores.map(({key,...item})=>item),
        moderation,
      };
    },
  };
}

