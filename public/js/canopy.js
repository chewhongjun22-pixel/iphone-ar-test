// Fine foliage between the modelled trees. A shared cutout atlas keeps a
// bay-wide layer of interlocking crowns to one draw, two triangles per tree.
import * as T from 'three';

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
      const a=random()*Math.PI*2,dist=43*Math.sqrt(random());
      const x=64+Math.cos(a)*dist,y=64+Math.sin(a)*dist;
      const width=8+random()*10, top=Math.sqrt(49*49-dist*dist);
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
  const tex=new T.DataTexture(pixels,size,size*4);
  tex.magFilter=T.LinearFilter;
  tex.minFilter=T.LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate=true;
  return tex;
}

export function canopy(group,data,field,terrain,globals,clearance,pathClear,parks,inside){
  const random=stream(71925);
  const [west,south,east,north]=data.meta.bounds;
  const shore=globals.uShore.value.image;
  const centres=[],tones=[],paint=new T.Color();
  const shades=[0x3c7847,0x538339,0x42773c,0x25624a,0x408149,0x789941,0x2e6953];
  const grid=new Uint8Array(512*512);
  function plant(x,z,kind) {
    if(x<west+10||x>east-10||z<10-north||z>-south-10)return;
    const cell=Math.floor(512*(x-west)/(east-west))+512*Math.floor(512*(z+north)/(north-south));
    if(grid[cell])return;
    const texel=4*(Math.floor(shore.width*(x-west)/(east-west))+
      shore.width*Math.floor(shore.height*(z+north)/(north-south)));
    // No trunks in water, on bridges, in the museum or in the hotel drive.
    if(shore.data[texel+3]||shore.data[texel]>222||field.at(x,z)>0)return;
    // The grove adds its own flower beds and Supertree discs after the
    // district is built. Leave room for the outermost trellises as well.
    if(Math.hypot(x+29,z+233)<54 || Math.hypot((x-502)*1.17,z-215)<169 ||
       Math.hypot(x-135,z-146)<37 || Math.hypot(x+563,z+316)<21)return;
    const curb=clearance(x,z);
    if(kind==='road'&&(curb<2.6||curb>8.3))return;
    if(kind==='coast'&&(shore.data[texel]<68||shore.data[texel]>198))return;
    // The Crystal Pavilion bridge and the café tables have open approaches.
    if(x>-93&&x<-28&&z>-175&&z<-27&&Math.abs(x+53+.37*(z+120))<11)return;
    if(x>-80&&x<-44&&Math.abs(z+136)<6)return;
    if(kind==='garden'&&!pathClear(x,z,false))return;
    const radius=Math.min(2.65+random()*3.56,curb+.6);
    if(radius<2.25||field.maxAround(x,z,4)>0)return;
    const height=Math.min(9.72,3.66+.76*radius+random()*1.85);
    const colour=shades[Math.floor(random()*shades.length)];
    paint.set(colour);
    centres.push(x,height,z,radius);
    tones.push(paint.r,paint.g,paint.b,Math.floor(random()*4));
    terrain.tree(x,z,radius*.92,height);
    grid[cell]=1;
  }
  // Plant both sides of the boulevards first, then the larger park stands.
  for(const {p,w,b} of data.roads) {
    if(b||w<6)continue;
    for(let i=2;i<p.length;i+=2){
      const x=p[i-2],z=-p[i-1],dx=p[i]-x,dz=-p[i+1]-z,len=Math.hypot(dx,dz);
      for(let s=4;s<len;s+=11+random()*4)for(const side of [-1,1]){
        const d=side*(w*.5+4+random()*2);
        plant(x+(s*dx-d*dz)/len,z+(s*dz+d*dx)/len,'road');
      }
    }
  }
  for(const park of parks){
    for(let z=park.minZ;z<park.maxZ;z+=9)for(let x=park.minX;x<park.maxX;x+=9){
      const u=x+random()*9,v=z+random()*9;
      const opening=Math.sin(u*.039+Math.cos(v*.065))+Math.cos(v*.043);
      if(opening>-.44 && inside(u,v,park))plant(u,v,'garden');
    }
  }
  for(let z=-north;z<-south;z+=11)for(let x=west;x<east;x+=11){
    plant(x+random()*8,z+random()*8,'coast');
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
        vec3 anchor=vec3(stand.x,stand.y*.51,stand.z);
        vec4 mv=modelViewMatrix*vec4(anchor,1.);
        float up=clamp((cameraPosition.y-stand.y)/max(.001,-mv.z),0.,1.);
        mv.xy+=position.xy*vec2(stand.w,mix(stand.y*.516,stand.w,up));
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
        float exposure=clamp(.39+.49*st.y+.54*side*st.x+.4*leaf.r-.32*light,.05,1.);
        vec3 col=shade*mix(vec3(.19,.34,.53),vec3(1.26,1.16,.73),exposure);
        col*=.1+1.17*leaf.g+.42*leaf.b;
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
