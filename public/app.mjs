import { KitchenScene } from './scene.mjs';
import { KitchenAudio } from './sound.mjs';
import {createPan,step,HZ,LIMIT,VERSION,STAGES,clamp} from './physics.mjs';
import {$,api,fmt,timeText,row} from './client.mjs';

const anchors=['circle','square','heart','total'];
const storeKey='skillet.profiles.v1';
const dialog=$('dialog'), audio=new KitchenAudio();
const keyVector={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0],w:[0,-1],s:[0,1],a:[-1,0],d:[1,0]};
const keys=new Set();
let view='home', beforeBoard='home', pan=createPan(0), engine, engineError=false;
let session=null, result=null, loading=false, ranking='total', boardPage=1, boardRequest=0;
let activePointer=null, drag=[0,0], gyro=false, origin=null, lean=[0,0], gyroTimeout=0;
let lastFrame=0, nextFrame=0, saved=loadLocal();

function loadLocal() {
  try {
    const data=JSON.parse(localStorage.getItem(storeKey));
    if(data?.players && Array.isArray(data.players)) return data;
  } catch {}
  return {players:[],active:null,muted:false};
}
function token() {return getIdentity()?.token;}
function getIdentity() {return saved.players.find(player=>player.id===saved.active);}
function save() {
  try {localStorage.setItem(storeKey,JSON.stringify(saved));} catch {}
}
function activate(player,token) {
  const existing=saved.players.find(item=>item.id===player.id);
  if(existing) existing.nickname=player.nickname;
  else saved.players.push({...player,token});
  saved.active=player.id;
  save();showIdentity();
}
function showIdentity() {
  const me=getIdentity();
  $('welcome-form').hidden=Boolean(me);
  $('welcome-player').hidden=!me;
  $('home-name').textContent=me?.nickname||'';
}
function setSound(mute) {
  audio.muted=saved.muted=mute;
  $('sound-button').textContent=mute?'声音关闭':'声音开启';
  $('sound-button').setAttribute('aria-pressed',String(mute));
  if(mute) audio.motion(0,0,0);
  save();
}
showIdentity();
setSound(Boolean(saved.muted));

function show(viewName) {
  view=viewName;
  for(const id of ['home','game','board','results']) $(id).hidden=id!==view;
  $('site-header').hidden=view==='game';
  $('footer').hidden=view==='game';
  document.body.classList.toggle('playing',view==='game');
  window.scrollTo(0,0);
}
function prepareScene(mode) {
  if(engineError) return false;
  try {
    if(!engine) engine=new KitchenScene($('preview-host'));
    (mode==='home'?$('preview-host'):$('game-host')).append(engine.renderer.domElement);
    engine.resizeObserver.disconnect();
    engine.container=mode==='home'?$('preview-host'):$('game-host');
    engine.resizeObserver.observe(engine.container);
    engine.setMode(mode);
    if(mode==='home') engine.draw(createPan(0),{intro:true});
    return true;
  } catch(error) {
    engineError=true;
    $('preview-host').textContent='此设备暂时无法载入 3D 厨房';
    $('preview-host').classList.add('no-3d');
    console.error('Kitchen scene:',error.message);
    return false;
  }
}
$('preview-host').addEventListener('kitchenlost',()=>interrupt('3D 场景连接中断，本次挑战已结束。'));

async function homeStats() {
  try {
    const stats=await api('/home');
    $('stat-players').textContent=stats.players.toLocaleString('zh-CN');
    $('stat-challenges').textContent=stats.challenges.toLocaleString('zh-CN');
    $('stat-fastest').textContent=timeText(stats.fastest);
  } catch {
    $('stat-players').textContent=$('stat-challenges').textContent=$('stat-fastest').textContent='—';
  }
}
async function verifyIdentity() {
  const me=getIdentity();
  if(!me) return;
  try {
    const {player}=await api('/me',{token:me.token});
    if(saved.active===me.id) activate(player,me.token);
  } catch(error) {
    if(error.status===401 && saved.active===me.id) {
      saved.players=saved.players.filter(player=>player.id!==me.id);
      saved.active=null;save();showIdentity();
    }
  }
}
function resetInput() {
  keys.clear();activePointer=null;drag=[0,0];lean=[0,0];
}
function leaveRun() {
  if(session && !session.ended) {
    session.ended=true;
    api('/runs/'+session.id+'/abort',{method:'POST',data:{},token:session.token,keepalive:true}).catch(()=>{});
  }
  session=null;clearTimeout(gyroTimeout);
  cancelAnimationFrame(nextFrame);nextFrame=0;
  resetInput();audio.motion(0,0,0);
}
function home() {
  leaveRun();closeDialog();show('home');showIdentity();prepareScene('home');homeStats();
}
function dialogView(title,template) {
  const wasOpen=dialog.open;
  $('dialog-title').textContent=title;
  $('dialog-content').replaceChildren($(template).content.cloneNode(true));
  if(!wasOpen) {
    if(dialog.showModal) dialog.showModal();
    else dialog.setAttribute('open','');
  }
  resetInput();
}
function closeDialog() {
  if(dialog.open && dialog.close) dialog.close();
  else dialog.removeAttribute('open');
  resetInput();
}
async function createIdentity(nickname) {
  const {player,token}=await api('/players',{method:'POST',data:{nickname}});
  activate(player,token);
}

