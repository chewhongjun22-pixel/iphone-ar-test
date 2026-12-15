// Offline only. Project the actual Skyport geometry onto a textured dial.
// Major structures are independent 3D triangles, including the void below
// the SkyPark. Fine street furniture and paving are baked into the ground.
// Run via "node scripts/baylight-marina.mjs --table" with Chrome available.
export async function bakeTable(){
  const T=await import('three');
  const {district,center,orientation,radius,turn}=await import('/baylight/skyline.js');
  const {createWaterfront}=await import('/skyport/waterfront.js');
  const data=await (await fetch('/data/marina.json')).json();
  const {scene,city}=district(data);
  const harbour=createWaterfront(scene,city,data);
  harbour.setNight(false);harbour.update(14,true);
  const n=2048,r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  r.setSize(n,n);
  const camera=new T.OrthographicCamera(-radius,radius,radius,-radius,1,3000);
  camera.position.copy(center);camera.position.y=2000;
  camera.rotation.set(-Math.PI/2,-orientation,0,'YXZ');
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=n;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  // Keep the flight shader's daylight water, shoals and sun atlas. A small
  // contrast boost helps the course read on the downsampled table texture.
  const sea=city.layers.water.material,compile=sea.onBeforeCompile;
  sea.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    const anchor='gl_FragColor=vec4(distanceColor';
    if(!shader.fragmentShader.includes(anchor))throw Error('Water shader changed');
    shader.fragmentShader=shader.fragmentShader.replace(anchor,`
      distanceColor=col*vec3(.93,.89,.94)*(1.-.17*shadow)*(1.+.10*crest);
    `+anchor);
  };
  const levels=new Image();
  levels.src='/baylight/marina-relief.png';await levels.decode();
  const side=levels.width;
  ctx.drawImage(levels,0,0);
  const heights=ctx.getImageData(0,0,side,side).data;
  const level=(x,z)=>heights[(Math.max(0,Math.min(side-1,z))*side+Math.max(0,Math.min(side-1,x)))*4]*1.5;
  const clamp=t=>Math.max(0,Math.min(255,Math.round(t)));
  function image(size,quality){
    r.render(scene,camera);ctx.drawImage(r.domElement,0,0);
    const pixels=ctx.getImageData(0,0,n,n),c=pixels.data;
    // Ground contact from the actual surrounding heights. A small nearby
    // wall and a distant skyscraper cast different amounts of ambient shade.
    const shade=new Float32Array(side*side);
    for(let z=0;z<side;z++)for(let x=0;x<side;x++){
      let occ=0;
      for(const d of [2,6,16,42]){
        const obstruction=(u,v)=>Math.min(1,Math.max(0,(level(u,v)-3)/(d*3)));
        occ+=obstruction(x+d,z)+obstruction(x-d,z)+obstruction(x,z+d)+obstruction(x,z-d);
      }
      shade[z*side+x]=1-occ*.026;
    }
    for(let j=0,k=0;j<n;j++){
      for(let i=0;i<n;i++,k+=4){
        const x=i/n-.5,y=j/n-.5;
        if(x*x+y*y>.253){c[k]=14;c[k+1]=36;c[k+2]=46;continue}
        const a=Math.floor(i*side/n),b=Math.floor(j*side/n);
        const s=shade[b*side+a],shadeBlue=(1-s)*40;
        const l=(c[k]*.25+c[k+1]*.62+c[k+2]*.13);
        c[k]=clamp((l+(c[k]-l)*1.22)*s*1.065+1);
        c[k+1]=clamp((l+(c[k+1]-l)*1.15)*s*1.05+shadeBlue*.57);
        c[k+2]=clamp((l+(c[k+2]-l)*1.04)*s*1.026+shadeBlue+1);
      }
    }
    ctx.putImageData(pixels,0,0);
    const target=document.createElement('canvas');
    target.width=target.height=size;
    const painter=target.getContext('2d');
    painter.imageSmoothingQuality='high';painter.drawImage(canvas,0,0,size,size);
    return target.toDataURL('image/webp',quality);
  }
  const map=image(1024,.81);
  const uniforms={};
  city.layers.buildings.material[0].onBeforeCompile({uniforms},r);
  const glass=uniforms.uGlazing.value.image;
  // Keep all generated trees for the ground texture and their reduced
  // crown silhouettes for real parallax at grazing angles.
  const trees=city.group.getObjectByName('Gardens and street trees');
  const structures=[];
  scene.traverseVisible(o=>{
    if(!o.isMesh)return;
    const name=o.name;
    if(/^(buildings$|roofscape$|Civic District|Fullerton · |Pavilion · |Flyer · |Merlion · |Bay architecture • |crownLights)/.test(name)){
      structures.push(o);
    }
  });
  for(const o of structures)o.visible=false;
  const ground=image(1536,.84);
  city.setEconomy(true);
  const boats=scene.getObjectByName('Bay and river traffic').children.find(o=>o.isInstancedMesh&&o.visible&&o.material.isMeshStandardMaterial);
  structures.push(trees,city.layers.roads,boats,city.layers.water,city.layers.sea);
  r.dispose();
  // Store display RGB plus finish. Named curtain walls use the same four
  // bytes for the reflection row, bay width, storey height and facade style.
  // Coordinates are in eighths of a metre in board-local axes.
  const pos=[],paint=[],mirror=[],table=[],detail=[],horizon=[],water=[],seen=new Map();
  const inverse=turn.clone().invert();
  function vertex(v){
    if(v.id!==undefined)return v.id;
    const key=[...v.position,...v.color].join('/');
    const existing=seen.get(key);
    if(existing!==undefined)return v.id=existing;
    v.id=seen.size;seen.set(key,v.id);
    pos.push(...v.position);paint.push(...v.color);
    return v.id;
  }
  // Fine architectural details along the water need to read even when
  // the player is looking at the entire island. Test in survey coordinates.
  const [museumX,museumZ]=data.landmarks.artScience;
  const outlines=[data.landmarks.helix,...data.buildings.filter(o=>
    /^Esplanade (Concert Hall|Theatre)$|^Cloud Forest$|^Flower Dome$/.test(o.n)).map(o=>o.p)];
  const features=outlines.map(p=>{
    const x=p.filter((_,i)=>!(i%2)),z=p.filter((_,i)=>i%2);
    return [Math.min(...x)-15,Math.max(...x)+15,Math.min(...z)-15,Math.max(...z)+15];
  });
  const a=new T.Vector3(),b=new T.Vector3(),cross=new T.Vector3(),matrix=new T.Matrix4();
  const instance=new T.Matrix4(),color=new T.Color();
  for(const mesh of structures){
    const {geometry:g}=mesh,name=mesh===boats?'Boats':mesh.name,attrs=g.attributes,idx=g.index?.array;
    if(!attrs.position||/lights|signs|lamp|shade|warm|spray|pool of foam/i.test(name))continue;
    const count=idx?.length??attrs.position.count;
    const tree=mesh===trees,wall=name==='buildings';
    const suites=name.endsWith('• rooms');
    const wet=mesh===city.layers.water||mesh===city.layers.sea;
    const roadway=mesh===city.layers.roads;
    const hero=/Merlion|Boats|Flyer/.test(name),signature=name.startsWith('Bay architecture');
    const min=tree||wet?0:/fountain arc/.test(name)?.001:hero?.042:/roofscape|Fullerton/.test(name)?1.45:.32;
    for(let m=0;m<(mesh.isInstancedMesh?mesh.count:1);m++){
      matrix.copy(mesh.matrixWorld);
      if(mesh.isInstancedMesh){mesh.getMatrixAt(m,instance);matrix.multiply(instance)}
      const points=[];
      function point(i){
        if(points[i])return points[i];
        const p=new T.Vector3().fromBufferAttribute(attrs.position,i).applyMatrix4(matrix).sub(center).applyQuaternion(inverse);
        const {x,y,z}=p;
        if(attrs.color)color.fromBufferAttribute(attrs.color,i);
        else color.copy(mesh.material.color||new T.Color('#eeffff'));
        color.convertLinearToSRGB();
        const kind=tree?3:wall?(attrs.normal.getY(i)>.7?2:1):/glazing|glass|panes|rooms/.test(name)?4:0;
        // Preserve each named tower's actual glazing tint and floor pitch.
        let finish=roadway?5:kind,profile;
        if(kind===1){
          const frontage=attrs.frontage;
          if(frontage.getX(i)){
            profile=[frontage.getW(i),frontage.getY(i),frontage.getZ(i),10+frontage.getX(i)];
          }else{
            const rise=attrs.edge.getW(i);
            const seed=attrs.seed.getX(i);
            color.lerp(new T.Color().setRGB(.17+seed*.18,.29+seed*.19,.38+seed*.21),rise>44?.76:.22);
            finish=rise>44?8:1;
          }
        }else if(suites){
          color.setRGB(.166,.32,.425);
          finish=6;
        }
        const u=Math.round((.5+x/(2*radius))*side),v=Math.round((.5+z/(2*radius))*side);
        const block=(dx,dz)=>Math.max(0,Math.min(1,(level(u+dx,v+dz)-y-2)/55));
        const ao=1-(block(13,0)+block(-13,0)+block(0,13)+block(0,-13))*.049;
        const tint=[color.r,color.g,color.b].map(value=>clamp(value*ao*255)&248);
        const scale=tree||wall||wet||mesh===boats||name.startsWith('Merlion')?8:4;
        const landmark=signature&&features.some(([l,r,b,t])=>{
          const a=attrs.position.getX(i),v=-attrs.position.getZ(i);
          return a>=l&&a<=r&&v>=b&&v<=t;
        });
        // Painted roof and platform details can sit less than .25 m above
        // the base. Preserve their full vertical resolution in both views.
        const q=v=>Math.round(v*scale)*(8/scale);
        return points[i]={p,landmark,position:[q(x),Math.round(y*8),q(z)],color:profile||[...tint,finish]};
      }
      // All 18 suites in each row share a planar glass panel. The
      // table shader draws the window grid across a single pair of triangles.
      if(suites){
        const row=18*6;
        if(count%row)throw Error('Unexpected suite layout');
        for(let i=0;i<count;i+=row){
          const left=point(idx[i]),right=point(idx[i+row-5]);
          const top=point(idx[i+row-4]),end=point(idx[i+5]);
          mirror.push(vertex(left),vertex(right),vertex(top),vertex(left),vertex(top),vertex(end));
        }
        continue;
      }
      for(let i=0;i<count;i+=3){
        const u=point(idx?idx[i]:i),v=point(idx?idx[i+1]:i+1),w=point(idx?idx[i+2]:i+2);
        if(wet){water.push(vertex(u),vertex(v),vertex(w));continue}
        const top=Math.max(u.p.y,v.p.y,w.p.y);
        if(top<(roadway?2:.5))continue;
        const dx=Math.max(0,Math.min(u.p.x,v.p.x,w.p.x),-Math.max(u.p.x,v.p.x,w.p.x));
        const dz=Math.max(0,Math.min(u.p.z,v.p.z,w.p.z),-Math.max(u.p.z,v.p.z,w.p.z));
        const far=dx*dx+dz*dz>radius*radius;
        if(far&&(!wall||top<38))continue;
        const area=cross.crossVectors(a.subVectors(v.p,u.p),b.subVectors(w.p,u.p)).length()*.5;
        if(area<min)continue;
        // Keep small subpixel fittings for a close-up. They use the same
        // vertex buffer as the model's silhouette. Change just the draw range.
        const keep=tree||wall||u.landmark||area>=(hero?.55:signature?1.9:3.8);
        // Reserve the first range for the water reflection. Keep walls,
        // piers, major roof planes and the wheel. Railings and small
        // fittings are below a texel in the rippled reflection.
        const museum=signature&&Math.hypot(attrs.position.getX(idx?idx[i]:i)-museumX,
          attrs.position.getZ(idx?idx[i]:i)+museumZ)<57;
        const reflect=wall||roadway||museum||area>28||signature&&area>8||hero&&area>1.2;
        const batch=far?horizon:!keep?detail:reflect?mirror:table;
        const l=vertex(u),q=vertex(v),t=vertex(w);
        if(l!==q&&q!==t&&l!==t)batch.push(l,q,t);
      }
    }
  }
  // Keep the flight canopy's real coordinates, tint and four different
  // crowns. The overview already has them baked into the paving, so only
  // the water-level range needs the upright, view-facing silhouettes.
  const {stand,tint}=city.group.getObjectByName('Bay canopy').geometry.attributes;
  const shoreTrees=[];
  for(let i=0;i<stand.count;i++){
    const p=new T.Vector3().fromBufferAttribute(stand,i).sub(center).applyQuaternion(inverse);
    const r=stand.getW(i),d=Math.hypot(p.x,p.z);
    if(d<1||d>760)continue;
    // Favour trees visible from the basin, including those flanking a
    // street that opens on the waterfront. Leave deep parks in the chart.
    const u=(.5+p.x/(2*radius))*side,v=(.5+p.z/(2*radius))*side;
    for(let m=8;m<=200;m+=8){
      const k=m*side/(2*radius*d);
      if(level(Math.floor(u-p.x*k),Math.floor(v-p.z*k)))continue;
      shoreTrees.push({i,p,r,score:m-2*r+d*.19});
      break;
    }
  }
  const chosen=shoreTrees.sort((a,b)=>a.score-b.score).slice(0,1750).sort((a,b)=>a.i-b.i);
  for(const {i,p,r} of chosen){
    const h=p.y+Math.max(0,r-5)*1.47;
    color.fromBufferAttribute(tint,i).convertLinearToSRGB();
    // Finish 7 stores half-width in eighths, side in the high bit, green
    // intensity and the row of the crown atlas. The trunk stays rooted.
    function corner(right,top){
      const position=[Math.round(p.x*8),top?Math.round(h*8):0,Math.round(p.z*8)];
      const width=Math.min(127,Math.round(r*8));
      return vertex({position,color:[width+128*right,clamp(color.g*255),tint.getW(i),7]});
    }
    const a=corner(0,0),b=corner(1,0),c=corner(1,1),d=corner(0,1);
    horizon.push(a,b,c,a,c,d);
  }
  // Downsample the same generated leaf atlas offline. Avoid generating
  // tens of thousands of leaf samples on the phone's main thread.
  const {crownAtlas}=await import('/skyport/canopy.js');
  const atlas=crownAtlas(),src=atlas.image,leaves=document.createElement('canvas');
  const patch=ctx.createImageData(src.width,src.height);
  patch.data.set(src.data);ctx.putImageData(patch,0,0);
  leaves.width=64;leaves.height=256;
  leaves.getContext('2d').drawImage(canvas,0,0,src.width,src.height,0,0,64,256);
  const crowns=leaves.toDataURL('image/webp',.89);
  atlas.dispose();
  if(!pos.every(x=>x>=-32768&&x<=32767))throw Error('Table outside coordinate limits');
  const board=mirror.length+table.length;
  const vertices=pos.length/3,ids=mirror.concat(table,detail,horizon,water);
  // BAY3 stores the original glass probes once. No skyline tracing or
  // texture generation in the browser, even when the user changes cameras.
  const offset=36+glass.data.length;
  const mesh=new ArrayBuffer(offset+pos.length*2+paint.length+ids.length*4+(vertices%2)*2);
  new Uint32Array(mesh,0,9).set([0x33594142,vertices,ids.length,board,board+detail.length,
    ids.length-water.length,glass.width,glass.height,mirror.length]);
  new Uint8Array(mesh,36,glass.data.length).set(glass.data);
  const xyz=new Int16Array(mesh,offset,pos.length);
  for(let i=0;i<vertices;i++)for(let dim=0;dim<3;dim++){
    const k=i*3+dim;
    xyz[dim*vertices+i]=pos[k]-(pos[k-3]||0);
  }
  new Uint8Array(mesh,offset+pos.length*2,paint.length).set(paint);
  const index=new Uint32Array(mesh,mesh.byteLength-ids.length*4);
  for(let i=0;i<ids.length;i++)index[i]=ids[i]-(ids[i-1]||0);
  const uri=await new Promise(resolve=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);
    reader.readAsDataURL(new Blob([mesh]));
  });
  return {map,ground,crowns,mesh:uri,vertices,triangles:ids.length/3,ranges:{reflection:mirror.length/3,table:board/3,detail:detail.length/3,horizon:horizon.length/3,water:water.length/3}};
}
