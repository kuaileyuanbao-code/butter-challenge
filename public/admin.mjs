import {$,api,row,timeText} from './client.mjs';
import {STAGES} from './physics.mjs';

let token='',page=1,section='players',query='';
const status=$('admin-status'), labels=[...STAGES,'总成绩'];
function label(message) {status.textContent=message;}
async function load() {
  label('正在读取…');
  try {
    const data=await api('/admin/'+section+'?page='+page+'&q='+encodeURIComponent(query),{token});
    $('controls').hidden=false;$('admin-login').hidden=true;
    $('search-players').hidden=section!=='players';
    $('admin-head').replaceChildren();
    for(const title of section==='players'?['玩家','ID','操作']:['玩家','项目','时间','操作']) {
      const th=document.createElement('th');th.scope='col';th.textContent=title;
      if(!$('admin-head').firstChild)$('admin-head').insertRow();
      $('admin-head').firstChild.append(th);
    }
    const body=$('admin-rows');body.replaceChildren();
    for(const entry of data) {
      const button=document.createElement('button');
      button.className='outline compact';
      const player=section==='players';
      button.textContent=player?'重置昵称':'移除成绩';
      button.addEventListener('click',async()=>{
        const confirm=player?'将「'+entry.nickname+'」改为系统昵称？':'移除此条成绩？若为分关成绩，本次挑战的总成绩也会退出榜单。';
        if(!window.confirm(confirm))return;
        button.disabled=true;
        try {
          await api('/admin/moderate',{method:'POST',token,data:player?{operation:'nickname',id:entry.id}:{operation:'score',id:entry.run_id,stage:entry.stage}});
          await load();
        } catch(error) {label(error.message);button.disabled=false;}
      });
      row(body,player?[entry.nickname,entry.id,button]:[entry.nickname,labels[entry.stage],timeText(entry.centis),button]);
    }
    $('admin-prev').disabled=page<=1;
    $('admin-next').disabled=data.length<25;
    $('admin-page').textContent='第 '+page+' 页';
    label(data.length?'':'本页没有记录。');
  } catch(error) {
    label(error.message);
    if(error.status===401) logout(false);
  }
}
function logout(clear=true) {
  token='';$('controls').hidden=true;$('admin-login').hidden=false;$('key').value='';
  $('admin-rows').replaceChildren();
  if(clear)label('');
}
$('admin-login').addEventListener('submit',async(event)=>{
  event.preventDefault();token=$('key').value.trim();$('key').value='';page=1;await load();
});
$('players').onclick=()=>{section='players';page=1;load();};
$('scores').onclick=()=>{section='scores';page=1;load();};
$('admin-prev').onclick=()=>{page--;load();};
$('admin-next').onclick=()=>{page++;load();};
$('logout').onclick=()=>logout();
$('search-players').addEventListener('submit',event=>{event.preventDefault();query=$('search-name').value;page=1;load();});
$('backup').onclick=async()=>{
  try {
    const data=await api('/admin/backup',{token,raw:true});
    const address=URL.createObjectURL(data), link=document.createElement('a');
    link.href=address;link.download='skillet-backup-'+new Date().toISOString().slice(0,10)+'.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(address),1000);
    label('已导出数据备份。');
  } catch(error) {label(error.message);}
};