function profile() {
  dialogView('玩家设置','profile-template');
  $('rename').value=getIdentity()?.nickname||'';
  const holder=$('profile-options');
  for(const identity of saved.players) {
    const button=document.createElement('button');
    button.type='button';button.className='outline compact';button.textContent=identity.nickname+' · '+identity.id.slice(0,4);
    button.disabled=identity.id===saved.active;
    button.addEventListener('click',async()=>{
      try {
        const {player}=await api('/me',{token:identity.token});
        activate(player,identity.token);profile();
      } catch(error) {$('profile-error').textContent=error.message;}
    });
    holder.append(button);
  }
  $('rename-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    form.querySelector('button').disabled=true;
    try {
      const value=$('rename').value;
      const {player}=await api('/me',{method:'PATCH',data:{nickname:value},token:token()});
      activate(player,token());profile();$('profile-error').textContent='昵称已更新。';
    } catch(error) {$('profile-error').textContent=error.message;}
    finally {form.querySelector('button').disabled=false;}
  });
  $('new-player-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    form.querySelector('button').disabled=true;
    try {await createIdentity($('new-nickname').value);profile();}
    catch(error) {$('profile-error').textContent=error.message;}
    finally {form.querySelector('button').disabled=false;}
  });
}

async function play() {
  if(loading) return;
  if(!getIdentity()) {home();$('nickname').focus();return;}
  if(engineError) {$('home-error').textContent='请使用支持 WebGL 2 的浏览器打开游戏。';return;}
  const startedFrom=view;
  const identity=getIdentity();
  loading=true;
  audio.unlock();
  const message=startedFrom==='results'?$('result-error'):$('home-error');
  message.textContent='正在准备挑战…';
  document.querySelectorAll('[data-action="play"]').forEach(button=>button.disabled=true);
  try {
    const {id}=await api('/runs',{method:'POST',data:{version:VERSION},token:identity.token});
    if(view!==startedFrom||identity.id!==saved.active) return;
    leaveRun();closeDialog();
    session={id,token:identity.token,stage:0,controls:[],scores:[],records:[],elapsed:0,start:null,finished:0,submitting:false,ended:false};
    pan=createPan(0);
    show('game');
    if(!prepareScene('game')) {home();message.textContent='此设备暂时无法载入 3D 场景。';return;}
    $('game-stage').focus({preventScroll:true});
    resetStage(0);
    lastFrame=performance.now();nextFrame=requestAnimationFrame(frame);
    message.textContent='';
  } catch(error) {message.textContent=error.message;}
  finally {
    loading=false;
    document.querySelectorAll('[data-action="play"]').forEach(button=>button.disabled=false);
  }
}
$('welcome-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(loading) return;
  loading=true;
  const form=event.currentTarget;
  form.querySelector('button').disabled=true;
  $('home-error').textContent='';
  audio.unlock();
  try {
    await createIdentity($('nickname').value);
    loading=false;
    await play();
  } catch(error) {$('home-error').textContent=error.message;}
  finally {loading=false;form.querySelector('button').disabled=false;}
});

