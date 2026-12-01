const ranks = 'WITH best AS (SELECT player_id, centis, achieved, ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY centis,achieved,run_id) AS best_row FROM butter_scores WHERE stage=? AND removed=0), ranks AS (SELECT player_id, centis, ROW_NUMBER() OVER (ORDER BY centis,achieved,player_id) AS rank FROM best WHERE best_row=1) ';
const joined = ranks+'SELECT r.*,p.nickname FROM ranks r JOIN butter_players p ON p.id=r.player_id';

export function sqlStore(db) {
  return {
    ready:()=>db.one('SELECT 1 AS ready'),
    cleanup:time=>db.exec('DELETE FROM butter_limits WHERE period<?',Math.floor(time/1000)-172800),
    async hitLimit(key,period) {
      const row=await db.one('INSERT INTO butter_limits (quota_key,period,actions) VALUES (?,?,1) ON CONFLICT (quota_key) DO UPDATE SET actions=CASE WHEN butter_limits.period=excluded.period THEN butter_limits.actions+1 ELSE 1 END,period=excluded.period RETURNING actions',key,period);
      return row.actions;
    },
    stats:()=>db.one('SELECT (SELECT COUNT(*) FROM butter_players) AS players,(SELECT COUNT(*) FROM butter_runs WHERE next_stage>0 OR started_at IS NOT NULL) AS challenges,(SELECT MIN(centis) FROM butter_scores WHERE stage=3 AND removed=0) AS fastest'),
    player:credential=>db.one('SELECT id,nickname FROM butter_players WHERE credential=?',credential),
    register:(player,credential,time)=>db.exec('INSERT INTO butter_players (id,credential,nickname,created_at) VALUES (?,?,?,?)',player.id,credential,player.nickname,time),
    rename:(id,name)=>db.exec('UPDATE butter_players SET nickname=? WHERE id=?',name,id),
    rank:(stage,id)=>db.one(ranks+'SELECT rank,centis FROM ranks WHERE player_id=?',stage,id),
    rankings:(stage,inputPage,id)=>db.transaction(async tx=>{
      const {total}=await tx.one('SELECT COUNT(DISTINCT player_id) AS total FROM butter_scores WHERE stage=? AND removed=0',stage);
      const pages=Math.max(1,Math.ceil(total/12)),page=Math.min(inputPage,pages);
      const entries=await tx.all(joined+' ORDER BY rank LIMIT 12 OFFSET ?',stage,(page-1)*12);
      const mine=id?await tx.one(joined+' WHERE r.player_id=?',stage,id):null;
      return {total,page,pages,entries,mine:mine||null};
    }),
    newRun:(id,playerId,time)=>db.exec('INSERT INTO butter_runs (id,player_id,created_at,touched) VALUES (?,?,?,?)',id,playerId,time,time),
    runScores:(id,playerId)=>db.all('SELECT stage,centis,removed FROM butter_scores WHERE run_id=? AND player_id=? ORDER BY stage',id,playerId),
    transactRun:({id,playerId,finishing,time},apply)=>db.transaction(async tx=>{
      if(finishing) await tx.exec('UPDATE butter_players SET created_at=created_at WHERE id=?',playerId);
      await tx.exec('UPDATE butter_runs SET touched=? WHERE id=? AND player_id=?',time,id,playerId);
      const run=await tx.one('SELECT * FROM butter_runs WHERE id=? AND player_id=?',id,playerId);
      if(!run) return apply(null);
      return apply({
        run,
        score:stage=>tx.one('SELECT centis,removed FROM butter_scores WHERE run_id=? AND stage=?',id,stage),
        async saveScore(stage,centis) {
          const old=await tx.one('SELECT MIN(centis) AS best FROM butter_scores WHERE player_id=? AND stage=? AND removed=0',playerId,stage);
          await tx.exec('INSERT INTO butter_scores (run_id,player_id,stage,centis,achieved) VALUES (?,?,?,?,?)',id,playerId,stage,centis,time);
          return old.best===null||centis<old.best;
        },
        async patch(fields) {
          const known = ['invalid','started_at','next_stage'].filter(field=>Object.hasOwn(fields,field));
          if(known.length)await tx.exec('UPDATE butter_runs SET '+known.map(field=>field+'=?').join(',')+' WHERE id=?',...known.map(field=>fields[field]),id);
        },
      });
    }),
    listPlayers:(page,query)=>db.all('SELECT id,nickname,created_at FROM butter_players WHERE LOWER(nickname) LIKE LOWER(?) ORDER BY created_at DESC,id LIMIT 25 OFFSET ?','%'+query+'%',25*(page-1)),
    listScores:page=>db.all('SELECT s.run_id,s.player_id,p.nickname,s.stage,s.centis,s.achieved FROM butter_scores s JOIN butter_players p ON p.id=s.player_id WHERE s.removed=0 ORDER BY s.achieved DESC,s.run_id,s.stage LIMIT 25 OFFSET ?',25*(page-1)),
    moderate:({operation,id,stage,time,logId})=>db.transaction(async tx=>{
      if(operation==='nickname') {
        if(!await tx.one('SELECT id FROM butter_players WHERE id=?',id)) return false;
        await tx.exec('UPDATE butter_players SET nickname=? WHERE id=?','玩家 '+id.slice(0,6),id);
      } else {
        await tx.exec('UPDATE butter_runs SET touched=? WHERE id=?',time,id);
        if(!await tx.one('SELECT run_id FROM butter_scores WHERE run_id=? AND stage=? AND removed=0',id,stage)) return false;
        await tx.exec('UPDATE butter_scores SET removed=1 WHERE run_id=? AND (stage=? OR stage=3)',id,stage);
      }
      await tx.exec('INSERT INTO butter_admin_log (id,action,target,created_at) VALUES (?,?,?,?)',logId,operation,id+(operation==='score'?'/'+stage:''),time);
      return true;
    }),
    backup:()=>db.transaction(async tx=>({
      players:await tx.all('SELECT id,nickname,created_at FROM butter_players ORDER BY id'),
      runs:await tx.all('SELECT * FROM butter_runs ORDER BY id'),
      scores:await tx.all('SELECT * FROM butter_scores ORDER BY run_id,stage'),
      moderation:await tx.all('SELECT * FROM butter_admin_log ORDER BY created_at,id'),
    })),
  };
}

