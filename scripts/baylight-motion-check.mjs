// Compare C3 and the player with identical input. Observe the real scene
// copies and the transform used to draw the steering chart. No test hooks
// in the game or artificial game clock. Requires optional playwright-core.
import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';

const [origin='http://127.0.0.1:8836',dir='smoke-out/motion',mode='desktop']=process.argv.slice(2);
const mobile=mode.includes('phone'),safari=mode.includes('webkit');
const browser=safari?await webkit.launch():await chromium.launch({
  channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio','--enable-unsafe-swiftshader']
});
const page=await browser.newPage({
  ...mobile?{...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:2}:{viewport:{width:2160,height:1160}},
  serviceWorkers:'block',reducedMotion:mode.includes('reduce')?'reduce':'no-preference'
});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
await mkdir(dir,{recursive:true});
await page.addInitScript(()=>{
  const api=CanvasRenderingContext2D.prototype,draw=api.drawImage;
  const log=window.motionLog={frames:[],angles:[],pointer:0};
  addEventListener('pointerdown',e=>log.pointer=e.pointerId,true);
  api.drawImage=function(image,...args){
    if(this.canvas.id==='sea'&&image instanceof HTMLCanvasElement){
      log.frames.push([performance.now(),args.length===8?args[2]:image.width]);
    }
    if(this.canvas.id==='motion'&&args.length===4&&args[0]<=-1&&args[1]===args[0]&&args[2]===-2*args[0]&&args[3]===args[2]){
      const {a,b,e,f}=this.getTransform();
      log.angles.push([performance.now(),Math.atan2(-b,a),e,f]);
    }
    return draw.call(this,image,...args);
  };
});
const pose=()=>page.evaluate(()=>motionLog.angles.at(-1).slice(1));
const samples={};
async function measure(name,action){
  const before=await pose();
  await page.evaluate(()=>{motionLog.frames=[];motionLog.angles=[]});
  const inputs=await action();
  const {frames,angles}=await page.evaluate(()=>motionLog);
  assert.ok(frames.length>=2&&angles.length>=2,name+' did not update the camera');
  const gaps=frames.slice(1).map(([at],i)=>at-frames[i][0]).sort((a,b)=>a-b);
  const p=q=>Math.round(gaps[Math.floor((gaps.length-1)*q)]*10)/10;
  const hz=Math.round(10000*gaps.length/(frames.at(-1)[0]-frames[0][0]))/10;
  samples[name]={inputs,frames,angles,hz,p95:p(.95)};
  console.log(name,frames.length,'terrain draws',hz,'per second, gap in ms (median, p95, worst)',p(.5),p(.95),p(1));
  await page.waitForTimeout(450);
  const after=await pose();
  assert.notDeepEqual(after,before,name+' did not move');
  const idle=await page.evaluate(()=>[motionLog.frames.length,motionLog.frames.at(-1)[1],document.getElementById('sea').width]);
  assert.equal(idle[1],idle[2],'still image did not recover full resolution');
  await page.waitForTimeout(220);
  assert.deepEqual(await pose(),after,name+' drifted after release');
  assert.equal(await page.evaluate(()=>motionLog.frames.length),idle[0],name+' still drawing after release');
  return {before,after};
}
try{
  await page.goto(origin+(mobile?'/ar/baylight.html?map=marina&app=ios&sound=0':'/c3/baylight?map=marina'));
  await page.waitForSelector('#field[data-map=marina][data-render=gl].presented');
  await page.click('#fieldView');
  await page.waitForSelector('#field.ground #walkPad');
  await page.waitForTimeout(1600);
  await page.screenshot({path:dir+'/ready.png'});
  const initial=await pose();
  await measure('walk',async()=>{
    await page.keyboard.down('ArrowRight');await page.waitForTimeout(3000);await page.keyboard.up('ArrowRight');
  });
  const {x,y,width,height}=await page.locator('#motion').boundingBox();
  const start=x+width*.32,mid=y+height*.48,span=width*.49;
  await page.mouse.move(start,mid);await page.mouse.down();
  const {before,after}=await measure('turn',async()=>{
    // A low-rate mouse or remote desktop produces distinct packets. Hold
    // capture with a real press, then supply a steady 25 Hz test sweep.
    const count=await page.evaluate(({start,mid,span})=>new Promise(resolve=>{
      const canvas=document.getElementById('motion'),begin=performance.now();
      let n=0;
      const id=setInterval(()=>{
        const t=Math.min(1,(performance.now()-begin)/3000);
        canvas.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',pointerId:motionLog.pointer,
          buttons:1,clientX:start+t*span,clientY:mid,bubbles:true}));
        n++;
        if(t===1){clearInterval(id);resolve(n)}
      },40);
    }),{start,mid,span});
    await page.mouse.up();return count;
  });
  const fov=Math.min(75,Math.max(46,62/Math.sqrt(width/height)));
  const expected=(span-4)*2*Math.tan(fov*Math.PI/360)/height;
  assert.ok(Math.abs(after[0]-before[0]-expected)<.012,'turn lost distance or changed direction');
  if(samples.walk.hz>48)assert.ok(samples.turn.frames.length>samples.turn.inputs*1.25,'turn locked to pointer frequency');
  const pad=await page.locator('#walkPad').boundingBox();
  await page.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.5);await page.mouse.down();
  await measure('stick',async()=>{
    await page.mouse.move(pad.x+pad.width*.19,pad.y+pad.height*.48);
    await page.waitForTimeout(2300);await page.mouse.up();
  });
  await page.click('#resetView');await page.waitForTimeout(450);
  assert.deepEqual(await pose(),initial,'recenter drifted');
  await page.click('#table');
  await page.waitForSelector('#field:not(.ground)');
  await page.waitForTimeout(900);
  await page.screenshot({path:dir+'/table.png'});
  await writeFile(dir+'/movement.json',JSON.stringify({mode,samples,errors}));
  assert.deepEqual(errors,[]);
  console.log('PASS',mode,'exact turn, release, still resolution, recenter and return to table');
}finally{await browser.close()}
