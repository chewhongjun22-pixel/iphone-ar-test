// Render the original Baylight pieces once into a transparent atlas. The
// two live cameras can then share the same models without redrawing the
// whole city on every simulation frame. Run with playwright-core and Chrome.
import {chromium} from 'playwright-core';
import {readFile,writeFile} from 'node:fs/promises';
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage();
  const modules=['vendor/three.module.js','baylight/pieces.js','baylight/reach.js'];
  await page.route('**/*',async route=>{
    if(route.request().url()==='https://pieces.local/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    const path=modules.find(p=>route.request().url()==='https://pieces.local/'+p);
    if(path)return route.fulfill({contentType:'text/javascript',body:await readFile('web/'+path)});
    return route.abort();
  });
  await page.goto('https://pieces.local/');
  const url=await page.evaluate(async()=>{
    const T=await import('/vendor/three.module.js'),pi=Math.PI,tau=2*pi;
    const size=112,angles=12,rows=20;
    const sheet=document.createElement('canvas');
    sheet.width=angles*size;sheet.height=rows*size;
    const ctx=sheet.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
    renderer.setSize(3*size,3*size);renderer.setClearColor(0,0);
    const scene=new T.Scene(),eye=new T.OrthographicCamera(-2.36,2.36,2.36,-2.36,.1,60);
    scene.add(new T.HemisphereLight(0xe5f6ff,0x9eaec5,1.65));
    function light(color,intensity,x,y,z){
      const lamp=new T.DirectionalLight(color,intensity);
      lamp.position.set(x,y,z);scene.add(lamp);
    }
    light(0xffebd0,2.1,4,5,-4);
    light(0xb9eeff,2.25,-4,3,3);
    const {pieceKit}=await import('/baylight/pieces.js');
    const model=pieceKit();
    const pieces=[0,1,2,6,8];
    const set=[...Array(10)].map((_,i)=>model(i));
    const walkers=[2,8].flatMap(i=>[model(i,1),model(i,-1)]);
    function tile(m,col,row,a,angle){
      scene.add(m);m.rotation.y=-a;
      const bounds=new T.Box3().setFromObject(m),center=bounds.getCenter(new T.Vector3());
      eye.position.set(0,15*Math.sin(angle),15*Math.cos(angle)).add(center);eye.lookAt(center);
      eye.updateMatrixWorld(true);
      renderer.render(scene,eye);
      ctx.drawImage(renderer.domElement,col*size,row*size,size,size);scene.remove(m);
    }
    const swarm=new T.Group();
    for(const [x,z] of [[0,-.9],[-.93,.36],[.93,.36],[0,1.4]]){
      const child=set[1].clone();child.scale.setScalar(.46);child.position.set(x,0,z);swarm.add(child);
    }
    set.forEach((m,i)=>tile(i===1?swarm:m,i,0,pi-.58,.49));
    for(const [index,m] of [...pieces.map(i=>set[i]),...walkers].entries()){
      for(let a=0;a<angles;a++){
        tile(m,a,1+2*index,a*tau/angles,.79);
        tile(m,a,2+2*index,a*tau/angles,.075);
      }
    }
    for(const i of [3,4,5,7,9])tile(set[i],i,19,pi-.4,.88);
    // A borderless tile must never pick up colour from its neighbour.
    const rgba=ctx.getImageData(0,0,sheet.width,sheet.height).data;
    let clipped=0;
    for(let y=0;y<sheet.height;y++)for(let x=0;x<sheet.width;x++){
      if(x%size>0&&x%size<size-1&&y%size>0&&y%size<size-1)continue;
      if(rgba[(x+y*sheet.width)*4+3]>24)clipped++;
    }
    if(clipped)throw Error('Clipped atlas edges: '+clipped);
    return sheet.toDataURL('image/webp',.92);
  });
  if(!url.startsWith('data:image/webp;base64,'))throw Error('Cannot encode the unit atlas');
  const data=Buffer.from(url.split(',')[1],'base64');
  await writeFile('web/baylight/pieces.webp',data);
  console.log('Baylight 112 px pieces, 12 headings, 2 views · '+data.length+' bytes');
}finally{await browser.close()}
