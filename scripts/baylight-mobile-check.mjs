// Optional Playwright smoke test. Run against a Skyport server you control.
// Open five independent, touch-enabled phones and a C3 display in a new room.
import {chromium,webkit,devices} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {until} from './race-check.mjs';
import {replay} from '../web/baylight/game.js';
const marina=process.argv[4]==='marina';
const origin=process.argv[2]||'http://127.0.0.1:8796';
const dir=process.argv[3]||'smoke-out/baylight';
await mkdir(dir,{recursive:true});
const chrome=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--enable-unsafe-swiftshader','--mute-audio']});
const safari=await webkit.launch();
const errors=[],pages=[],events=[],screens=[];
const sizes=[[390,744],[360,640],[812,375],[320,536],[393,852]],names=['Orchid','Nova','Sol','Ray','Nina'];
const shot=async(p,n)=>{
  const info=await p.evaluate(()=>{
    const $=s=>document.querySelector(s),box=n=>[n.clientWidth,n.clientHeight,n.scrollWidth-n.clientWidth,n.scrollHeight-n.clientHeight];
    return {field:box($('#field')),header:box($('header')),panel:box($('#panel')),
      bad:[...document.querySelectorAll('button:not([hidden])')].filter(e=>e.offsetWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id)};
  });
  screens.push({n,...info});
  await p.screenshot({path:dir+'/'+n+'.png'});
  assert.equal(info.header[2],0,n+' header');
  assert.equal(info.panel[2],0,n+' rail');
  assert.deepEqual(info.bad,[],n+' button');
};
let latest;
function listen(p,who){
  p.setDefaultTimeout(marina?30000:13000);
  p.on('pageerror',e=>{console.error(who,e);errors.push([who,e.message])});
  p.on('console',m=>{if(m.type()==='error')errors.push([who,m.text().slice(0,140)])});
  p.on('response',r=>{if(r.status()>=400)errors.push([who,r.status(),new URL(r.url()).pathname])});
  if(who==='C3'){
    p.on('websocket',w=>w.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='state'){
        if(msg.phase==='playing')events.push({tick:msg.game.tick,n:performance.now(),size:payload.length});
        latest=msg;
      }
    }));
  }
  return p;
}
async function phone(i,link){
  const [width,height]=sizes[i],b=i>=3?safari:chrome;
  const p=listen(await b.newPage({...devices['iPhone 13'],serviceWorkers:'block',deviceScaleFactor:1,viewport:{width,height},screen:{width,height}}),names[i]);
  pages[i]=p;
  await p.goto(link);
  await p.waitForSelector('body[data-ready=true]');
  if(i%2)await p.tap('#defend');
  await p.tap('#friends');await p.fill('#nickname',names[i]);
  assert.equal(await p.inputValue('#roomInput'),code);
  await p.tap('#join');await p.waitForSelector('#ready');
  await p.tap('#ready');
  await p.waitForSelector('#ready[aria-pressed=true]');
}
let code;
const board=listen(await chrome.newPage({viewport:{width:1392,height:832}}),'C3');
const tick=async n=>await until(()=>latest?.game.tick>=n,'tick '+n,16000);
const select=async(i,lane)=>await pages[i].locator('.beacon').nth(marina?0:lane).tap();
const play=async(i,lane,idx)=>{
  const who=latest.players.find(p=>p.name===names[i]),before=latest.game.stats[who.id]?.plays??0;
  await select(i,lane);
  const button=pages[i].locator('.card').nth(idx);
  await button.tap();
  if(marina&&who.team){
    const choices=pages[i].locator('#dockPicker [data-pad]');
    assert.equal(await choices.count(),4);
    await choices.nth(idx+1).tap();
  }
  await until(()=>latest.game.stats[who.id]?.plays===before+1,'card by '+names[i]+' slot '+idx,5000);
  if(marina&&who.team)assert.equal(latest.game.lanes[0].stations[idx+1].owner,who.id);
};
try{
  await board.goto(origin+'/c3/baylight?map=reach');
  await board.waitForSelector('#demo:visible');
  code=await board.textContent('#code');
  if(marina){
    await board.waitForSelector('#navView');
    await board.click('#mapTitle');
    await shot(board,'00-picker');
    await board.click('.mapOptions [data-map=marina]');
    await board.waitForSelector('#field[data-map=marina][data-render=gl]');
    assert.equal(await board.textContent('#mapName'),'Marina Bay');
    const report=await board.evaluate(async()=>{
      const {loadMarina}=await import(new URL('baylight/marina.js',document.baseURI));
      const land=await loadMarina();
      const routes=land.sites.flatMap((_,i)=>Array.from({length:201},(_,j)=>land.at(i,j/200)));
      const wet=routes.filter(p=>land.height(...p)<.0004).length;
      return [wet,land.viewpoints.filter(p=>land.openWater(...p)).length,land.sites.some(p=>land.openWater(...p))];
    });
    assert.deepEqual(report,[201,1,false]);
  }
  const link=await board.getAttribute('.joinLink','href');
  assert.equal(link,origin+'/ar/baylight.html?room='+code+(marina?'&map=marina':''));
  await board.waitForSelector('#navView');
  await board.waitForSelector('#lens');
  await shot(board,'01-invite');
  await board.reload();await board.waitForSelector('#demo:visible');
  assert.equal(code,await board.textContent('#code'));
  await Promise.all(sizes.map((_,i)=>phone(i,link)));
  await until(()=>latest.canStart,'ready for everyone');
  assert.equal(latest.players.length,5);
  const match=latest.heat;
  assert.equal(latest.map,marina?'marina':'reach');
  await Promise.all([board,...pages].map(async p=>{
    await p.waitForSelector('#field[data-map='+latest.map+'][data-render=gl]',{timeout:60000});
    assert.equal(await p.isDisabled('#mapTitle'),p!==board);
    assert.equal(await p.isVisible('#mapCredit'),marina);
    assert.equal(await p.locator('.beacon:visible').count(),marina?1:3);
  }));
  console.log('Five independent clients and C3 loaded',latest.map);
  // Verify the visible terrain, not just the overlaid labels. A resized
  // WebKit canvas once lost the map while the DOM and socket kept working.
  async function visibleMap(p){
    await p.waitForSelector('#navView:visible');
    await p.waitForFunction(()=>{
      const c=document.querySelector('#sea');
      if(c.width<100)return false;
      const data=c.getContext('2d').getImageData(c.width*.35,c.height*.35,
        Math.floor(c.width*.3),Math.floor(c.height*.3)).data;
      let opaque=0;
      for(let i=3;i<data.length;i+=256)if(data[i]>170)opaque++;
      return opaque>data.length/512;
    });
  }
  await Promise.all([board,...pages].map(visibleMap));
  const first=latest.players.find(p=>p.name===names[0]);
  await board.click('#draw');
  const box=await board.locator('#motion').boundingBox();
  const move=(x,y)=>board.mouse.move(box.x+box.width*x,box.y+box.height*y,{steps:8});
  await move(.32,.57);await board.mouse.down();await move(.45,.43);await move(.54,.51);await board.mouse.up();
  await until(()=>latest.marks?.some(m=>m.id==='watch'&&m.line.length>=6),'host sketch',7000);
  await board.waitForSelector('#clearMark:visible');
  await pages[0].tap('#fieldView');
  await until(()=>latest.players.find(p=>p.id===first.id)?.view,'ground camera',9500);
  await board.waitForFunction(name=>document.getElementById('lensTitle').textContent===name,names[0]);
  const other=latest.players.find(p=>p.name===names[1]);
  await select(1,2);await pages[1].tap('#fieldView');
  await until(()=>latest.players.some(p=>p.id===other.id&&p.view),'second camera',9500);
  await board.selectOption('#source',other.id);
  await board.waitForFunction(name=>document.getElementById('lensTitle').textContent===name,names[1]);
  await board.click('#screen');
  await board.waitForFunction(()=>{
    const c=document.getElementById('inset'),bounds=c.getBoundingClientRect();
    const pixel=c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data;
    return bounds.width>500&&bounds.left>=document.getElementById('field').getBoundingClientRect().right&&pixel[3]===255;
  });
  await shot(board,'02-paired');
  await board.click('#lens');
  await board.waitForSelector('#unfollow:visible');
  assert.match(await board.textContent('#unfollow'),new RegExp(names[1]));
  // Follow changes the control immediately. The opposite perspective
  // and its caption arrive together on the next rendered frame.
  await board.waitForFunction(()=>document.getElementById('lensKind').textContent==='Shared table');
  await pause(1250);await shot(board,'02-reverse');
  await board.click('#lens');
  await pages[1].tap('#table');
  await board.waitForFunction(name=>document.getElementById('lensTitle').textContent===name,names[0]);
  await board.click('#screen');
  await board.click('.follow[data-id="'+first.id+'"]');
  await board.waitForSelector('#unfollow:visible');
  const original=latest.players.find(p=>p.id===first.id).view.slice();
  await pages[0].keyboard.down('ArrowUp');
  await until(()=>latest.players.some(p=>p.id===first.id&&p.view&&p.view[1]!==original[1]),'walking position',6500);
  await pages[0].keyboard.up('ArrowUp');
  await pause(1150);await visibleMap(board);
  await shot(board,'02-follow');await shot(pages[0],'02-walk');
  await board.click('#unfollow');await board.click('#table');await pages[0].tap('#table');
  await until(()=>!latest.players.find(p=>p.id===first.id)?.view,'return to table',5000);
  await board.click('#clearMark');
  await until(()=>!latest.marks.length,'remove shared mark',5000);
  assert.equal(latest.game.tick,0);
  await pause(1350);
  await shot(board,'02-ready');
  await shot(pages[3],'03-compact-ready');
  await board.click('#start');await until(()=>latest.phase==='playing','round');
  if(marina){
    // Both keepers spend the opening bank together. Wait for the confirmed
    // placements before launching. A late tower can legitimately miss Dart.
    await Promise.all([play(1,0,0),play(3,0,1)]);
    await board.waitForFunction(()=>document.querySelectorAll('#dockWatch .occupied').length===2);
    await Promise.all([play(0,0,0),play(2,0,1)]);
  }else{
    await Promise.all([play(0,0,0),play(1,0,0)]);
    await Promise.all([play(2,0,1),play(3,0,1)]);
  }
  await tick(13);
  await Promise.all([board,...pages].map(visibleMap));
  assert.equal(await board.textContent('#heat'),'Round 1');
  await shot(board,'04-playing');
  await shot(pages[3],'05-compact-defence');
  await shot(pages[2],'06-widescreen');
  // Six software-rendered views can delay the observer while it captures
  // frames. Always check the five stops against the actual room score.
  await until(()=>latest.game.score.stopped>=5,'the defence',20000);
  console.log('Five phones, 2 WebKit + 3 Chromium, 5 drones stopped.');
  const old=latest.players.find(p=>p.name===names[4]).id;
  await pages[4].reload();
  await pages[4].waitForSelector('#controls');
  await until(()=>latest.players.find(p=>p.name===names[4]&&p.online&&p.id===old),'return same player');
  await tick(marina?147:77);
  await Promise.all([play(4,1,1),play(0,1,0)]);
  await shot(pages[0],'07-attack');
  await board.click('#screen');
  await shot(board,'08-projector');
  await board.click('#screen');
  await until(()=>marina?latest.game.score.landed===5:latest.game.score.claimed===1,'first point',12000);
  await shot(board,'09-flip');
  await tick(marina?221:166);
  await Promise.all([play(2,2,1),play(4,2,0)]);
  if(marina)await play(0,0,4); // Free Crew joins the last five pieces.
  await until(()=>latest.phase==='results','win',11000);
  await Promise.all([board,...pages].map(p=>p.waitForSelector('#winner')));
  for(const p of [board,...pages]){
    assert.equal(await p.textContent('#winner'),marina?'Storm wins':'Attack wins');
    assert.equal(await p.textContent('#flipped'),marina?'12':'2');
    if(marina){
      assert.equal(await p.textContent('#held'),'0');
      assert.match(await p.textContent('#impact'),/saved/);
      assert.equal(await p.textContent('#impact'),await board.textContent('#impact'));
    }
    assert.equal(await p.textContent('#stopped'),'5');
  }
  assert.deepEqual(latest.game,replay(latest.orders,latest.game.tick,null,latest.map));
  await shot(board,'10-outcome');await shot(pages[4],'11-outcome');
  if(marina){
    for(const [i,p] of [board,pages[3],pages[2]].entries()){
      await p.click('#compare');await p.waitForSelector('#dockReview[open]');
      assert.equal(await p.locator('#pickMove option').count(),2);
      assert.equal(await p.locator('#alternatives li').count(),4);
      assert.match(await p.textContent('#alternatives .played'),/Storm/);
      await p.selectOption('#pickMove',{index:1});
      assert.match(await p.textContent('#alternatives .played'),/Storm/);
      assert.equal(await p.locator('#dockReview').evaluate(e=>e.scrollWidth-e.clientWidth),0);
      await shot(p,'11-docks-'+i);
      if(!i){
        await p.click('#revisit');await p.waitForSelector('#playback');await p.click('#exitReplay');
      }else await p.click('#dockReview .close');
    }
    assert.equal(latest.phase,'results');
  }
  const capture=board.locator('#events button').filter({hasText:marina?'went dark':'flipped'}).first();
  await capture.click();
  await board.waitForSelector('#playback');
  assert.ok(Number(await board.inputValue('#scrub'))>=latest.game.tick-34,'replay began near flip');
  await board.click('#exitReplay');
  await board.click('#review');
  await board.waitForSelector('#play[aria-label="Pause replay"]');
  await pause(500);await board.click('#play');
  await board.locator('#scrub').evaluate(node=>{node.value='102';node.dispatchEvent(new Event('input',{bubbles:true}))});
  assert.equal(await board.textContent('#cursor'),'0:10');
  await shot(board,'12-review');
  await board.click('#moment');await pause(1000);await board.click('#exitReplay');
  await pages[4].tap('#review');await pages[4].waitForSelector('#playback');
  await board.click('#swapAgain');
  await until(()=>latest.phase==='lobby'&&latest.heat===match+1,'rematch');
  for(const [i,p] of pages.entries()){
    await p.waitForSelector('#ready[aria-pressed=false]');
    assert.equal(await p.textContent('#waitingTitle'),marina?(i%2?'Storm':'Keepers'):(i%2?'Attack':'Defence')+' team');
  }
  assert.equal(latest.map,marina?'marina':'reach');
  await shot(board,'13-rematch');
  if(marina){
    await pages[1].tap('#ready');
    await pages[1].waitForSelector('#ready[aria-pressed=true]');
    await board.click('#mapTitle');
    await board.waitForSelector('#mapNote');
    await board.click('.mapOptions [data-map=reach]');
    await until(()=>latest.map==='reach'&&latest.players.every(p=>!p.ready),'new map');
    await Promise.all([board,...pages].map(p=>p.waitForSelector('#field[data-map=reach].presented')));
    assert.equal(latest.players.length,5);
    assert.equal(await board.getAttribute('.joinLink','href'),origin+'/ar/baylight.html?room='+code);
    await shot(board,'14-kestrel');
    console.log('Switched all seats back to Kestrel Reach under the same invite code.');
  }
  console.log('All results agreed, replay seek and rematch passed, teams reversed.');
  for(const page of pages){await page.tap('#back');await page.tap('#leave')}
  await until(()=>latest.players.length===0,'empty');
  console.log('All seats released.');
  assert.deepEqual(errors,[]);
} catch(e){
  console.log(JSON.stringify({latest:latest?.phase,game:latest?.game?.score,heat:latest?.heat,tick:latest?.game?.tick,players:latest?.players,errors}));
  for(const [i,p] of [board,...pages].entries())await p?.screenshot({path:dir+'/fail-'+i+'.png'}).catch(()=>{});
  throw e;
}finally{
  await writeFile(dir+'/report.json',JSON.stringify({events,errors,screens},null,2));
  await chrome.close();await safari.close();
}
