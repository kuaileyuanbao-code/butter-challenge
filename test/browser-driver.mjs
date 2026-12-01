import '../public/app.mjs';
import {KitchenScene} from '../public/scene.mjs';
import {outline,sample,GRID,EXTENT} from '../public/physics.mjs';

const button=document.createElement('button');
button.textContent='运行完整浏览器回归';
Object.assign(button.style,{position:'fixed',zIndex:20,right:'10px',bottom:'8px',padding:'5px 12px',borderRadius:'6px',
  background:'#fff3cf',font:'13px system-ui',boxShadow:'0 1px 5px #0005'});
document.body.append(button);
let active=false,controller,kind=-1,previousTime,frames=[];
const draw=KitchenScene.prototype.draw;
const surface=document.getElementById('game-stage');
// Synthetic pointer events have no OS pointer to capture. Production capture is unchanged.
surface.setPointerCapture=()=>{};
let origin;
function steer(x,z) {
  if(!origin) return;
  surface.dispatchEvent(new PointerEvent('pointermove',{pointerId:9,pointerType:'touch',
    clientX:origin.x+x*origin.range/100,clientY:origin.y+z*origin.range/100}));
}
button.addEventListener('click',()=>{
  if(document.getElementById('game').hidden)return;
  active=true;
  button.hidden=true;
  const bounds=surface.getBoundingClientRect();
  origin={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,range:Math.max(62,Math.min(116,bounds.width*.22))};
  surface.dispatchEvent(new PointerEvent('pointerdown',{pointerId:9,pointerType:'touch',clientX:origin.x,clientY:origin.y}));
  steer(65,0);
});
const targets = shape => {
  const points=outline(shape), result=[];
  for(let i=0;i<points.length;i+=10) {
    const [x,z]=points[i], [ax,az]=points[(i+points.length-1)%points.length], [bx,bz]=points[(i+1)%points.length];
    const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);
    result.push([x-dz*.236/len,z+dx*.236/len]);
  }
  for(let j=0;j<11;j++) {
    const z=(j-5)*.34;
    for(let i=0;i<13;i++) {
      const x=(j%2?6-i:i-6)*.30;
      if(sample(points,x,z).distance>.24) result.push([x,z]);
    }
  }
  return result;
};
function cleanupTarget(state) {
  const id=state.mask.findIndex((v,i)=>v&&!state.oil[i]);
  const coord=slot=>((slot+.5)*2/GRID-1)*EXTENT;
  const x=coord(id%GRID),z=coord(Math.floor(id/GRID));
  let best=Infinity,target=[0,0];
  for(let j=0;j<GRID;j++) for(let i=0;i<GRID;i++) {
    const tx=coord(i),tz=coord(j),d=Math.hypot(x-tx,z-tz);
    if(d<best&&sample(outline(state.kind),tx,tz).distance>.179) {best=d;target=[tx,tz];}
  }
  return target;
}
KitchenScene.prototype.draw=function(state,settings) {
  draw.call(this,state,settings);
  if(!active) return;
  if(state.kind!==kind) {
    kind=state.kind;
    const goals=targets(kind);
    controller={goals,next:goals.shift(),since:0,lastCount:0};
  }
  if(state.count===state.total) {
    if(frames.length) {
      frames.sort((a,b)=>a-b);
      const screenStats=document.documentElement.dataset;
      screenStats['pan'+state.kind]=String(state.count)+'/'+String(state.total);
      screenStats['frameMs'+state.kind]=frames[Math.floor(frames.length*.5)].toFixed(1);
    }
    frames=[];previousTime=null;
    if(state.kind===2) {
      active=false;
      surface.dispatchEvent(new PointerEvent('pointerup',{pointerId:9,pointerType:'touch'}));
    }
    return;
  }
  const stamp=performance.now();
  if(previousTime)frames.push(stamp-previousTime);
  previousTime=stamp;
  while(controller.next&&state.ticks>0&&(
    Math.hypot(controller.next[0]-state.x,controller.next[1]-state.z)<.085 ||
    state.ticks-controller.since>225)) {
    controller.next=controller.goals.shift();
    controller.since=state.ticks;
  }
  if(!controller.next) {
    const goal=cleanupTarget(state);
    if(state.kind===2 && controller.lastCount===state.count && Math.hypot(state.x,state.z)>.20) {
      controller.goals.push(goal);
      controller.next=[0,0];
    } else controller.next=goal;
    controller.lastCount=state.count;
    controller.since=state.ticks;
  }
  const [x,z]=controller.next;
  const u=(x-state.x)*3.45-state.vx*.46,v=(z-state.z)*3.45-state.vz*.46;
  const norm=Math.max(.92,Math.hypot(u,v));
  steer(Math.round(u/norm*105),Math.round(v/norm*105));
};

