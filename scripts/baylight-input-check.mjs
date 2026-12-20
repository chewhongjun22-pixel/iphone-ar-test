// Exercise real presses/releases on the phone view against a Skyport build.
// Requires the same optional Playwright installation as baylight-mobile-check.
import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const origin=process.argv[2]||'http://127.0.0.1:8796';
const dir=process.argv[3]||'smoke-out/gestures';
await mkdir(dir,{recursive:true});
async function check(engine,width,height,map,light=false){
  const touch=engine===chromium;
  const browser=touch?await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']}):await webkit.launch();
  const page=await browser.newPage({...devices['iPhone 13'],viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block'});
  if(light)await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind.startsWith('webgl')?null:get.call(this,kind,...args);
    };
  });
  const prefix=dir+'/'+map+'-'+engine.name()+'-'+width+(light?'-light':'')+'-';
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  page.setDefaultTimeout(24000);
  const shot=name=>page.screenshot({path:prefix+name+'.png'});
  const mid=async(selector,index=0)=>{
    const b=await page.locator(selector).nth(index).boundingBox();
    assert.ok(b,selector);
    return [b.x+b.width/2,b.y+b.height/2];
  };
  const finger=touch?await page.context().newCDPSession(page):null;
  const fingers=(type,points)=>finger.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],i)=>({x,y,id:i+1}))});
  const down=async p=>{
    if(touch)return fingers('touchStart',[p]);
    await page.mouse.move(...p);await page.mouse.down();
  };
  const move=async p=>{
    if(!touch)return page.mouse.move(...p);
    await fingers('touchMove',[p]);
    // Chromium can coalesce touch moves until the next compositor frame.
    await page.waitForTimeout(65);
  };
  const up=()=>touch?fingers('touchEnd',[]):page.mouse.up();
  const tap=async(s,i)=>page.touchscreen.tap(...await mid(s,i));
  const advance=async(ms=40)=>{await page.clock.fastForward(ms);await page.clock.fastForward(20)};
  const bank=async()=>Number(await page.textContent('#bank'));
  const receipt=()=>page.textContent('#played');
  const lane=()=>page.textContent('#focusName');
  const start=async(slot,point)=>{
    const from=await mid('.card',slot);
    await down(from);await move(from.map((v,j)=>(v+point[j])*.5));await move(point);
    await advance();
    assert.ok(await page.isVisible('#dragPiece'),'pickup');
  };
  const preview=()=>page.textContent('#dragPiece span');
  const drop=async()=>{
    await up();await advance();
    assert.ok(await page.isHidden('#dragPiece'));
  };
  const armed=async()=>{
    // A CDP move can reach the compositor before the page's pointermove.
    // Wait for the snap within the same press, without a second gesture.
    await page.locator('#dragPiece[data-state=ready]').waitFor({state:'visible',timeout:2200});
    assert.equal(await page.getAttribute('#dragPiece','data-state'),'ready',await preview());
  };
  const fresh=new Date();
  try{
    await page.clock.install({time:fresh});
    await page.goto(origin+'/ar/baylight.html?map='+map+'&app=ios&sound=0');
    await page.waitForSelector(light?'#field[data-render=relief]':'#field[data-render=gl]');
    assert.equal(await page.textContent('#mapName'),map==='marina'?'Marina Bay':'Kestrel Reach');
    assert.ok(await page.isVisible('#practice.primary'));
    assert.equal(await page.getAttribute('#difficulty [aria-pressed=true]','data-level'),'normal');
    await tap('[data-level=easy]');
    assert.equal(await page.getAttribute('#difficulty [aria-pressed=true]','data-level'),'easy');
    assert.equal(await page.evaluate(()=>localStorage.getItem('skyport.baylight.level')),'easy');
    await tap('[data-level=normal]');
    await page.clock.pauseAt(new Date(+fresh+45000));
    if(map==='marina'){
      const before=await mid('.beacon',0),r=await page.locator('#motion').boundingBox();
      const u=r.x+r.width/2,v=r.y+r.height*.64;
      await down([u,v]);await move([u+r.width*.18,v]);await up();
      await page.clock.runFor(620);
      assert.ok((await mid('.beacon',0))[0]<before[0]-4,'right drag turns the far bank left');
      await tap('#resetView');await advance();
      await tap('#fieldView');await advance(1250);
      const horizon=await mid('.beacon',0);
      // Pull up to lift the label off its lower limit on short phones.
      await down([u,v+20]);await move([u+48,v-64]);await up();await advance();
      const turned=await mid('.beacon',0);
      assert.ok(turned[0]>horizon[0]+12&&turned[1]<horizon[1]-8,'the stage follows a right and up pull');
      await tap('#resetView');await tap('#table');await advance(1100);
      assert.deepEqual(await mid('.beacon',0),before,'table angle restored after first person');
      if(touch){
        await fingers('touchStart',[[u-41,v],[u+41,v]]);
        await fingers('touchMove',[[u-62,v-15],[u+62,v+15]]);
        await page.waitForTimeout(80);await fingers('touchEnd',[]);await advance();
        const zoomed=await mid('.beacon',0);
        assert.ok(Math.hypot(zoomed[0]-before[0],zoomed[1]-before[1])>9,'pinch zoom and twist');
        await down([u,v]);await move([u+42,v+17]);await up();await advance();
        const slid=await mid('.beacon',0);
        assert.ok(slid[0]>zoomed[0]+8,'the zoomed map follows a right drag');
        await tap('#resetView');await advance();
        assert.deepEqual(await mid('.beacon',0),before,'recenter');
      }
    }
    await tap('#practice');await advance(3100);
    assert.equal(await page.getAttribute('body','data-phase'),'playing');
    const show=map==='marina',first=show?'Stage':'Pearl',home=show?'Last Light':'Bloom';
    assert.match(await page.getAttribute('#hand','aria-label'),show?/stage/:/beacon/);
    assert.ok(await page.locator('#hand .card span').evaluateAll(nodes=>nodes.every(n=>
      parseFloat(getComputedStyle(n).fontSize)>=12&&n.scrollWidth<=n.parentElement.clientWidth+1)));
    const initial=await mid('.beacon',0);
    await start(1,initial);await armed();assert.equal(await preview(),first);
    await move(await mid('.card',1));await drop();
    assert.equal(await lane(),home);assert.equal(await receipt(),'');
    await start(0,initial);await move([5,9]);await drop();
    assert.equal(await receipt(),'');
    if(touch){
      await start(0,initial);await fingers('touchCancel',[]);await advance();
      assert.ok(await page.isHidden('#dragPiece'));
      await start(0,initial);await fingers('touchStart',[initial,[width-15,height*.45]]);
      await fingers('touchEnd',[]);await advance();
      assert.ok(await page.isHidden('#dragPiece'));
    }else{
      await start(0,initial);await page.keyboard.press('Escape');await up();await advance();
      assert.ok(await page.isHidden('#dragPiece'));
    }
    assert.equal(await bank(),7);assert.equal(await receipt(),'');
    await start(1,initial);await armed();await shot('aim');await drop();
    assert.equal(await lane(),show?home:first);assert.equal(await receipt(),'Sent Swarm · '+first);
    assert.equal(await bank(),3);assert.deepEqual(await mid('.beacon',0),initial,'no camera drift');
    await advance(1080);await shot('swarm');
    await start(3,await mid('.beacon',0));await drop();
    assert.equal(await receipt(),'Skiff speed boost · '+first);
    await advance(620);await shot('boost');
    await advance(2900);await tap('.beacon',show?0:1);await tap('.card',0);await advance();
    assert.equal(await receipt(),'Sent Dart · '+(show?first:home));
    await advance(3400);await page.keyboard.press('d');await page.keyboard.press('1');await advance();
    assert.equal(await receipt(),'Sent Dart · '+(show?first:'Crown'));
    await advance(1100);
    assert.equal(await page.locator('.card.power span').textContent(),'Free');
    const saved=await bank();
    await start(4,await mid('.beacon',show?0:2));await armed();await drop();
    assert.equal(await receipt(),'Called the Crew · '+(show?first:'Crown'));
    assert.equal(await page.locator('.card.power span').textContent(),'0 / 4');
    assert.ok(await bank()>=saved,'no team charge taken for the bonus');
    await advance(1250);await shot('crew');
    await tap('#back');await tap('#leave');await tap('#defend');await tap('#practice');await advance(3140);
    assert.equal(await lane(),home);
    // Compute a location on the visible route without modifying the game.
    const point=await page.evaluate(async map=>{
      const from=path=>new URL('baylight/'+path+'.js',document.baseURI).href;
      const {cameraRig}=await import(from('camera'));
      const land=map==='marina'?await (await import(from('marina'))).loadMarina():await (await import(from('reach'))).loadReach();
      const rig=cameraRig(land),rect=document.getElementById('motion').getBoundingClientRect();
      rig.resize(rect.width,rect.height);rig.frameGame(true);rig.update(0,1);
      const [x,y]=rig.project(...land.at(map==='marina'?0:1,map==='marina'?.37:.21),.003);
      return [x+rect.left,y+rect.top];
    },map);
    await start(0,point);await armed();
    if(show){
      assert.equal(await preview(),'P2 Bend');await shot('pad');await drop();
      assert.equal(await receipt(),'Built Pulse · P2 Bend');
      await advance(1100);
      const charge=await bank();
      await tap('.card',1);await advance();await shot('picker');
      assert.ok(await page.isVisible('#dockPicker'));
      assert.equal(await page.locator('#dockPicker [data-pad]').count(),4);
      assert.equal(await page.getAttribute('[data-pad="1"]','aria-disabled'),'true');
      assert.match(await page.textContent('[data-pad="1"] span'),/Pulse here/);
      assert.match(await page.getAttribute('#hand','aria-label'),/dock/);
      await tap('[data-pad="1"]');await advance();
      assert.ok(await page.isVisible('#dockPicker'));
      assert.ok(await bank()>=charge);
      await tap('#dockCancel');await advance();
      assert.ok(await page.isHidden('#dockPicker'));
      await tap('.card',0);await advance();await down(point);await up();await advance();
      assert.equal(await receipt(),'Upgraded Pulse · P2 Bend');
      await advance(1250);
      await page.keyboard.press('4');await advance();await page.keyboard.press('d');await advance();
      assert.equal(await receipt(),'Placed Frost · P3 Cove');
      await advance(1150);await shot('frost');
      await tap('.card',2);await advance();await page.keyboard.press('Escape');await advance();
      assert.ok(await page.isHidden('#dockPicker'));
      await tap('#fieldView');await advance(1180);await advance(1320);
      await tap('.card',2);await advance();await shot('choose-inside');await tap('[data-pad="3"]');await advance();
      assert.equal(await receipt(),'Raised a shield · P4 Pier');
      assert.equal(await page.locator('.card.power span').textContent(),'Free');
    }else{
      assert.match(await page.textContent('#coach'),/Rebuild/);
      assert.equal(await preview(),'Bloom · Entry');await shot('pad');await drop();
      assert.equal(await receipt(),'Built Pulse · Bloom');
      await advance(1100);await tap('.card',0);await advance();
      assert.equal(await receipt(),'Upgraded Pulse · Bloom');
      await advance(1200);await start(3,await mid('.beacon',1));await armed();await drop();
      assert.equal(await receipt(),'Froze the path · Bloom');
      await advance(1130);await shot('frost');
      // Recharging here must not disable a move on a different path.
      await advance(2200);await start(3,await mid('.beacon',1));
      assert.equal(await page.getAttribute('#dragPiece','data-state'),'blocked');
      const next=await page.locator('.beacon').nth(2).evaluate(b=>b.classList.contains('claimed'))?0:2;
      await move(await mid('.beacon',next));await advance();await armed();await drop();
      assert.equal(await receipt(),'Froze the path · '+(next===2?'Crown':'Pearl'));
      await advance(1250);await shot('bonus');
      assert.equal(await page.locator('.card.power span').textContent(),'Free');
    }
    if(touch&&map==='marina'){
      await tap('#back');await tap('#leave');await tap('#attack');await tap('#practice');await advance(3140);
      await tap('.card',2);await advance(410);
      const mech=await page.evaluate(async()=>{
        const from=f=>new URL('baylight/'+f+'.js',document.baseURI).href;
        const {cameraRig}=await import(from('camera'));
        const {festival}=await import(from('marina'));
        const rig=cameraRig({...festival,height:()=>.00038}),r=document.querySelector('#motion').getBoundingClientRect();
        rig.resize(r.width,r.height);rig.frameGame(true);rig.update(0,1);
        const [x,y]=rig.project(...festival.at(0,4/73),.006);
        return [x+r.left,y+r.top];
      });
      await down(mech);await advance(1260);await up();await advance(940);
      assert.ok(await page.isVisible('#field.riding'),'held tap must follow the original moving piece');
      await shot('riding');
      await tap('#table');await tap('.card',0);await advance();
      assert.equal(await receipt(),'Sent Dart · Stage','tap while returning');
      console.log('PASS',light?'software':'WebGL','pinch, twist, close pan, reset, hold a moving unit, play during return');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),width,height,map,'drag, cancel, tap, keyboard, bonus, upgrade, Frost',show?'dock picker and first person':'island paths');
  }catch(e){
    await shot('failure').catch(()=>{});throw e;
  }finally{await browser.close()}
}
await check(chromium,390,724,'marina');
await check(webkit,320,536,'marina');
await check(chromium,812,375,'reach');
await check(webkit,393,780,'reach');
await check(chromium,390,724,'marina',true);
