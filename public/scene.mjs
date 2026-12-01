import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EXTENT, GRID, butterScale, oilRadius, outline } from './physics.mjs';

const pi = Math.PI;
const BURNER_CENTER = -.211;
const BURNER_TUBE = .067;
const BURNER_TOP = BURNER_CENTER + BURNER_TUBE;
const PAN_REST_HEIGHT = .114;
const metal = new T.MeshStandardMaterial({color:0x787578, roughness:.25, metalness:.79});
const bronze = new T.MeshStandardMaterial({color:0xb47649, roughness:.34, metalness:.78});
const exterior = new T.MeshStandardMaterial({color:0x202529, roughness:.40, metalness:.48});
const grip = new T.MeshStandardMaterial({color:0x28211d, roughness:.66});
const steel = new T.MeshStandardMaterial({color:0xa99c88, roughness:.28, metalness:.9});
const rim = new T.MeshStandardMaterial({color:0x81756b,roughness:.28,metalness:.80,side:T.DoubleSide});
const copperBand = new T.MeshStandardMaterial({color:0xb17b52,roughness:.33,metalness:.73,side:T.DoubleSide});

function seeded(seed) {
  return () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296);
}

function texture(size, paint, color = true) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  paint(ctx, size);
  const result = new T.CanvasTexture(canvas);
  if (color) result.colorSpace = T.SRGBColorSpace;
  result.anisotropy = 4;
  return result;
}

function woodTexture() {
  return texture(1024, (ctx, n) => {
    const rng = seeded(220), image = ctx.createImageData(n,n);
    const lines = Array.from({length:n+8}, () => rng()-.5);
    for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
      const k = (y*n+x)*4;
      const board = Math.floor(y/(n/6));
      const woodWarp = y + 3.3*Math.sin(x*.009+board*5) + 2*Math.sin(x*.023+y*.012);
      const row = (woodWarp+n)%n;
      const fine = T.MathUtils.lerp(lines[Math.floor(row)], lines[Math.floor(row)+1],row%1);
      const growth = Math.sin(woodWarp*.14+1.8*Math.sin(x*.003+y*.015));
      const silk = Math.sin(woodWarp*1.32+x*.007)*Math.sin(x*.0027+y*.109);
      const joint = y%(n/6)<1.1 ? -19 : 0;
      const shade = growth*7 + fine*30 + silk*5 + (rng()-.5)*10 + joint + (board%3)*4;
      image.data[k] = 127 + shade;
      image.data[k+1] = 77 + shade*.80;
      image.data[k+2] = 46 + shade*.58;
      image.data[k+3] = 255;
    }
    ctx.putImageData(image,0,0);
  });
}

function speckle() {
  return texture(512, (ctx,n) => {
    const rng=seeded(718);
    const pixels=ctx.createImageData(n,n);
    for(let i=0;i<pixels.data.length;i+=4) {
      const random=rng(), v=82+random*22+(random>.985?31:0);
      pixels.data.set([v,v+1,v+1,255],i);
    }
    ctx.putImageData(pixels,0,0);
  });
}

