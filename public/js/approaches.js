// Streets and surveyed silhouettes just beyond the north crop. These belong
// to the free camera background. Keep them out of gameplay and AR placement.
import * as T from 'three';
import {approaches,commons,outerBlocks,shores,basins,parkways,greenbelts} from './civic-plan.js';
import {Faces} from './signature.js';

// Close the mainland north of the texture. The other contours are islands.
// Use exactly these rings for freighter and distant building placement too.
const mainland=[...shores[0],shores[0].at(-2),-12000,shores[0][0],-12000];
// Thousands of placements query the same coastline. Group crossing edges by
// north/south strip once, then do the original exact test in that strip.
// Keep each polygon separate so overlapping islands remain land.
function shoreline(ring){
  const bands=new Map();
  for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2){
    const a=ring[i+1],b=ring[j+1];
    if(a===b)continue;
    for(let k=Math.floor(Math.min(a,b)/128);k<=Math.floor(Math.max(a,b)/128);k++){
      if(!bands.has(k))bands.set(k,[]);
      bands.get(k).push(i,j);
    }
  }
  return (x,z,row)=>{
    const edges=bands.get(row);
    let inside=false;
    if(edges)for(let k=0;k<edges.length;k+=2){
      const i=edges[k],j=edges[k+1],a=ring[i+1],b=ring[j+1];
      if((a>z)!==(b>z)&&x<(ring[j]-ring[i])*(z-a)/(b-a)+ring[i])inside=!inside;
    }
    return inside;
  };
}
const coastlines=[mainland,...shores.slice(1)];
const land=coastlines.map(shoreline),water=basins.map(shoreline);
export function dry(x,z){
  const row=Math.floor(z/128);
  for(const test of land)if(test(x,z,row)){
    for(const basin of water)if(basin(x,z,row))return false;
    return true;
  }
  return false;
}

export function backdrop(){
  const canvas=document.createElement('canvas');
  // Eight metres per texel. Black is water, red is land, G/B are roads/parks.
  canvas.width=1792;canvas.height=1024;
  const c=canvas.getContext('2d');
  c.fillStyle='#000';c.fillRect(0,0,1792,1024);
  c.setTransform(.125,0,0,.125,704,448);
  function line(p){
    c.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  }
  function fill(p,colour){
    c.beginPath();line(p);c.closePath();c.fillStyle=colour;c.fill();
  }
  c.save();
  c.beginPath();
  for(const p of coastlines){line(p);c.closePath();}
  c.fillStyle='#f00';c.fill('evenodd');c.clip('evenodd');
  for(const p of greenbelts)fill(p,'#f0f');
  c.beginPath();
  for(const p of parkways)line(p);
  c.lineCap='round';c.lineJoin='round';
  c.lineWidth=39;c.strokeStyle='#f08';c.stroke();
  c.lineWidth=17;c.strokeStyle='#ff0';c.stroke();
  c.restore();
  for(const p of basins)fill(p,'#000');
  const t=new T.CanvasTexture(canvas);
  t.name='Singapore · shoreline';t.flipY=false;
  return t;
}

