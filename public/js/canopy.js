// Fine foliage between the modelled trees. A shared cutout atlas keeps a
// bay-wide layer of interlocking crowns to one draw, two triangles per tree.
import * as T from 'three';
import {groveSites} from './gardens.js';
import {civicGroves,onPadang,onHelixApproach} from './civic.js';

function stream(seed) {
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}

export function crownAtlas() {
  const size=128, pixels=new Uint8Array(size*size*4*4), random=stream(9227);
  for(let row=0;row<4;row++){
    const depth=new Float32Array(size*size);
    // Spherical tufts form the larger branches. Store depth, leaf variation
    // and coverage independently so the face towards the sun stays bright.
    for(let i=0;i<84;i++){
      const a=random()*Math.PI*2;
      // Split the crown into spreading limbs of different lengths. The
      // four silhouettes stay inside the atlas even at the edges of a tuft.
      const reach=39.6+4.3*Math.sin(3*a+row)+2.9*Math.cos(5*a-2*row);
      const dist=reach*Math.sqrt(random());
      const x=64+Math.cos(a)*dist,y=64+Math.sin(a)*dist;
      const width=7+random()*8, top=Math.sqrt(49*49-dist*dist);
      for(let j=0;j<175;j++){
        const t=random()*Math.PI*2,r=random()*width;
        const u=Math.floor(x+r*Math.cos(t)),v=Math.floor(y+r*Math.sin(t));
        const h=top+Math.sqrt(width*width-r*r)*.91;
        const tone=(.58+random()*.42)*(.6+.4*(1-r/width));
        const radius=random()*1.65+.69;
        for(let ox=-2;ox<=2;ox++)for(let oy=-2;oy<=2;oy++){
          const k=u+ox+(v+oy)*size;
          if(ox*ox+oy*oy>radius*radius || depth[k]>h)continue;
          depth[k]=h;
          const n=(row*size*size+k)*4;
          pixels[n]=Math.min(255,h*4);
          pixels[n+1]=255*tone;
          pixels[n+2]=255*(.4+.6*random());
          pixels[n+3]=255;
        }
      }
    }
  }
  // Bake top illumination and horizontal slope separately. The key light
  // remains on the correct side as the pilot flies around a crown. Depth
  // differences between large and small clusters create shaded pockets.
  for(let y=0;y<4*size;y++)for(let x=0;x<size;x++){
    const k=4*(x+y*size);
    if(!pixels[k+3])continue;
    const depth=(u,v)=>{
      const a=x+u,b=y+v;
      if(a<0||a>=size||(b>>7)!==(y>>7))return 0;
      return pixels[4*(a+b*size)];
    };
    const side=.5+(depth(-3,0)-depth(3,0))*.004;
    const tip=Math.max(-.28,Math.min(.24,(depth(0,-3)-depth(0,3))*.0032));
    const recess=Math.max(0,Math.max(depth(0,8),depth(7,4),depth(-7,4))-pixels[k]);
    const light=(.16+.69*pixels[k+1]/255+tip)*Math.max(.29,1-recess*.011);
    pixels[k+1]=Math.round(255*Math.max(.045,Math.min(1,light)));
    pixels[k+2]=Math.round(255*Math.max(0,Math.min(1,side)));
  }
  const tex=new T.DataTexture(pixels,size,size*4);
  tex.magFilter=T.LinearFilter;
  tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate=true;
  return tex;
}