function box(parent, w,h,d,r, material, x,y,z) {
  const mesh = new T.Mesh(new RoundedBoxGeometry(w,h,d,3,r),material);
  mesh.position.set(x,y,z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function torus(parent, radius, tube, material, x,y,z) {
  const mesh = new T.Mesh(new T.TorusGeometry(radius,tube,10,84),material);
  mesh.rotation.x=-pi/2;
  mesh.position.set(x,y,z);
  mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

function plane(parent, w,h, material, x,y,z, horizontal=false) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w,h), material);
  mesh.position.set(x,y,z);
  if(horizontal) mesh.rotation.x=-pi/2;
  mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

function tileTexture() {
  return texture(1024,(ctx,n) => {
    const rng=seeded(9100), h=128, w=256;
    ctx.fillStyle='#a5947d';
    ctx.fillRect(0,0,n,n);
    for(let j=0;j<8;j++) for(let i=-1;i<4;i++) {
      const x=i*w+((j%2)*w/2), y=j*h;
      const value=211+Math.floor(rng()*15);
      const gradient=ctx.createLinearGradient(x,y,x,y+h);
      gradient.addColorStop(0,'rgb(244,235,214)');
      gradient.addColorStop(.075,'rgb('+value+','+(value-4)+','+(value-13)+')');
      gradient.addColorStop(.94,'rgb('+value+','+(value-4)+','+(value-13)+')');
      gradient.addColorStop(1,'#a49784');
      ctx.fillStyle=gradient;
      ctx.beginPath();
      ctx.roundRect(x+3,y+3,w-6,h-6,8);
      ctx.fill();
    }
  });
}

function kitchen(scene) {
  const oak = woodTexture();
  const wood = new T.MeshStandardMaterial({map:oak,bumpMap:oak,bumpScale:.021,roughness:.55,color:0xffe4cd});
  plane(scene,36,13,wood,0,-.56,1.25,true);
  const tiles=tileTexture();
  const ceramic=new T.MeshStandardMaterial({map:tiles,bumpMap:tiles,bumpScale:.047,roughness:.43});
  ceramic.map.wrapS=ceramic.map.wrapT=T.RepeatWrapping;
  ceramic.map.repeat.set(4.2,1.1);
  plane(scene,40,7,ceramic,0,2.9,-4.85);
  box(scene,40,.12,.075,.025,bronze,0,-.48,-4.82);

  const glass=new T.MeshPhysicalMaterial({color:0x1b2024,metalness:.28,roughness:.28,clearcoat:.76,clearcoatRoughness:.32});
  box(scene,5.15,.25,4.95,.14,exterior,0,-.44,.21);
  box(scene,5.03,.09,4.85,.15,glass,0,-.29,.21);
  const groove=new T.MeshStandardMaterial({color:0x47474a,roughness:.56,metalness:.46});
  torus(scene,1.67,BURNER_TUBE,groove,0,BURNER_CENTER,0);
  torus(scene,1.57,.014,bronze,0,-.207,0);
  torus(scene,1.40,.012,groove,0,-.207,0);
  torus(scene,2.03,.009,groove,0,-.239,0);
  const indicator=new T.MeshBasicMaterial({color:0xfa6032});
  box(scene,.10,.015,.032,.007,indicator,1.99,-.235,2.24);
  for(let i=0;i<3;i++) box(scene,.09,.01,.023,.004,steel,1.63-i*.19,-.239,2.24);

  const clothMap=texture(256,(ctx,n)=>{
    ctx.fillStyle='#c9aa84';ctx.fillRect(0,0,n,n);
    for(let i=0;i<n;i+=2) {
      ctx.fillStyle=i%4?'#d3b68f':'#b89a78';
      ctx.fillRect(i,0,1,n);ctx.fillRect(0,i,n,1);
    }
    ctx.fillStyle='#82614a';ctx.fillRect(17,0,4,n);ctx.fillRect(26,0,2,n);
  });
  const linen=new T.MeshStandardMaterial({map:clothMap,bumpMap:clothMap,bumpScale:.012,roughness:.97});
  const towel=new T.Group();
  towel.position.set(-3.05,-.51,.53);
  towel.rotation.y=-.25;
  box(towel,1.02,.088,2.30,.045,linen,0,0,0);
  box(towel,.94,.07,2.20,.032,linen,.03,.046,-.035);
  scene.add(towel);

  const pottery=new T.MeshStandardMaterial({color:0xaf8e6c,roughness:.71});
  const pot=new T.Mesh(new T.LatheGeometry([[.36,0],[.42,.06],[.51,.62],[.50,.69],[.45,.69],[.43,.61]].map(p=>new T.Vector2(...p)),48),pottery);
  pot.position.set(3.04,-.55,-3.41);
  pot.castShadow=true;
  scene.add(pot);
  const soil=new T.MeshStandardMaterial({color:0x30251d,roughness:1});
  const dirt=new T.Mesh(new T.CircleGeometry(.446,36),soil);
  dirt.rotation.x=-pi/2;
  dirt.position.set(3.04,.073,-3.41);
  scene.add(dirt);
  const rng=seeded(1010);
  const leaves=[0x334329,0x3f522e,0x62663e,0x414c36].map(c=>new T.MeshStandardMaterial({color:c,roughness:.74}));
  const leafGeo=new T.SphereGeometry(1,12,8);
  for(let i=0;i<23;i++) {
    const angle=i*2.395, spread=.08+rng()*.51;
    const leaf=new T.Mesh(leafGeo,leaves[i%leaves.length]);
    leaf.position.set(3.04+Math.cos(angle)*spread,.24+rng()*.56,-3.41+Math.sin(angle)*spread);
    leaf.scale.set(.071,.22+rng()*.1,.028);
    leaf.rotation.set(Math.cos(angle)*.73,angle,Math.sin(angle)*.66);
    leaf.castShadow=true;scene.add(leaf);
  }
}

function floorGeometry(points,y) {
  const contour=points.map(([x,z])=>new T.Vector2(x,-z));
  const faces=T.ShapeUtils.triangulateShape(contour,[]);
  const geo=new T.BufferGeometry();
  const positions=points.flatMap(([x,z])=>[x,y,z]);
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(points.flatMap(([x,z])=>[(x+EXTENT)/(2*EXTENT),(z+EXTENT)/(2*EXTENT)]),2));
  const indices=faces.flatMap(([a,b,c])=>{
    const [ax,az]=points[a],[bx,bz]=points[b],[cx,cz]=points[c];
    return (bz-az)*(cx-ax)-(bx-ax)*(cz-az)>0?[a,b,c]:[a,c,b];
  });
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function profileGeometry(points, profile) {
  const positions=[], indices=[], uv=[], n=points.length;
  for(let j=0;j<profile.length;j++) {
    const [offset,height]=profile[j];
    for(let i=0;i<=n;i++) {
      const [x,z]=points[i%n];
      const before=points[(i+n-1)%n], next=points[(i+1)%n];
      const dx=next[0]-before[0], dz=next[1]-before[1];
      const len=Math.hypot(dx,dz);
      positions.push(x+offset*dz/len,height,z-offset*dx/len);
      uv.push(i/n,j/(profile.length-1));
      if(j && i) {
        const a=(j-1)*(n+1)+i-1,b=a+n+1;
        indices.push(a,b,a+1,a+1,b,b+1);
      }
    }
  }
  const result=new T.BufferGeometry();
  result.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  result.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

function profileMesh(pan, points, profile, material) {
  const mesh=new T.Mesh(profileGeometry(points,profile),material);
  mesh.castShadow=mesh.receiveShadow=true;pan.add(mesh);
  return mesh;
}

function filmTexture() {
  const bytes=new Uint8Array(GRID*GRID*4);
  for(let i=0;i<bytes.length;i+=4) bytes[i]=bytes[i+3]=255;
  const map=new T.DataTexture(bytes,GRID,GRID,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  return map;
}

export class KitchenScene {
  constructor(container) {
    this.container=container;
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=T.PCFShadowMap;
    this.renderer.toneMapping=T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.09;
    this.scene=new T.Scene();
    this.scene.background=new T.Color(0x513a2a);
    const environment=new RoomEnvironment();
    const pmrem=new T.PMREMGenerator(this.renderer);
    this.scene.environment=pmrem.fromScene(environment,.06).texture;
    this.scene.environmentIntensity=.85;
    environment.dispose();
    pmrem.dispose();
    this.scene.add(new T.HemisphereLight(0xffebd1,0x655047,1.37));
    const sun=new T.DirectionalLight(0xffe4c4,2.5);
    sun.position.set(-3.8,7,1.1);
    sun.castShadow=true;
    sun.shadow.mapSize.set(1024,1024);
    Object.assign(sun.shadow.camera,{left:-5,right:5,top:6,bottom:-5,near:.2,far:20});
    sun.shadow.bias=-.0004;
    sun.shadow.normalBias=.025;
    sun.shadow.radius=2;
    this.scene.add(sun);
    const fill=new T.DirectionalLight(0xd2e2ff,.67);
    fill.position.set(4,4,-5);this.scene.add(fill);
    kitchen(this.scene);

    this.camera=new T.PerspectiveCamera(38,1,.1,44);
    this.pan=new T.Group();
    this.pan.position.y=PAN_REST_HEIGHT;
    this.scene.add(this.pan);
    const castMap=speckle();
    this.cast=new T.MeshStandardMaterial({map:castMap,bumpMap:castMap,bumpScale:.037,color:0xa7a39c, roughness:.74,metalness:.29,side:T.DoubleSide});
    this.wall=new T.MeshStandardMaterial({map:castMap,bumpMap:castMap,bumpScale:.018,color:0x686765, roughness:.54,metalness:.55,side:T.DoubleSide});
    this.film=texture(512,()=>{},false);
    this.film.flipY=false;
    this.film.minFilter=T.LinearFilter;
    this.film.generateMipmaps=false;
    this.filmContext=this.film.image.getContext('2d');
    this.gaps=filmTexture();
    const oil=new T.MeshPhysicalMaterial({color:0x80531b,roughness:.24,metalness:.37,clearcoat:1,clearcoatRoughness:.15,transparent:true,opacity:.86,depthWrite:false,alphaMap:this.film,polygonOffset:true,polygonOffsetFactor:-1});
    oil.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',[
        '#include <color_fragment>',
        'float wav = sin(vAlphaMapUv.x * 33.0 + cos(vAlphaMapUv.y * 43.0)) * sin(vAlphaMapUv.y * 38.0);',
        'diffuseColor.rgb *= 1.02 + 0.16 * wav;',
      ].join('\n')).replace('#include <alphamap_fragment>',[
        '#include <alphamap_fragment>',
        'diffuseColor.rgb *= 1.0 + 0.42 * smoothstep(0.02, 0.28, diffuseColor.a) * (1.0 - smoothstep(0.3, 0.62, diffuseColor.a));',
      ].join('\n')).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor *= 1.0 + wav * 0.24;');
    };
    this.oilMaterial=oil;
    this.gapMaterial=new T.MeshBasicMaterial({color:0xffeea0,transparent:true,depthWrite:false,alphaMap:this.gaps,opacity:0,toneMapped:false});
    this.kind=-1;
    this.lastCount=-1;
    this.lastHint=false;
    this.result=null;
    this.butter=this.createButter();
    this.pan.add(this.butter);
    this.bubbles=[];
    const bubbleGeo=new T.SphereGeometry(.017,8,5);
    const bubbleMaterial=new T.MeshPhysicalMaterial({color:0xffcb58,roughness:.27,metalness:.51});
    for(let i=0;i<12;i++) {
      const bubble=new T.Mesh(bubbleGeo,bubbleMaterial);
      bubble.visible=false;this.bubbles.push(bubble);this.pan.add(bubble);
    }
    this.mode='home';
    container.replaceChildren(this.renderer.domElement);
    this.resizeObserver=new ResizeObserver(()=>this.resize());
    this.resizeObserver.observe(container);
    container.addEventListener('webglcontextlost',event=>{
      event.preventDefault();
      container.dispatchEvent(new Event('kitchenlost'));
    });
    container.addEventListener('webglcontextrestored',()=>this.render());
    this.renderer.domElement.setAttribute('aria-label','实时 3D 厨房与平底锅');
  }

  createButter() {
    const geo=new RoundedBoxGeometry(.38,.227,.38,5,.057);
    const colors=[], pos=geo.getAttribute('position');
    const gold=new T.Color(0xe69c29), cream=new T.Color(0xffdc64);
    for(let i=0;i<pos.count;i++) {
      const y=pos.getY(i);
      const rgb=gold.clone().lerp(cream,T.MathUtils.smoothstep(y,-.101,.096));
      colors.push(rgb.r,rgb.g,rgb.b);
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const mesh=new T.Mesh(geo,new T.MeshPhysicalMaterial({vertexColors:true,roughness:.32,clearcoat:.72,clearcoatRoughness:.2,sheen:.32,sheenColor:new T.Color(0xffd869)}));
    mesh.castShadow=true;mesh.receiveShadow=true;
    return mesh;
  }

  setMode(mode) {
    this.mode=mode;
    this.resize();
  }

  resize() {
    const {clientWidth:w,clientHeight:h}=this.container;
    if(!w || !h) return;
    const a=w/h, home=this.mode==='home';
    this.renderer.setSize(w,h,false);
    this.camera.aspect=a;
    if(home) {
      this.camera.position.set(3.45,6.15,6.95);
      this.camera.lookAt(-.03,-.12,.12);
      this.camera.fov=40+Math.max(0,.92-a)*16;
    } else {
      this.camera.position.set(0,7.15,7.55);
      this.camera.lookAt(0,-.09,.22);
      this.camera.fov=Math.max(40,T.MathUtils.radToDeg(2*Math.atan(2.49/(10.1*a))));
    }
    this.camera.updateProjectionMatrix();
    this.render();
  }

  usePan(kind) {
    if(this.kind===kind)return;
    this.kind=kind;
    if(this.shell) {
      this.pan.remove(this.shell);
      this.shell.traverse(node=>{if(node.isMesh)node.geometry.dispose();});
    }
    this.shell=new T.Group();
    this.pan.add(this.shell);
    const points=outline(kind);
    const base=new T.Mesh(floorGeometry(points,0),this.cast);
    base.receiveShadow=true;
    this.shell.add(base);
    profileMesh(this.shell,points,[[0,-.007],[.026,.007],[.06,.034],[.104,.096],[.157,.211],[.191,.312],[.192,.328]],this.wall);
    profileMesh(this.shell,points,[[.193,.319],[.205,.348],[.232,.35],[.26,.333],[.263,.31]],rim);
    const lowerShell=profileMesh(this.shell,points,[[.263,.311],[.255,.272],[.212,.137],[.133,.014],[.065,-.075],[-.033,-.098]],exterior);
    this.lowerShell=lowerShell.geometry.getAttribute('position').array;
    profileMesh(this.shell,points,[[.247,.27],[.252,.26],[.241,.227],[.233,.224]],copperBand);
    const bottom=floorGeometry(points,-.096);
    bottom.setIndex(Array.from(bottom.index.array).reverse());
    bottom.computeVertexNormals();
    const underside=new T.Mesh(bottom,exterior);
    this.shell.add(underside);
    const stemZ=Math.max(...points.map(p=>p[1]));
    const mount=box(this.shell,.36,.19,.42,.055,steel,0,.142,stemZ+.23);
    mount.rotation.x=-.16;
    const stem=box(this.shell,.252,.153,1.42,.074,grip,0,.157,stemZ+.988);
    stem.rotation.x=-.038;
    box(this.shell,.255,.046,.12,.019,bronze,0,.24,stemZ+.41);
    box(this.shell,.225,.018,.66,.008,exterior,0,.239,stemZ+1.15);
    for(const x of [-.09,.09]) {
      const rivet=new T.Mesh(new T.SphereGeometry(.042,12,8),metal);
      rivet.position.set(x,.17,stemZ+.08);
      rivet.scale.set(1,1,.46);
      this.shell.add(rivet);
    }
    const film=new T.Mesh(floorGeometry(points,.007),this.oilMaterial);
    film.receiveShadow=true;film.renderOrder=2;this.shell.add(film);
    const hint=new T.Mesh(floorGeometry(points,.009),this.gapMaterial);
    hint.renderOrder=3;this.shell.add(hint);
    this.lastCount=-1;
  }

  draw(state, {hint=false, finishing=0, intro=false} = {}) {
    this.usePan(state.kind);
    const now=performance.now()*.001;
    this.pan.rotation.set(intro?.09:state.tz*.217,intro?-.31:0,intro?-.05:state.tx*-.217);
    this.pan.updateMatrix();
    const rotation=this.pan.matrix.elements;
    let lowest=Infinity;
    for(let i=0;i<this.lowerShell.length;i+=3) {
      const y=rotation[1]*this.lowerShell[i]+rotation[5]*this.lowerShell[i+1]+rotation[9]*this.lowerShell[i+2];
      lowest=Math.min(lowest,y);
    }
    // As the pan tilts down, let the low side pivot just above the burner.
    const height=Math.max(PAN_REST_HEIGHT,BURNER_TOP+.014-lowest);
    this.pan.position.y=height+(finishing>0 ? Math.sin(finishing*pi)*.18 : 0);
    this.butter.rotation.y=state.x*.15+state.z*.22;
    const size=intro?1.46:butterScale(state);
    this.butter.scale.set(size, .32+size*.68, size);
    this.butter.position.set(state.x,.113*this.butter.scale.y,state.z);
    this.butter.visible=finishing<.2;
    this.paintFilm(state);
    if(hint && (this.lastCount!==state.count || this.lastHint!==hint)) {
      const dots=this.gaps.image.data;
      for(let i=0;i<state.mask.length;i++) {
        dots[i*4+1]=state.mask[i]&&!state.oil[i]?220:0;
      }
      this.gaps.needsUpdate=true;
    }
    this.lastCount=state.count;this.lastHint=hint;
    this.gapMaterial.opacity=hint?.37+Math.sin(now*5)*.18:0;
    this.oilMaterial.emissive.setHex(0xffcb69);
    this.oilMaterial.emissiveIntensity=finishing ? Math.sin(finishing*pi)*.68 : 0;
    for(let i=0;i<this.bubbles.length;i++) {
      const b=this.bubbles[i], phase=(now*2.5+i*.373)%1, angle=i*2.381;
      b.visible=state.ticks>0 && finishing===0 && i<8;
      const spread=oilRadius(state)*(.39+phase*.34);
      b.position.set(state.x+Math.cos(angle)*spread,.010+phase*.02,state.z+Math.sin(angle)*spread);
      b.scale.setScalar(Math.sin(phase*pi)*(.54+(i%4)*.18));
    }
    this.render();
  }

  paintFilm(state) {
    const ctx=this.filmContext;
    const size=this.film.image.width;
    const scale=size/(2*EXTENT);
    if(this.filmState!==state) {
      ctx.fillStyle='#000';
      ctx.fillRect(0,0,size,size);
      this.filmState=state;
      this.filmPoint=null;
    }
    const previous=this.filmPoint;
    const radius=oilRadius(state);
    const distance=previous?Math.hypot(state.x-previous.x,state.z-previous.z):0;
    if(previous && distance<.025) return;
    const span=Math.max(1,Math.ceil(distance/.035));
    for(let j=1;j<=span;j++) {
      const progress=j/span;
      const fx=previous?T.MathUtils.lerp(previous.x,state.x,progress):state.x;
      const fz=previous?T.MathUtils.lerp(previous.z,state.z,progress):state.z;
      const r=(previous?T.MathUtils.lerp(previous.radius,radius,progress):radius)*scale;
      const x=(fx+EXTENT)*scale,z=(fz+EXTENT)*scale;
      const glow=ctx.createRadialGradient(x,z,r*.84,x,z,r);
      glow.addColorStop(0,'#fff');
      glow.addColorStop(.72,'rgba(255,255,255,.65)');
      glow.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=glow;
      ctx.fillRect(x-r,z-r,r*2,r*2);
    }
    this.filmPoint={x:state.x,z:state.z,radius};
    this.film.needsUpdate=true;
  }

  render() {
    if(this.container.clientWidth && this.container.clientHeight) this.renderer.render(this.scene,this.camera);
  }
}

