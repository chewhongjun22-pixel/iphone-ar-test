// Keep touch controls reachable through phone rotation and display cutouts.
// Run against a Worker with Playwright Core, Chrome and WebKit available.
import {chromium,webkit,devices} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const [origin='http://127.0.0.1:8828',out='smoke-out/touch-layout',engine='chrome',target='both']=process.argv.slice(2);
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']});
const layouts=[['phone',390,744],['short',320,536],['small',360,640],['wide',812,375],['mini',568,320],
  ['island',852,393,48,0,21],['tall',393,852,0,54,34],['pro',430,932],['tablet',768,1024],['back',390,744]];
const log=[],errors=[];
await mkdir(out,{recursive:true});
async function exercise(map){
  const p=await browser.newPage({...devices['iPhone 13'],viewport:{width:390,height:744},deviceScaleFactor:2,reducedMotion:'reduce',serviceWorkers:'block'});
  p.on('pageerror',e=>errors.push(e.message));
  const tap=selector=>p.locator(selector).tap({timeout:4500});
  const shot=name=>p.screenshot({path:out+'/'+map+'-'+name+'.png',scale:'css'});
  await p.goto(origin+'/ar/baylight.html?map='+map+'&app=ios&sound=0');
  await p.waitForSelector('#field[data-render=gl].presented',{timeout:45000});
  await shot('setup');
  if(map==='reach')await tap('#defend');
  const round=async()=>{
    await tap('#practice');await p.waitForSelector('body[data-phase=playing]');
    await p.waitForTimeout(670);
  };
  await round();
  for(const [name,width,height,sides=0,top=0,bottom=0] of layouts){
    // With no moves an attacking CPU can win in 12 s. Keep checking the
    // real in-game UI without letting a results screen replace the hand.
    if(map==='reach'){
      const [m,s]=(await p.textContent('#clock')).split(':').map(Number);
      if(m*60+s<=65){
        await tap('#back');await tap('#leave');await round();
      }
    }
    await p.setViewportSize({width,height});
    await p.evaluate(([sl,st,sb])=>{
      for(const [key,value] of Object.entries({sl,sr:sl,st,sb}))document.documentElement.style.setProperty('--'+key,value+'px');
      // The arena reprojects its touch targets in ResizeObserver, after
      // animation callbacks. Sample the first completed layout. A wall
      // clock delay can fire while WebKit is still drawing the old size.
      return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    },[sides,top,bottom]);
    const check=async mode=>{
      const item=await p.evaluate(([sides,top,bottom])=>{
        const el=q=>document.querySelector(q);
        const info=n=>{
          const {x,y,width:w,height:h}=n.getBoundingClientRect();
          const hit=document.elementFromPoint(x+w/2,y+h/2);
          const name=n.id||n.querySelector('span,b')?.textContent;
          const bad=[];
          if(!n.contains(hit))bad.push('covered by '+(hit?.id||hit?.tagName));
          if(x<sides-.5||y<top-.5||x+w>innerWidth-sides+.5||y+h>innerHeight-bottom+.5)bad.push('edge');
          if(w<43.9||h<43.9)bad.push('size');
          if(n.scrollWidth>n.clientWidth+2)bad.push('overflow');
          return {name,x,y,w,h,bad};
        };
        const controls=[...document.querySelectorAll('#back,#more,.card,.beacon,#navView button,#walkPad')].filter(n=>n.offsetWidth).map(info);
        const panel=el('#panel');
        const field=el('#field');
        const score=el('#score');
        const [sea,hud]=field.querySelectorAll('canvas');
        // The pixel ratio may change after rotation. Both canvases must
        // fit the current field to within one rounded pixel on each axis.
        for(const plane of [sea,hud]){
          const skew=Math.abs(plane.width*field.clientHeight-plane.height*field.clientWidth);
          if(skew>field.clientWidth+field.clientHeight)throw Error(plane.id+' still uses the previous viewport');
        }
        const pixels=sea.getContext('2d').getImageData(~~(sea.width*.4),~~(sea.height*.4),24,24).data;
        return {phase:document.body.dataset.phase,field:[field.clientWidth,field.clientHeight],pixels:pixels.some(v=>v>32),
          controls,bad:controls.filter(x=>x.bad.length).map(x=>[x.name,x.bad]),scroll:[panel.scrollWidth-panel.clientWidth,panel.scrollHeight-panel.clientHeight],clipped:score.scrollWidth-score.clientWidth};
      },[sides,top,bottom]);
      await shot(name+mode);
      log.push({map,name,mode,...item});
      assert.equal(item.phase,'playing',map+' '+name+mode+' must show the active hand');
      console.log(map,name+mode,item.field.join('×'),JSON.stringify(item.bad),item.scroll,item.clipped);
      if(!item.pixels||item.bad.length||Math.max(...item.scroll,item.clipped)>2)errors.push([map,name,mode,item.bad,item.scroll,item.clipped,item.pixels]);
    };
    await check('');
    if(['short','wide','island','phone','mini','tall'].includes(name)){
      await tap('#more');await p.waitForSelector('#sound:visible');await tap('#sound');await tap('#sound');
      await tap('#help');await p.waitForSelector('#rules[open]');await tap('#got');
      assert.equal(await p.getAttribute('body','data-phase'),'playing');
      assert.ok(await p.isHidden('#roundTools'));
      await tap('#fieldView');await p.waitForSelector('#field.ground');await p.waitForTimeout(230);
      await check('-field');
      await tap('#table');await p.waitForSelector('#field:not(.ground)');
      await p.waitForTimeout(125);
    }
  }
  await tap('#back');await tap('#leave');await p.waitForSelector('#practice');
  assert.ok(await p.isVisible('#help'));
  await p.context().close();
}
try{
  for(const map of ['marina','reach'])if(target===map||target==='both')await exercise(map);
  assert.deepEqual(errors,[]);
  console.log('PASS · touch targets, safe areas, round menu, score and live terrain in both camera views.');
}finally{
  await writeFile(out+'/report.json',JSON.stringify({log,errors},null,2));
  await browser.close();
}