function resetStage(kind) {
  Object.assign(session,{stage:kind,controls:[],elapsed:0,start:null,finished:0,submitting:false,confirmed:false});
  pan=createPan(kind);
  $('level').textContent=STAGES[kind]+' · '+(kind+1)+' / 3';
  $('timer').textContent='0.00';
  $('game-notice').textContent='拖动画面或按方向键开始';
  $('game-recovery').hidden=true;
  $('flash').classList.remove('flash-on');
  updateCoverage();
  engine.draw(pan);
}
function updateCoverage() {
  const value=pan.count===pan.total?100:Math.floor(100*pan.count/pan.total);
  $('percent').textContent=value+'%';
  $('progress').value=value;
}
function op(run,verb,data) {
  return api('/runs/'+run.id+'/'+verb,{method:'POST',data:{...data,stage:run.stage,version:VERSION},token:run.token});
}
function interrupt(reason) {
  if(view!=='game'||!session||session.ended) return;
  leaveRun();
  $('game-notice').textContent='';
  $('recovery-title').textContent='本次挑战已结束';
  $('recovery-text').textContent=reason;
  $('retry-submit').hidden=true;
  $('game-recovery').hidden=false;
}
function control() {
  if(dialog.open) return [0,0];
  if(activePointer!==null) return drag;
  if(keys.size) {
    let x=0,z=0;
    for(const key of keys) {x+=keyVector[key][0];z+=keyVector[key][1];}
    const len=Math.max(1,Math.hypot(x,z));
    return [Math.round(x/len*100),Math.round(z/len*100)];
  }
  return gyro?lean:[0,0];
}
function record(run,x,z) {
  const last=run.controls.at(-1);
  if(last&&last[1]===x&&last[2]===z) last[0]++;
  else run.controls.push([1,x,z]);
}
function frame(now) {
  if(view!=='game'||!session||session.ended) return;
  const run=session, dt=now-lastFrame;
  lastFrame=now;
  if(run.start&&!run.finished&&dt>1500) {
    interrupt('页面运行中断，已提交的分关成绩继续保留。');return;
  }
  const [x,z]=control();
  if(!run.finished && !run.start && Math.hypot(x,z)>=10) {
    $('game-notice').textContent='';
    run.elapsed=Math.max(0,1000/HZ-dt);
    run.start=op(run,'start',{});
    run.start.catch(error=>{if(session===run) interrupt(error.message);});
  }
  if(run.start && !run.finished) {
    run.elapsed+=Math.max(0,dt);
    const target=Math.floor(run.elapsed*HZ/1000);
    let impact=0;
    for(;pan.ticks<target && pan.count<pan.total && pan.ticks<LIMIT;) {
      record(run,x,z);step(pan,x,z);impact=Math.max(impact,pan.hit);
    }
    const hint=pan.count<pan.total&&pan.count/pan.total>=.88&&(pan.ticks-pan.lastPaint)>HZ*2.35;
    $('game-notice').textContent=hint?'还有几处锅底，沿着亮斑找一找':'';
    $('timer').textContent=(pan.ticks/HZ).toFixed(2);
    updateCoverage();
    engine.draw(pan,{hint});
    audio.motion(Math.hypot(pan.vx,pan.vz),impact,pan.count/pan.total);
    if(pan.count===pan.total) {
      run.finished=now;audio.motion(0,0,0);audio.finish(run.stage===2);
      $('flash').classList.add('flash-on');
      $('game-notice').textContent='正在保存成绩…';
      void submit(run);
    } else if(pan.ticks>=LIMIT) {interrupt('单关时间达到 6 分钟。');return;}
  } else if(run.finished) {
    engine.draw(pan,{finishing:clamp((now-run.finished)/800,0,1)});
    if(run.confirmed && now-run.finished>850) {
      if(run.stage===2) {finishRun(run);return;}
      resetStage(run.stage+1);
      if(gyro) calibrate();
    }
  }
  nextFrame=requestAnimationFrame(frame);
}
async function submit(run) {
  if(!run||run.submitting||run.confirmed||!run.finished) return;
  run.submitting=true;
  $('game-recovery').hidden=true;
  try {
    await run.start;
    const response=await op(run,'finish',{controls:run.controls});
    if(session!==run) return;
    run.scores[run.stage]=response.centis;
    run.records[run.stage]=Boolean(response.record);
    if(run.stage===2) run.records[3]=Boolean(response.totalRecord);
    run.confirmed=true;
    $('timer').textContent=fmt(response.centis);
    $('game-notice').textContent='这一关已经完成';
  } catch(error) {
    if(session!==run) return;
    $('game-notice').textContent='';
    $('recovery-title').textContent='成绩提交遇到问题';
    $('recovery-text').textContent=error.message;
    $('retry-submit').hidden=Boolean(error.status && error.status<500 && error.status!==429);
    $('game-recovery').hidden=false;
  } finally {run.submitting=false;}
}

