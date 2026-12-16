// Water lots and bridges share the town's instanced scenery. A straight
// run has one continuous pair of arches, including across closed tiles.
import {cell,xOf,zOf,paved,sea,bridge,closedRoad} from './city.js';
import {G,DECK} from './model.js';

export const waterLevel=G-.084;
const white=0xe6e5d8,rail=0x36464d,paint=0xe15f36,concrete=0xb9b4ab;
const neighbour=(x,z,n)=>cell(x+[0,1,0,-1][n],z+[1,0,-1,0][n]);

// World-space, mip-filtered ripples work at street and table scale without
// animating or redrawing an otherwise idle editor.
export const canalShader=`
  if(faceDir.y>.98 && abs(geo.y-${waterLevel.toFixed(4)})<.0001){
    vec2 flow=geo.xz*mat2(.88,.47,-.47,.88);
    float rip=texture2D(grainTex,flow*vec2(.21,1.7)+a.rr*.032).r;
    float deep=texture2D(grainTex,geo.xz*.12).b;
    vec3 eye=normalize(cameraPosition-geo);
    float rim=pow(1.-clamp(eye.y,0.,1.),2.);
    vec3 tint=mix(vec3(.018,.108,.146),vec3(.032,.245,.246),smoothstep(.24,.78,deep));
    tint*=.66+.67*rip;
    tint+=vec3(.12,.23,.26)*smoothstep(.71,.81,rip);
    diffuseColor.rgb=mix(tint,vec3(.35,.52,.57),.61*rim);
  }
`;

export function canal(k,cells,i,mini=false){
  const x=xOf(i),z=zOf(i);
  k.place(x,waterLevel,z);
  k.box(0,-.031,0,1,.062,1,0x32798a);
  for(let n=0;n<4;n++){
    const j=neighbour(x,z,n);
    if(sea(cells[j])||mini)continue;
    k.place(x,waterLevel,z,n*Math.PI/2);
    // Quay wall, dark tide mark and cap. Leave the deck entrances level.
    const entrance=paved(cells[j])&&bridge(cells[i]);
    k.box(0,entrance?.027:.045,.488,1,.157,.038,0x827f75);
    k.box(0,.011,.466,1,.024,.012,0x3d5553);
    if(entrance)continue;
    k.box(0,.119,.479,1,.018,.062,concrete);
    for(const s of [-1,1]){
      k.box(s*.27,.059,.463,.038,.114,.017,0x5e615e);
      k.box(s*.27,.134,.484,.036,.031,.038,rail);
      k.box(s*.27,.149,.484,.04,.009,.04,0xffc56c);
    }
  }
  if(bridge(cells[i]))deck(k,cells,i,mini);
}

function axis(cells,x,z){
  const h=paved(cells[cell(x+1,z)])||paved(cells[cell(x-1,z)]);
  const v=paved(cells[cell(x,z+1)])||paved(cells[cell(x,z-1)]);
  if(h&&v)return -1;
  if(h||v)return h?1:0;
  // An isolated bridge initially faces the banks across the water.
  return sea(cells[cell(x+1,z)])&&sea(cells[cell(x-1,z)])?0:1;
}

// Keep a free-walking camera on the actual deck, even on a T junction.
export function onDeck(cells,i,x,z){
  const u=xOf(i),v=zOf(i),a=axis(cells,u,v);
  const dx=x-u,dz=z-v;
  if(a===1)return Math.abs(dz)<.255;
  if(a===0)return Math.abs(dx)<.255;
  const withinX=Math.abs(dx)<.267,withinZ=Math.abs(dz)<.267;
  return withinX&&withinZ||
    withinX&&paved(cells[cell(u,v+Math.sign(dz))])||
    withinZ&&paved(cells[cell(u+Math.sign(dx),v)]);
}

