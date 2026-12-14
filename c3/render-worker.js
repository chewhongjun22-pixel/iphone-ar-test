// Only the drawing surface and simulated view parameters cross the thread
// boundary. The race connection and credentials never enter this worker.
let renderer;
const texture=tag=>{
  if(tag!=='canvas')throw Error('Only texture canvases are available offscreen.');
  return new OffscreenCanvas(1,1);
};
self.onmessage=async({data:m})=>{
  try{
    if(m.start){
      const {canvas,config}=m;
      // The shared geometry and vendor drone use DOM canvases for their
      // local textures. Supply the worker equivalent and the actual size
      // and media preferences of the host instead of loading a second page.
      self.document={createElement:texture,createElementNS:(_,tag)=>texture(tag)};
      self.matchMedia=media=>({matches:media.includes('pointer')?config.mobile:config.reduced});
      self.devicePixelRatio=config.density;
      if(!self.requestAnimationFrame)self.requestAnimationFrame=cb=>setTimeout(()=>cb(performance.now()),16);
      canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();postMessage('lost')});
      canvas.addEventListener('webglcontextrestored',()=>{renderer?.restore();postMessage('restored')});
      const {makeScene}=await import('./scene.js');
      renderer=await makeScene(canvas,config);
      postMessage('ready');
    }else{
      self.innerWidth=m.w;self.innerHeight=m.h;self.devicePixelRatio=m.density;
      renderer.draw(m);
      postMessage('frame');
    }
  }catch(error){postMessage({failed:String(error)})}
};