async function finishRun(run) {
  const adjusted=run.scores.reduce((sum,score)=>sum+score,0);
  result={id:run.id,player:getIdentity(),scores:[...run.scores,adjusted],records:run.records,bests:null};
  run.ended=true;
  leaveRun();closeDialog();show('results');displayResult();
  try {
    const data=await api('/runs/'+run.id,{token:run.token});
    if(result?.id===run.id) {
      result.bests=data.bests;
      for(const score of data.scores) if(score.removed) result.scores[score.stage]=null;
      if(!data.scores.some(score=>score.stage===3&&!score.removed)) result.scores[3]=null;
      displayResult();
    }
  } catch(error) {$('result-error').textContent='成绩已提交。'+error.message;}
}
function displayResult() {
  $('result-name').textContent=result.player?.nickname||'';
  $('result-time').textContent=timeText(result.scores[3]);
  $('result-celebration').textContent=result.records.some(Boolean)?'个人新纪录 ✦':'三关成绩已保存';
  $('result-celebration').classList.toggle('new-record',result.records.some(Boolean));
  $('result-error').textContent='';
  const table=$('result-rows');table.replaceChildren();
  for(const stage of [3,0,1,2]) {
    const best=result.bests?.[anchors[stage]];
    const name=stage===3?'总成绩':STAGES[stage];
    row(table,[name,timeText(result.scores[stage]),timeText(best?.centis),best?'#'+best.rank:'—'],result.records[stage]?'record':'');
  }
}
async function share() {
  const address=new URL(location.href);
  address.search='';address.hash='';
  const text='我在「平底锅黄油挑战」用了 '+timeText(result?.scores[3])+' 铺满三口锅，一起来挑战！';
  try {
    if(navigator.share) {await navigator.share({text,url:address.href});return;}
    if(navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text+'\n'+address.href);
      $('result-error').textContent='分享文案和链接已复制。';return;
    }
  } catch(error) {if(error.name==='AbortError') return;}
  dialogView('分享成绩','help-template');
  const input=document.createElement('textarea');
  input.className='nickname-input share-text';input.readOnly=true;
  input.value=text+'\n'+address.href;
  $('dialog-content').replaceChildren(input);
  input.focus();input.select();
}

function openBoard() {
  beforeBoard=view==='results'?'results':'home';
  leaveRun();closeDialog();show('board');boardPage=1;loadBoard();
}
async function loadBoard() {
  const request=++boardRequest;
  const tbody=$('rank-rows');
  tbody.replaceChildren();$('my-rank').textContent='正在加载榜单…';
  $('prev-page').disabled=$('next-page').disabled=true;
  for(const tab of $('board-tabs').children) tab.setAttribute('aria-pressed',String(tab.dataset.board===ranking));
  try {
    const data=await api('/rankings?board='+ranking+'&page='+boardPage,{token:token()});
    if(request!==boardRequest||view!=='board')return;
    boardPage=data.page;
    $('my-rank').textContent=data.mine?'我的排名  #'+data.mine.rank+'  ·  '+timeText(data.mine.centis)
      :getIdentity()?'这一榜单还没有你的成绩':'完成挑战后即可上榜';
    for(const entry of data.entries) {
      const rank=entry.rank<=3?['🥇','🥈','🥉'][entry.rank-1]+' '+entry.rank:String(entry.rank);
      row(tbody,[rank,entry.nickname,timeText(entry.centis)],entry.player_id===getIdentity()?.id?'is-me':'');
    }
    if(!data.entries.length) {
      const tr=row(tbody,['还没有成绩，来完成第一锅。'],'empty');tr.cells[0].colSpan=3;
    }
    $('page-label').textContent=data.page+' / '+data.pages+' 页';
    $('prev-page').disabled=data.page<=1;$('next-page').disabled=data.page>=data.pages;
  } catch(error) {
    if(request!==boardRequest)return;
    $('my-rank').textContent=error.message;
    $('page-label').textContent='';
    $('next-page').disabled=false;
    $('next-page').textContent='重新加载';
    $('next-page').dataset.action='reload-board';
    return;
  }
  $('next-page').textContent='下一页';$('next-page').dataset.action='next-page';
}