// Street opens at the foot of a span, facing the selected plot.
export function bridgeView(cells,i){
  const x=xOf(i),z=zOf(i);
  let best=null;
  for(const [dx,dz] of [[-1,0],[1,0],[0,-1],[0,1]]){
    let steps=1;
    while(bridge(cells[cell(x+steps*dx,z+steps*dz)]))steps++;
    if(best&&best.steps<=steps)continue;
    if(paved(cells[cell(x+steps*dx,z+steps*dz)]))
      best={x:x+steps*dx,z:z+steps*dz,steps};
  }
  return best;
}

function deck(k,cells,i,mini){
  const x=xOf(i),z=zOf(i),a=axis(cells,x,z),rise=DECK-waterLevel;
  const yaw=a*Math.PI/2;
  k.place(x,DECK,z);
  k.box(0,-rise*.52,0,.405,rise,.17,0x747d7d,yaw);
  k.box(0,-.048,0,.58,.027,.217,0x9b9c96,yaw);
  if(a<0){
    // Joined and branching decks need an open centre on every linked side.
    k.box(0,-.026,0,.634,.044,.634,0x65676a);
    for(let n=0;n<4;n++){
      k.place(x,DECK,z,n*Math.PI/2);
      if(paved(cells[neighbour(x,z,n)])){
        k.box(0,-.026,.407,.634,.044,.186,0x65676a);
        k.box(0,-.002,.41,.011,.003,.116,white);
      }else k.box(0,.032,.302,.62,.068,.025,white);
    }
  }else{
    k.place(x,DECK,z,yaw);
    k.box(0,-.031,0,.632,.032,1,0x90979a);
    k.box(0,-.01,0,.407,.01,1,0x55595c);
    for(const s of [-1,1]){
      k.box(s*.188,-.004,0,.009,.002,1,0xf6c665);
      k.box(s*.257,-.009,0,.106,.035,1,concrete);
      k.box(s*.307,-.035,0,.021,.049,1,rail);
      k.box(s*.297,.016,0,.031,.027,1,white);
      k.box(s*.301,.079,0,.014,.014,1,rail);
      for(let j=0;j<6;j++)k.box(s*.301,.051,(j-2.5)/6,.012,.064,.011,rail);
    }
    for(let j=0;j<4;j++)k.box(0,-.003,(j-1.5)/4,.009,.002,.138,white);
    const continuous=d=>{
      const u=x+d*a,v=z+d*(1-a);
      return bridge(cells[cell(u,v)])&&axis(cells,u,v)===a;
    };
    if(!continuous(-1)){
      let span=1;
      while(continuous(span))span++;
      arch(k,span,mini);
    }
  }
  if(closedRoad(cells[i])){
    for(let n=0;n<4;n++)if(paved(cells[neighbour(x,z,n)])){
      k.place(x,DECK,z,n*Math.PI/2);
      for(let j=-4;j<=4;j++)k.box(.047*j,.037,.332,.047,.081,.052,j%2?white:0xef4e38);
    }
  }
}

function arch(k,length,mini){
  const m=Math.max(10,length*6),w=(length-.092)/m;
  const peak=mini?.294:Math.min(.66,.126+.095*length);
  const height=n=>.075+4*peak*(n/m)*(1-n/m);
  for(const s of [-1,1]){
    const x=s*.265;
    for(let n=0;n<m;n++){
      const u=height(n),v=height(n+1),z=-.454+n*w;
      const tilt=-Math.atan2(v-u,w),d=Math.hypot(w,v-u)+.006;
      k.box(x,(u+v)*.5,z+w*.5,.035,.043,d,paint,0,tilt);
      k.box(x,(u+v)*.5+.023,z+w*.5,.036,.006,d,0xf9aa78,0,tilt);
      if(n)k.box(x,u*.5,z,.009,u,.009,white);
    }
    for(const z of [-.45,length-.55]){
      k.box(x,.052,z,.089,.102,.099,rail);
      k.box(x,.113,z,.057,.034,.061,0xf5d592);
    }
  }
}
