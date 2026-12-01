export const VERSION = 3;
export const HZ = 60;
export const LIMIT = HZ * 360;
export const EXTENT = 2.26;
export const GRID = 76;
export const STAGES = ['圆形锅', '方形锅', '爱心锅'];
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function heart() {
  const result = [[0, -1.045]];
  const curves = [
    [[.32,-1.045],[.39,-1.33],[.56,-1.45]],
    [[.79,-1.61],[1.01,-1.84],[1.36,-1.66]],
    [[2.06,-1.33],[2.11,-.62],[1.82,.02]],
    [[1.49,.72],[.57,1.40],[.18,1.74]],
    [[.065,1.84],[-.065,1.84],[-.18,1.74]],
    [[-.57,1.40],[-1.49,.72],[-1.82,.02]],
    [[-2.11,-.62],[-2.06,-1.33],[-1.36,-1.66]],
    [[-1.01,-1.84],[-.79,-1.61],[-.56,-1.45]],
    [[-.39,-1.33],[-.32,-1.045],[0,-1.045]],
  ];
  for (const [p1,p2,p3] of curves) {
    const p0 = result.at(-1);
    for (let i = 1; i <= 18; i++) {
      const t = i / 18, s = 1 - t;
      result.push(p0.map((v,k) => s**3*v + 3*s*s*t*p1[k] + 3*s*t*t*p2[k] + t**3*p3[k]));
    }
  }
  result.pop();
  return result;
}

const boundary = [0,1].map(kind => Array.from({length:144}, (_,i) => {
  const angle = i * Math.PI / 72;
  const x = Math.cos(angle), z = Math.sin(angle);
  const scale = kind ? 1.72 / (x**6 + z**6)**(1/6) : 1.86;
  return [x*scale,z*scale];
}));
boundary.push(heart());
export const outline = kind => boundary[kind];

export function sample(points, x, z) {
  let inside = false, best = Infinity, nx = 0, nz = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax,az] = points[j], [bx,bz] = points[i];
    const dx = bx - ax, dz = bz - az;
    if ((az > z) !== (bz > z) && x < (bx-ax)*(z-az)/(bz-az)+ax) inside = !inside;
    const t = clamp(((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz),0,1);
    const ex = x-ax-dx*t, ez = z-az-dz*t;
    const d = ex*ex+ez*ez;
    if (d < best) { best = d; nx = ex; nz = ez; }
  }
  const distance = Math.sqrt(best);
  const direction = (inside ? 1 : -1) / (distance || 1);
  return {inside, distance: distance * (inside ? 1 : -1), nx:nx*direction, nz:nz*direction};
}

const span = 2*EXTENT / GRID;
const masks = boundary.map(points => {
  const cells = new Uint8Array(GRID*GRID);
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    cells[j*GRID+i] = Number(sample(points, (i+.5)*span-EXTENT, (j+.5)*span-EXTENT).inside);
  }
  return cells;
});
const totals = masks.map(mask => mask.reduce((sum, value) => sum+value, 0));

export function createPan(kind) {
  const state = {kind,x:0,z:0,vx:0,vz:0,tx:0,tz:0,ticks:0,hit:0,travel:0,
    mask:masks[kind], oil:new Uint8Array(GRID*GRID), total:totals[kind], count:0, lastPaint:0};
  stamp(state, 0, 0);
  return state;
}

function meltProgress(travel) {
  const progress = clamp(travel / 24, 0, 1);
  return progress * progress * (3 - 2 * progress);
}

export const butterScale = state => 1 - .48 * meltProgress(state.travel);
export const oilRadius = state => .36 - .09 * meltProgress(state.travel);
export const wallClearance = state => .139 + .028 * (1 - meltProgress(state.travel));

function stamp(s, x, z) {
  const radius = oilRadius(s);
  const minX = Math.max(0,Math.floor((x-radius+EXTENT)/span));
  const maxX = Math.min(GRID-1,Math.floor((x+radius+EXTENT)/span));
  const minZ = Math.max(0,Math.floor((z-radius+EXTENT)/span));
  const maxZ = Math.min(GRID-1,Math.floor((z+radius+EXTENT)/span));
  for (let j = minZ; j <= maxZ; j++) for (let i = minX; i <= maxX; i++) {
    const k = j*GRID+i;
    if (!s.mask[k] || s.oil[k] || ((i+.5)*span-EXTENT-x)**2 + ((j+.5)*span-EXTENT-z)**2 > radius**2) continue;
    s.oil[k] = 255;
    s.count++;
    s.lastPaint = s.ticks;
  }
}

export function step(s, inputX, inputZ) {
  s.ticks++;
  const length = Math.max(100, Math.hypot(inputX,inputZ));
  s.tx += (inputX/length-s.tx)*.155;
  s.tz += (inputZ/length-s.tz)*.155;
  s.vx = (s.vx + s.tx*8.9/HZ)*.946;
  s.vz = (s.vz + s.tz*8.9/HZ)*.946;
  if (Math.hypot(s.vx,s.vz)<.013 && Math.hypot(s.tx,s.tz)<.018) s.vx = s.vz = 0;
  const startX = s.x, startZ = s.z;
  s.x += s.vx/HZ;
  s.z += s.vz/HZ;
  s.hit = 0;
  const clearance = wallClearance(s);
  for (let tries = 0; tries < 4; tries++) {
    const edge = sample(boundary[s.kind],s.x,s.z);
    if (edge.distance >= clearance-.0001) break;
    if (tries === 3 || !Math.hypot(edge.nx,edge.nz)) { s.x = startX; s.z = startZ; break; }
    s.x += edge.nx*(clearance-edge.distance);
    s.z += edge.nz*(clearance-edge.distance);
    const normalSpeed = s.vx*edge.nx+s.vz*edge.nz;
    if (normalSpeed >= 0) continue;
    s.hit = Math.max(s.hit,-normalSpeed);
    s.vx = (s.vx-edge.nx*normalSpeed*1.13)*.988;
    s.vz = (s.vz-edge.nz*normalSpeed*1.13)*.988;
  }
  s.travel += Math.hypot(s.x-startX,s.z-startZ);
  stamp(s,(startX+s.x)/2,(startZ+s.z)/2);
  stamp(s,s.x,s.z);
}

export function replay(kind, controls) {
  if (!Array.isArray(controls) || !controls.length || controls.length > LIMIT) return null;
  const state = createPan(kind);
  for (const row of controls) {
    if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isInteger)) return null;
    const [n,x,z] = row;
    if (n < 1 || n > LIMIT-state.ticks || Math.abs(x)>100 || Math.abs(z)>100) return null;
    if (!state.ticks && Math.hypot(x,z)<10) return null;
    for (let i = 0; i < n; i++) {
      if (state.count === state.total) return null;
      step(state,x,z);
    }
  }
  return state.count === state.total ? state.ticks : null;
}