export function* canopyLayers(group,data,field,terrain,globals,clearance,pathClear,parks,inside,underwater){
  const random=stream(71925);
  const [west,south,east,north]=data.meta.bounds;
  const shore=globals.uShore.value.image;
  const centres=[],tones=[],paint=new T.Color();
  const shades=[0x3c7847,0x538339,0x42773c,0x25624a,0x408149,0x789941,0x2e6953];
  const rainTrees=[0x263d1d,0x284929,0x485c28,0x183829,0x123622,0x324521,0x1b3c22];
  const grid=new Uint8Array(512*512);
  function plant(x,z,kind) {
    if(x<west+10||x>east-10||z<10-north||z>-south-10)return;
    if(onPadang(x,z))return;
    const cell=Math.floor(512*(x-west)/(east-west))+512*Math.floor(512*(z+north)/(north-south));
    if(grid[cell])return;
    const texel=4*(Math.floor(shore.width*(x-west)/(east-west))+
      shore.width*Math.floor(shore.height*(z+north)/(north-south)));
    // No trunks in water, on bridges, in the museum or in the hotel drive.
    if(shore.data[texel+3]||shore.data[texel]>222||field.at(x,z)>0)return;
    // The grove adds its own flower beds and Supertree discs after the
    // district is built. Leave room for the outermost trellises as well.
    if(Math.hypot(x+29,z+233)<54 || (kind!=='rainforest'&&Math.hypot((x-502)*1.17,z-215)<169) ||
       Math.hypot(x-135,z-146)<37 || Math.hypot(x+563,z+316)<21)return;
    const curb=clearance(x,z);
    if(kind==='road'&&(curb<2.6||curb>8.3))return;
    if(kind==='coast'&&(shore.data[texel]<68||shore.data[texel]>198))return;
    // The Crystal Pavilion bridge and the café tables have open approaches.
    if(x>-93&&x<-28&&z>-175&&z<-27&&Math.abs(x+53+.37*(z+120))<11)return;
    if(x>-80&&x<-44&&Math.abs(z+136)<6)return;
    if(kind==='garden'&&!pathClear(x,z,false))return;
    const cbd=x<-425 && x>-1180 && z>-468 && z<680;
    const district=z< -390&&x<745;
    const mature=cbd&&kind==='quay'&&z>-130&&z<88;
    const spreading=district&&(kind==='grove'||kind==='survey'||kind==='garden');
    if((district&&curb<2.35)||underwater(x,z))return;
    // Split the avenues into clumps with gaps for paving and views of the
    // Esplanade foyer. The survey points retain priority over infill.
    const arts=district&&x>-537&&x<-228&&z>-817&&z<-568;
    if(arts&&kind!=='survey'&&Math.sin(x*.078+z*.047)+Math.sin(z*.27-x*.038)<-.38)return;
    const radius=Math.min(2.65+(kind==='rainforest'?2.54:0)+random()*3.56+(arts?2.63:spreading?5.85:district?3.49:mature?3.45:cbd?1.82:0),
      curb+(spreading?4.7:district?3.9:mature?2.6:cbd?1.72:.6));
    if(radius<2.25||field.maxAround(x,z,4)>0)return;
    const height=Math.min(9.72,3.66+.76*radius+random()*1.85);
    const colour=(cbd||district&&random()<.81?rainTrees:shades)[Math.floor(random()*shades.length)];
    paint.set(colour);
    if(district) {
      // Rain trees have deep undersides and yellow-green sunlit tips.
      // Vary the whole crown at the scale of a stand, not per fragment.
      const sunlit=.5+.5*Math.sin(.034*x-.032*z+Math.cos(z*.123));
      // Limit the brightest lime crowns in sunlight and let the darker
      // masses carry warmer olive and slightly bluer reflected shade.
      paint.r=paint.r*(1.46+.58*sunlit)+.039;
      paint.g=Math.min(.228,paint.g*(1.34+.48*sunlit)+.028);
      paint.b=paint.b*(.87+.31*sunlit)+.0082;
    }
    // Keep the lower canopy along the stage steps and the open colonnade.
    // Limits are applied after the random draws to preserve nearby stands.
    if(onHelixApproach(x,z)){random();grid[cell]=1;return;}
    const foyer=x>-536&&x<-428&&z>-570&&z<-528;
    const stage=x>-428&&x<-344&&z>-575&&z<-513;
    const w=foyer?Math.min(radius,3.05):stage?Math.min(radius,4.33):radius;
    const h=foyer?height*.54:stage?height*.75:height;
    if(kind==='rainforest')paint.multiplyScalar(.64);
    centres.push(x,h,z,w);
    tones.push(paint.r,paint.g,paint.b,Math.floor(random()*4));
    terrain.tree(x,z,w*.97,h+Math.max(0,w-5)*1.47);
    grid[cell]=1;
  }
  civicGroves(plant,random);
  yield;
  // Plant both sides of the boulevards first, then the larger park stands.
  for(const {p,w,b} of data.roads) {
    if(b||w<6)continue;
    for(let i=2;i<p.length;i+=2){
      const x=p[i-2],z=-p[i-1],dx=p[i]-x,dz=-p[i+1]-z,len=Math.hypot(dx,dz);
      for(let s=4;s<len;s+=(z< -390&&x<745?6.4:11)+random()*4)for(const side of [-1,1]){
        const d=side*(w*.5+4+random()*2);
        plant(x+(s*dx-d*dz)/len,z+(s*dz+d*dx)/len,'road');
      }
    }
  }
  yield;
  for(const park of parks){
    for(let z=park.minZ;z<park.maxZ;z+=9)for(let x=park.minX;x<park.maxX;x+=9){
      const u=x+random()*9,v=z+random()*9;
      const opening=Math.sin(u*.039+Math.cos(v*.065))+Math.cos(v*.043);
      if((opening>-.44||v< -390&&u<740) && inside(u,v,park))plant(u,v,'garden');
    }
  }
  yield;
  for(let z=-north,row=0;z<-south;z+=11,row++){
    for(let x=west;x<east;x+=11)plant(x+random()*8,z+random()*8,'coast');
    if(row%48===47)yield;
  }
  // Rows between the Shoppes and the boardwalk. Keep the open event plaza,
  // bridge landings and museum approaches clear. The same shore and building
  // tests used elsewhere clip the ends of the planted strips.
  for(const [x,z,toX,toZ] of [[-244,238,-104,84],[-255,230,-129,98],
    [-76,15,-23,-98],[-87,11,-40,-86],[-14,-112,14,-181],[20,-189,75,-214]]){
    const length=Math.hypot(toX-x,toZ-z);
    for(let d=3;d<length;d+=6.7){
      plant(x+(toX-x)*d/length+random()*1.8,z+(toZ-z)*d/length+random()*1.8,'quay');
    }
  }
  // Interlocking crowns around the conservatories soften the isolated
  // model trees at flight altitude, still in one instanced draw.
  for(const park of parks){
    for(let z=Math.max(-288,park.minZ);z<Math.min(570,park.maxZ);z+=6.2){
      for(let x=Math.max(220,park.minX);x<Math.min(940,park.maxX);x+=6.2){
        const u=x+random()*6,v=z+random()*6;
        if(inside(u,v,park))plant(u,v,'garden');
      }
    }
  }

  // Continuous avenues of mature rain trees around Collyer Quay, Marina
  // Boulevard and the post office. Leave the hotel approach and pier open.
  for(const [x,z,u,v] of [
    [-673,-316,-680,-263],[-683,-230,-688,-181],[-663,-316,-683,-202],
    [-738,-284,-774,-238],[-655,-143,-698,-45],[-672,-105,-703,-41],
    [-625,-111,-666,-108],[-647,-83,-673,-37],[-695,-4,-698,58],
    [-628,-130,-579,-259],[-691,189,-709,228],[-710,235,-630,296],
    [-702,248,-565,338],[-658,265,-623,214],[-698,256,-624,339],
    [-647,340,-528,382],[-522,368,-409,407],[-652,374,-555,382],
    [-826,223,-789,300],[-831,176,-878,118],[-896,-117,-859,11],
    [-703,-11,-677,-77],[-693,-21,-673,-93],[-703,-20,-698,-50],
    [-744,-48,-717,-97],[-722,-68,-746,7],[-749,-11,-782,71],
    [-789,35,-772,-63],[-733,48,-753,103],[-707,52,-700,6],
    [-715,159,-706,85],[-785,96,-753,182],[-749,-154,-795,-177],
    [-674,-290,-680,-212],[-641,-194,-627,-218],[-627,-220,-607,-280]
  ]){
    const length=Math.hypot(u-x,v-z);
    for(let d=0;d<length;d+=4.6){
      const a=x+(u-x)*d/length,b=z+(v-z)*d/length;
      for(const side of [-1,1])plant(a+side*4+random()*4,b+random()*8-4,'quay');
    }
  }

  // Clusters of tropical planting around the grove. Preserve the oval
  // footpath, the central lawn and the radial link to the conservatories.
  const crowns=groveSites(data.buildings);
  for(let z=64;z<384;z+=4.9)for(let x=356;x<647;x+=5.4){
    const u=x+random()*5,v=z+random()*5;
    if(Math.hypot((u-502)*1.17,v-215)>169)continue;
    const r=Math.hypot((u-490)*.83,(v-215)*1.16);
    if(Math.abs(r-94)<6||Math.abs(u-502+(v-153)*.6)<5)continue;
    if(r<80&&Math.cos(u*.16+v*.09)+Math.sin(v*.19-u*.071)<.25)continue;
    // Keep crown centres outside the same 4 m cells as the Supertrees.
    if(crowns.some(t=>Math.hypot(u-t.x,v-t.z)<t.h*.36+field.cell))continue;
    if(pathClear(u,v,false))plant(u,v,'rainforest');
  }
  yield;
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  geometry.setIndex([0,1,2,0,2,3]);
  geometry.setAttribute('stand',new T.InstancedBufferAttribute(new Float32Array(centres),4));
  geometry.setAttribute('tint',new T.InstancedBufferAttribute(new Float32Array(tones),4));
  geometry.instanceCount=centres.length/4;
  const uDusk={value:0};
  const material=new T.ShaderMaterial({
    uniforms:{...globals,...terrain.uniforms,uDusk,crowns:{value:crownAtlas()}},
    vertexShader:`
      attribute vec4 stand,tint;
      uniform sampler2D uDistrict;
      uniform vec4 uBounds;
      varying vec3 shade;
      varying vec4 uvTree;
      varying float light,side;
      void main(){
        float crownHeight=stand.y+max(0.,stand.w-5.)*1.47;
        vec3 anchor=vec3(stand.x,crownHeight*.51,stand.z);
        vec4 mv=modelViewMatrix*vec4(anchor,1.);
        float up=clamp((cameraPosition.y-stand.y)/max(.001,-mv.z),0.,1.);
        mv.xy+=position.xy*vec2(stand.w,mix(crownHeight*.516,stand.w,up));
        gl_Position=projectionMatrix*mv;
        uvTree=vec4(position.xy,tint.a,up);
        vec2 uv=(stand.xz-uBounds.xy)/(uBounds.zw-uBounds.xy);
        light=texture2D(uDistrict,uv).r;
        side=dot(vec2(viewMatrix[0].x,viewMatrix[2].x),vec2(-.85,-.527));
        shade=tint.rgb;
      }`,
    fragmentShader:`
      uniform sampler2D crowns;
      uniform vec3 uFogColor;
      uniform float uFogNear,uFogFar,uDusk;
      varying vec3 shade;
      varying vec4 uvTree;
      varying float light,side;
      void main(){
        vec2 st=uvTree.xy;
        float lift=.18*(1.-uvTree.w);
        vec2 uv=vec2(.5+.5*st.x,(.5+.5*st.y-lift)/(1.-lift));
        vec4 leaf=texture2D(crowns,vec2(uv.x,(max(.002,uv.y)+uvTree.z)*.25));
        float trunk=step(abs(st.x),.042-.02*st.y)*step(st.y,-.14);
        if(leaf.a<.48 && trunk<.5)discard;
        // Clear texels carry no light. Undo their contribution to the
        // mip-filtered colour before shading the edges of small trees.
        leaf.rgb/=max(.48,leaf.a);
        float exposure=clamp(.33+.47*st.y+.39*side*st.x+.28*leaf.r-.37*light
                      +.63*side*(leaf.b-.5)+.55*(leaf.g-.43),.05,1.);
        vec3 col=shade*mix(vec3(.14,.24,.43),vec3(1.4,1.19,.77),exposure);
        col*=.091+2.93*leaf.g*leaf.g+.19*leaf.g;
        col+=vec3(.064,.069,.026)*exposure*smoothstep(.62,.91,leaf.g);
        if(leaf.a<.48)col=vec3(.09,.061,.041);
        col*=mix(vec3(1.),vec3(.17,.26,.42),uDusk);
        gl_FragColor=vec4(mix(col,uFogColor,smoothstep(uFogNear,uFogFar,1./gl_FragCoord.w)),1.);
        #include <colorspace_fragment>
      }`
  });
  const layer=new T.Mesh(geometry,material);
  layer.name='Bay canopy';layer.frustumCulled=false;
  group.add(layer);
  return night=>{uDusk.value=+night};
}