const stage=$('game-stage');
stage.tabIndex=0;
stage.addEventListener('pointerdown',event=>{
  if(view!=='game'||!session||session.finished||event.target.closest('button,.game-recovery')||activePointer!==null||(event.pointerType==='mouse'&&event.button!==0))return;
  stage.setPointerCapture(event.pointerId);
  activePointer=event.pointerId;
  drag=[0,0];
  stage.dataset.x=event.clientX;stage.dataset.y=event.clientY;
  audio.unlock();stage.focus({preventScroll:true});
});
stage.addEventListener('pointermove',event=>{
  if(event.pointerId!==activePointer)return;
  const dx=event.clientX-Number(stage.dataset.x), dz=event.clientY-Number(stage.dataset.y);
  const range=clamp(stage.clientWidth*.22,62,116), scale=100/Math.max(range,Math.hypot(dx,dz));
  drag=[Math.round(dx*scale),Math.round(dz*scale)];
});
for(const type of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(type,event=>{
  if(event.pointerId===activePointer) {activePointer=null;drag=[0,0];}
});
window.addEventListener('keydown',event=>{
  if(view!=='game'||dialog.open||!keyVector[event.key])return;
  event.preventDefault();keys.add(event.key);audio.unlock();
});
window.addEventListener('keyup',event=>keys.delete(event.key));
window.addEventListener('blur',resetInput);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&session?.start&&!session.finished) interrupt('切到其他页面后，本次挑战停止，已提交的分关成绩会保留。');
});
window.addEventListener('pagehide',()=>{
  if(session&&!session.finished)interrupt('离开页面后，本次挑战停止，已提交的分关成绩会保留。');
});

function calibrate() {origin=null;lean=[0,0];}
function setGyro(value) {
  gyro=value;calibrate();
  $('gyro-button').setAttribute('aria-pressed',String(value));
  $('gyro-button').setAttribute('aria-label',value?'关闭重力感应':'开启重力感应');
}
async function toggleGyro() {
  if(gyro) {setGyro(false);$('game-notice').textContent='重力感应已关闭';return;}
  if(!window.isSecureContext||!window.DeviceOrientationEvent) {
    $('game-notice').textContent='重力感应需要支持该功能的 HTTPS 浏览器';
    return;
  }
  try {
    if(typeof DeviceOrientationEvent.requestPermission==='function') {
      if(await DeviceOrientationEvent.requestPermission()!=='granted') throw Error();
    }
    setGyro(true);audio.unlock();
    $('game-notice').textContent='保持当前握持姿势，正在校准';
    clearTimeout(gyroTimeout);
    gyroTimeout=setTimeout(()=>{
      if(gyro&&!origin) {setGyro(false);$('game-notice').textContent='没有收到传感器数据，可继续拖动操作';}
    },2200);
  } catch {$('game-notice').textContent='重力感应权限未开启';}
}
window.addEventListener('deviceorientation',event=>{
  if(!gyro||view!=='game'||!Number.isFinite(event.gamma)||!Number.isFinite(event.beta)) return;
  const {gamma,beta}=event;
  if(!origin) {origin={gamma,beta};$('game-notice').textContent='校准完成，倾斜手机开始';return;}
  const angle=((screen.orientation?.angle??window.orientation??0)*Math.PI)/180;
  const x=gamma-origin.gamma, z=((beta-origin.beta+540)%360)-180;
  lean=[Math.round(clamp((x*Math.cos(angle)+z*Math.sin(angle))*100/25,-100,100)),Math.round(clamp((z*Math.cos(angle)-x*Math.sin(angle))*100/25,-100,100))];
  if(Math.hypot(...lean)<10) lean=[0,0];
});
window.addEventListener('orientationchange',calibrate);

const actions={
  home,play,profile,rank:openBoard,share,gyro:toggleGyro,help:()=>dialogView('怎么玩','help-template'),
  'close-dialog':closeDialog,'game-menu':()=>dialogView('挑战菜单','menu-template'),
  'retry-submit':()=>submit(session),
  'prev-page':()=>{boardPage--;loadBoard();},
  'next-page':()=>{boardPage++;loadBoard();},
  'reload-board':loadBoard,
  'board-back':()=>{if(beforeBoard==='results')show('results');else home();},
  sound:()=>{
    setSound(!audio.muted);if(!audio.muted)audio.unlock();
    if(dialog.open&&view==='game') $('game-notice').textContent=audio.muted?'声音已关闭':'声音已开启';
  },
  calibrate:()=>{closeDialog();if(gyro)calibrate();else toggleGyro();},
};
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||button.disabled)return;
  if(button.dataset.board) {ranking=button.dataset.board;boardPage=1;loadBoard();}
  else actions[button.dataset.action]?.();
});
dialog.addEventListener('click',event=>{if(event.target===dialog)closeDialog();});
dialog.addEventListener('cancel',resetInput);

prepareScene('home');
void homeStats();
void verifyIdentity();