export function northPaving(){
  const canvas=document.createElement('canvas');
  canvas.width=2048;canvas.height=512;
  const c=canvas.getContext('2d');
  c.fillStyle='#8f9180';c.fillRect(0,0,2048,512);
  c.setTransform(.5,0,0,.5,1088,1120);
  c.lineCap='round';c.lineJoin='round';
  function trace(a,start=0){
    c.moveTo(a[start],a[start+1]);
    for(let i=start+2;i<a.length;i+=2)c.lineTo(a[i],a[i+1]);
  }
  c.beginPath();
  for(const p of commons){trace(p);c.closePath();}
  c.fillStyle='#547442';c.fill();
  // Shade irregular tree clusters along the open reserve near Nicoll Highway.
  let seed=1769;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  for(let i=0;i<5800;i++){
    const x=rnd()*1830-315,z=-1376-rnd()*740;
    if(Math.sin(x*.017+z*.039)+Math.sin(z*.027+.24*x)+Math.sin(.074*x-z*.011)<.26)continue;
    c.fillStyle=rnd()<.62?'#456336':'#657f47';
    c.beginPath();c.arc(x,z,3+rnd()*6,0,Math.PI*2);c.fill();
  }
  for(const [add,shade] of [[18,'#536e42'],[6,'#bdb9a5'],[0,'#51585d']]){
    c.strokeStyle=shade;
    for(const p of approaches){
      c.beginPath();trace(p,1);c.lineWidth=p[0]+add;c.stroke();
    }
  }
  c.beginPath();
  for(const p of approaches)if(p[0]>=10)trace(p,1);
  c.lineWidth=1.2;c.strokeStyle='#919283';c.stroke();
  // Break the grass margins with irregular crowns. These are only painted
  // into the off-course paving and don't add a second draw or shadow pass.
  for(const [width,...p] of approaches){
    if(width<7)continue;
    for(let i=2;i<p.length;i+=2){
      const dx=p[i]-p[i-2],dz=p[i+1]-p[i-1],d=Math.hypot(dx,dz);
      for(let t=7+rnd()*5;t<d-4;t+=7+rnd()*8){
        const side=(width/2+4.5+rnd()*3)*(rnd()<.5?1:-1);
        const x=p[i-2]+(t*dx-side*dz)/d,z=p[i-1]+(t*dz+side*dx)/d;
        const r=3.8+rnd()*3;
        for(const [k,colour] of [[.52,'#374737'],[0,rnd()<.5?'#658043':'#4e683c']]){
          c.fillStyle=colour;c.beginPath();c.arc(x+r*k,z+r*k,r,0,Math.PI*2);c.fill();
        }
      }
    }
  }
  // Project the low-rise shadow masses once into the paving instead of
  // extending the live city shadow atlas beyond the racing area.
  c.fillStyle='rgba(34,47,59,.58)';
  for(const p of outerBlocks){
    c.beginPath();
    c.save();c.translate(p[0]*.66,p[0]*.41);trace(p,1);c.restore();
    c.closePath();c.fill();
  }
  const t=new T.CanvasTexture(canvas);
  t.name='Bugis · paving';t.flipY=false;
  return t;
}

