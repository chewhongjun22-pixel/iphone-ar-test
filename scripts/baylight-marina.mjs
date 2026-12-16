// Rebuild the round navigator chart and the software fallback from the
// same local artwork as the WebGL view. Run after npm run build:web with
// playwright-core and Chrome available. All requests resolve inside web/.
import {gzipSync} from 'node:zlib';
import {bakeTable} from './baylight-table.mjs';
import {chromium} from 'playwright-core';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
const root=resolve('web'),browser=await chromium.launch({
  channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']
});
try{
  const page=await browser.newPage();
  const errors=[];
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(0,700))}});
  await page.route('**/*',async route=>{
    const {pathname,origin}=new URL(route.request().url());
    if(origin!=='https://art.local')return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<script type="importmap">{"imports":{"three":"/vendor/three.module.js","three/addons/utils/BufferGeometryUtils.js":"/vendor/BufferGeometryUtils.js"}}</script>'});
    const file=resolve(root,'.'+pathname);
    if(!file.startsWith(root+sep))return route.abort();
    await route.fulfill({body:await readFile(file),contentType:({js:'text/javascript',json:'application/json',webp:'image/webp',png:'image/png'})[file.split('.').pop()]});
  });
  await page.goto('https://art.local/');
  const coverOnly=process.argv.includes('--cover');
  const tableOnly=coverOnly||process.argv.includes('--table');
  async function store(path,src){
    if(errors.length)throw Error('Rendering failed');
    const raw=Buffer.from(src.split(',')[1],'base64');
    const bytes=path.endsWith('.bin')?gzipSync(raw,{level:9}):raw;
    if(bytes.length<5000)throw Error('Empty '+path);
    await writeFile(resolve(root,'baylight',path),bytes);
    console.log(path,bytes.length);
  }
  if(!tableOnly)await store('marina-relief.png',await page.evaluate(async()=>{
    const T=await import('three');
    const {district,center,orientation,radius}=await import('/baylight/skyline.js');
    const data=await (await fetch('/data/marina.json')).json();
    const {scene,city}=district(data);
    // Avoid antialiasing the height samples. Mixed coverage at a roof edge
    // would create a wall at a height which does not exist in the model.
    const r=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});
    const n=1024;
    const eye=2000,near=1,far=3000;
    const camera=new T.OrthographicCamera(-radius,radius,radius,-radius,near,far);
    camera.position.copy(center);camera.position.y=eye;
    camera.rotation.set(-Math.PI/2,-orientation,0,'YXZ');
    const out=document.createElement('canvas');
    out.width=out.height=n;
    const c=out.getContext('2d',{willReadFrequently:true});
    r.setSize(n,n);
    // Two height layers let the software renderer see through the open
    // spans of the SkyPark, even on a browser with no WebGL support.
    // Reserve black for the bay. Never infer play geometry from a colour.
    scene.traverse(o=>{if(o.isPoints||o.isLine||o.isSprite)o.visible=false});
    const pass=new T.ShaderMaterial({
      uniforms:{under:{value:false}},side:T.DoubleSide,
      vertexShader:`void main(){
        vec3 transformed=position;
        #include <project_vertex>
      }`,
      fragmentShader:`uniform bool under;void main(){
        float h=${(eye-near).toFixed(1)}-gl_FragCoord.z*${(far-near).toFixed(1)};
        if(under && h>192.4)discard;
        gl_FragColor=vec4(vec3((max(h,0.)/1.5+1.)/255.),1.);
      }`
    });
    scene.overrideMaterial=pass;r.setClearColor(0,1);r.render(scene,camera);
    c.drawImage(r.domElement,0,0);
    const heights=c.getImageData(0,0,n,n);
    pass.uniforms.under.value=true;
    r.render(scene,camera);c.drawImage(r.domElement,0,0);
    const lower=c.getImageData(0,0,n,n).data;
    // Separately draw just the water to mark the navigable surface.
    const wet=new T.Scene();wet.background=new T.Color(0);
    for(const layer of [city.layers.water,city.layers.sea])
      wet.add(new T.Mesh(layer.geometry,new T.MeshBasicMaterial({color:0xffffff,side:T.DoubleSide})));
    r.render(wet,camera);c.drawImage(r.domElement,0,0);
    const water=c.getImageData(0,0,n,n).data;
    for(let i=0;i<water.length;i+=4){
      const value=water[i]>150&&heights.data[i]<3?0:Math.max(1,heights.data[i]);
      const x=(i/4%n+.5)*2*radius/n-radius,z=(Math.floor(i/(4*n))+.5)*2*radius/n-radius;
      const east=center.x+x*Math.cos(orientation)-z*Math.sin(orientation);
      const south=center.z+x*Math.sin(orientation)+z*Math.cos(orientation);
      const park=east>22&&east<215&&south>-150&&south<211&&value>129;
      heights.data[i]=value;
      heights.data[i+1]=park?Math.max(1,lower[i]):value;
      heights.data[i+2]=park?129:0;
    }
    c.putImageData(heights,0,0);
    r.dispose();
    return out.toDataURL('image/png');
  }));
  // The map, terrain, model and picker are all from the same bake.
  if(!coverOnly){
    const baked=await page.evaluate(bakeTable);
    console.log(baked.vertices,'vertices,',baked.triangles,'triangles',baked.ranges);
    await store('marina-map.webp',baked.map);
    await store('marina-ground.webp',baked.ground);
    await store('marina-crowns.webp',baked.crowns);
    await store('marina-table.bin',baked.mesh);
  }
  const covers=await page.evaluate(async tableOnly=>{
    const T=await import('three');
    const {landscape}=await import('/baylight/landscape.js');
    const {cameraRig}=await import('/baylight/camera.js');
    const {state}=await import('/baylight/game.js');
    const {loadMarina,tableData}=await import('/baylight/marina.js');
    const {loadReach}=await import('/baylight/reach.js');
    const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
    function cover(land,dx,dy){
      const shot=document.createElement('canvas'),rig=cameraRig(land);
      const scene=landscape(renderer,land,shot);
      scene.resize(912,368);rig.resize(912,368);rig.toggle(true,land.marina?0:1,true);
      // Preserve the original 32° cover framing regardless of drag sensitivity.
      const radians=2*Math.tan(16*Math.PI/180)/368;
      rig.rotate(-dx*radians,dy*radians);rig.update(performance.now(),1);
      scene.render(rig,state(land.marina?'marina':'reach'));
      const image=shot.toDataURL('image/webp',.89);
      scene.dispose();return image;
    }
    const marina=cover({...await loadMarina(),...await tableData()},-97,-4);
    const reach=tableOnly?null:cover(await loadReach(),-75,-7);
    renderer.dispose();
    return {marina,reach};
  },tableOnly);
  await store('marina-view.webp',covers.marina);
  if(covers.reach)await store('reach-view.webp',covers.reach);
}finally{await browser.close()}
