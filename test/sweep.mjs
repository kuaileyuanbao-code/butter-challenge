import { createPan, outline, sample, step, GRID, EXTENT } from '../public/physics.mjs';

export function sweep(kind, {travel=0}={}) {
  const pan = createPan(kind);
  pan.travel = travel;
  const points = outline(kind);
  const controls = [];
  function tick(x,z) {
    const last=controls.at(-1);
    if(last&&last[1]===x&&last[2]===z) last[0]++;
    else controls.push([1,x,z]);
    step(pan,x,z);
  }
  function move(x,z) {
    for(let i=0;i<180 && pan.count<pan.total;i++) {
      const dx=x-pan.x,dz=z-pan.z;
      if(Math.hypot(dx,dz)<.10) break;
      const u=dx*3.35-pan.vx*.48,v=dz*3.35-pan.vz*.48;
      const length=Math.max(1,Math.hypot(u,v));
      tick(Math.round(u/length*100),Math.round(v/length*100));
    }
  }
  for(let i=0;i<points.length;i+=8) {
    const [x,z]=points[i], [ax,az]=points[(i+points.length-1)%points.length], [bx,bz]=points[(i+1)%points.length];
    const dx=bx-ax,dz=bz-az, length=Math.hypot(dx,dz);
    move(x-dz/length*.235,z+dx/length*.235);
  }
  for(let j=0;j<18&&pan.count<pan.total;j++) {
    const z=(j-8.5)*.21;
    for(let i=0;i<19;i++) {
      const x=(j%2?9-i:i-9)*.21;
      if(sample(points,x,z).distance>.20) move(x,z);
    }
  }
  const midpoints=[];
  for(let i=0;i<pan.mask.length;i++) {
    const x=((i%GRID+.5)*2/GRID-1)*EXTENT, z=((Math.floor(i/GRID)+.5)*2/GRID-1)*EXTENT;
    if(sample(points,x,z).distance>=.181)midpoints.push([x,z]);
  }
  for(let attempt=0;attempt<40&&pan.count<pan.total;attempt++) {
    const cell=pan.mask.findIndex((v,i)=>v&&!pan.oil[i]);
    const x=((cell%GRID+.5)*2/GRID-1)*EXTENT, z=((Math.floor(cell/GRID)+.5)*2/GRID-1)*EXTENT;
    let candidate=null,best=Infinity;
    for(const p of midpoints) {
      const d=Math.hypot(p[0]-x,p[1]-z);
      if(d<best) {best=d;candidate=p;}
    }
    if(attempt%2) move(0,0);
    if(candidate) move(...candidate);
  }
  return {pan,controls};
}