// A single static batch preserves the outline of the actual blocks. Encoding
// one face coordinate in metres keeps the facing and scale of the windows
// independent of screen resolution and camera movement.
export function northSkyline(night,fog){
  const pos=[],uv=[],style=[],indices=[];
  for(const [h,...p] of outerBlocks){
    const pts=[];
    for(let i=0;i<p.length;i+=2)pts.push(new T.Vector2(p[i],p[i+1]));
    const roof=T.ShapeUtils.triangulateShape(pts,[]);
    const first=pos.length/3;
    const key=Math.abs(Math.sin(p[0]+3.7*p[1]));
    for(const a of pts){
      pos.push(a.x,h,a.y);
      uv.push(a.x,a.y);
      style.push(key,1,h);
    }
    for(const [a,b,c] of roof)indices.push(first+a,first+b,first+c);
    for(let i=0;i<pts.length;i++){
      const a=pts[i],b=pts[(i+1)%pts.length],d=a.distanceTo(b),k=pos.length/3;
      if(!d)continue;
      const sun=.58+(.17*(a.y-b.y)+.102*(b.x-a.x))/d;
      pos.push(a.x,-.24,a.y,b.x,-.24,b.y,b.x,h,b.y,a.x,h,a.y);
      uv.push(0,0,d,0,d,h,0,h);
      for(let n=0;n<4;n++)style.push(key,sun,h);
      indices.push(k,k+1,k+2,k,k+2,k+3);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setAttribute('finish',new T.Float32BufferAttribute(style,3));
  g.setIndex(indices);
  const m=new T.ShaderMaterial({
    side:T.DoubleSide,uniforms:{night,...fog},
    vertexShader:`
      attribute vec3 finish;
      varying vec3 colour;
      varying vec2 coord;
      varying float distanceM;
      void main(){
        coord=uv;colour=finish;
        vec4 v=modelViewMatrix*vec4(position,1.);
        distanceM=-v.z;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      uniform float night,uFogNear,uFogFar;
      uniform vec3 uFogColor;
      varying vec3 colour;
      varying vec2 coord;
      varying float distanceM;
      void main(){
        float a=colour.x;
        vec2 f=coord/vec2(2.7,3.61);
        vec2 d=abs(fract(f)-.5);
        vec2 width=max(fwidth(f),vec2(.005));
        vec2 glass=mix(1.-smoothstep(.316-width*.5,.316+width*.5,d),vec2(.632),smoothstep(.27,1.,width));
        float exposure=smoothstep(.0,27.,coord.y);
        vec3 stone=mix(vec3(.298,.291,.265),vec3(.59,.602,.569),a);
        vec3 walls=mix(stone,vec3(.047,.096,.136),glass.x*glass.y);
        walls*=colour.y*(.56+.44*exposure);
        float metal=step(.83,colour.y);
        vec3 roof=mix(vec3(.31,.336,.332),vec3(.465,.419,.357),a);
        float roofTint=.87+.18*sin(.22*coord.x+.59*coord.y);
        if(a>.48&&colour.z<16.)roof=mix(roof,vec3(.292,.073,.029),.73);
        walls=mix(walls,roof*roofTint,metal);
        vec3 late=walls*vec3(.14,.157,.24);
        late+=vec3(.38,.194,.052)*glass.x*glass.y*(1.-metal)*smoothstep(.54,.96,sin(.34*coord.x+.41*coord.y+13.*a));
        float mist=min(.83,smoothstep(uFogNear,uFogFar,distanceM));
        vec3 col=mix(walls,late,night);
        gl_FragColor=vec4(mix(col,uFogColor,mist),1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(g,m);
  mesh.name='Bugis · outer streets';mesh.renderOrder=-966;
  return mesh;
}

// Extend road planting beyond the crop with the same cutout atlas and
// lighting as the playable city. Culling the whole backdrop for tabletop
// mode keeps these instances off the model, even at the lowest tilt.
export function vergeTrees(source){
  const centers=[],tints=[],cells=new Set();
  let seed=992;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const c=new T.Color(),green=[0x607b41,0x48613a,0x416240,0x64904c,0x6e8338];
  function plant(x,z,r){
    if(Math.abs(x)>2530||z>1860||z< -2190||Math.abs(x)<1565&&Math.abs(z)<1389)return;
    const k=Math.floor(x/11)*4096+Math.floor(z/11);
    if(cells.has(k)||!dry(x,z)||!dry(x+r,z+r)||!dry(x-r,z-r))return;
    cells.add(k);
    centers.push(x,7.6+rnd()*2,z,r);
    c.set(green[Math.floor(rnd()*green.length)]);
    tints.push(c.r,c.g,c.b,Math.floor(rnd()*4));
  }
  function run(w,p){
    for(let i=2;i<p.length;i+=2){
      const dx=p[i]-p[i-2],dz=p[i+1]-p[i-1],len=Math.hypot(dx,dz);
      for(let d=5;d<len-4;d+=11+rnd()*10){
        const side=(w*.5+5+rnd()*4)*(rnd()<.5?1:-1);
        plant(p[i-2]+(dx*d-dz*side)/len,p[i-1]+(dz*d+dx*side)/len,4.2+rnd()*4.9);
      }
    }
  }
  for(const [w,...p] of approaches)if(w>6)run(w,p);
  for(const p of parkways)if(p[0]>1558||p[1]>1382)run(17,p);
  for(let j=0;j<1600;j++){
    const x=1558+rnd()*629,z=-941+rnd()*1255;
    if(Math.sin(x*.018+z*.012)+Math.sin(z*.038-x*.003)<-.49)continue;
    plant(x,z,6.7+rnd()*5);
  }
  const geo=new T.InstancedBufferGeometry();
  geo.setAttribute('position',source.geometry.attributes.position);
  geo.setIndex(source.geometry.index);
  geo.setAttribute('stand',new T.InstancedBufferAttribute(new Float32Array(centers),4));
  geo.setAttribute('tint',new T.InstancedBufferAttribute(new Float32Array(tints),4));
  geo.instanceCount=centers.length/4;
  const mesh=new T.Mesh(geo,source.material);
  mesh.name='Trees beyond the table';mesh.frustumCulled=false;
  return mesh;
}

// Off-course scenery aligned to the 330 m pier. The low roofs, road and
// moored liner are a single mesh, omitted from the AR table and flight grid.
export function cruisePier(night){
  const f=new Faces();
  const silver=0xbec6c4,white=0xf7f4eb,navy=0x214454;
  const at=(u,v,h)=>new T.Vector3(100+.586*u-.810*v,h,1961+.810*u+.586*v);
  const slab=(wall,top,u,v,w,d,y,h)=>{
    const corner=(i,k)=>at(u+(i<2?-w:w)/2,v+(i%3===0?-d:d)/2,y+k*h);
    f.quad(top,...[0,1,2,3].map(i=>corner(i,1)));
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      f.quad(wall,corner(i,0),corner(j,0),corner(j,1),corner(i,1));
    }
  };
  slab(0x6d7371,0xbcb5a4,0,0,334,118,-.24,3.07);
  slab(0x708477,0xc1c4bd,-292,1,264,54,-.2,3);
  slab(0x79818a,0x626c72,-290,1,294,34,2.8,.22);
  for(const v of [-9,0,9])slab(white,silver,-290,v,304,1.3,3.02,.16);
  slab(navy,0xbebdb2,-64,1,103,86,2.83,15);
  for(let j=-2;j<=2;j++)slab(silver,0x536579,-65,j*16,83,7,17.83,.53);
  slab(0x536673,0x909c9e,73,0,162,93,2.83,17.4);
  for(let j=-2;j<=2;j++){
    const y=24+Math.abs(j)*.81;
    const roof=(u,z,k)=>at(u,18.6*j+z,k);
    for(const side of [-1,1]){
      f.quad(j%2===0?0xc7c9c4:0xb6bfbf,roof(-13,side*9.3,20.26),roof(-13,0,y),roof(154,0,y),roof(154,side*9.3,20.26));
    }
    f.tri(silver,roof(-13,-9.3,20.26),roof(-13,9.3,20.26),roof(-13,0,y));
    f.tri(silver,roof(154,-9.3,20.26),roof(154,9.3,20.26),roof(154,0,y));
  }
  for(const s of [-1,1]){
    slab(0x697681,0xd7dbd9,205,s*45,77,5,1.3,1.18);
    for(let j=0;j<4;j++)slab(navy,silver,178+j*22,s*45,8,8,-.26,3.47);
  }
  // The last few metres of the Barrage deck lie outside the AR tile.
  // Meet the in-course deck at its east end, then follow the actual path.
  const path=(u,v,h)=>new T.Vector3(1441+.8086*u+.5883*v,h,296.5-.5883*u+.8086*v);
  for(const s of [-1,1]){
    f.quad(silver,path(142.5,s*5.4,5.1),path(180,s*5.4,.41),path(180,s*5.4,1.31),path(142.5,s*5.4,6.37));
  }
  f.quad(white,path(142.5,-5.4,6.37),path(142.5,5.4,6.37),path(180,5.4,1.31),path(180,-5.4,1.31));
  // Wide ledges on the upper decks give a readable contour at distance.
  function liner(c,h,y,w,d,shift=0,taper=.05){
    const point=(t,k)=>{
      const a=t*Math.PI*2;
      const side=Math.sign(Math.sin(a))*Math.pow(Math.abs(Math.sin(a)),.53);
      const fore=Math.cos(a);
      return at(shift+fore*(w/2+k*2),83+side*(d/2+k*.61)*(1-taper*fore),y+h*k);
    };
    f.strip(c,30,point);
    for(let i=0;i<30;i++)f.tri(white,at(shift,83,y+h),point(i/30,1),point((i+1)/30,1));
  }
  liner(0x16334b,11,-.65,299,38,2,.23);
  liner(white,8,10.35,281,35,-2,.16);
  for(let j=0;j<5;j++){
    liner(navy,2.85,18.35+j*4.5,256-6*j,32,-7);
    liner(white,1.65,21.2+j*4.5,258-6*j,32.8,-7);
  }
  liner(white,6,40.85,186,27,-11);
  slab(silver,0x33b3c7,19,83,43,12,46.85,.31);
  slab(0xc45232,navy,-67,83,21,13,46.85,10.21);
  for(const p of [-23,61])f.ring(white,at(p,83,46.85),5.44,8.14,12,2.31);
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.85,side:T.DoubleSide});
  const mesh=f.mesh(mat,'Marina South · cruise pier');
  mesh.onBeforeRender=()=>mat.color.setHex(night.value?0x748bb4:0xffffff);
  return mesh;
}
