// Two WebKit players and three teammates exercise the full deck. Watch a
// ride on C3, spend each team bonus and compare the replay to the result.
import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {open,until} from './race-check.mjs';
import {PROTOCOL,replay} from '../web/baylight/game.js';
const origin=process.argv[2]||'http://127.0.0.1:8796';
const out=process.argv[3]||'smoke-out/paired';
await mkdir(out,{recursive:true});
const chrome=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-unsafe-swiftshader','--disable-renderer-backgrounding','--disable-background-timer-throttling','--mute-audio']});
const wk=await webkit.launch(),all=[],bots=[],errors=[];
const create=async(b,opts)=>{
  const p=await b.newPage(opts);
  all.push(p);p.setDefaultTimeout(18000);
  p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  return p;
};
const mid=async button=>{const box=await button.boundingBox();return [box.x+box.width/2,box.y+box.height/2]};
async function place(p,slot,dock){
  await p.locator('.card').nth(slot).tap();
  await p.locator('#dockPicker [data-pad]').nth(dock).tap();
}
async function send(p,slot){
  const from=await mid(p.locator('.card').nth(slot)),to=await mid(p.locator('.beacon').first());
  await p.mouse.move(...from);await p.mouse.down();await p.mouse.move(...to,{steps:5});
  await p.waitForSelector('#dragPiece[data-state=ready]',{timeout:2200});
  await p.mouse.up();
}
let latest;
const player=name=>latest?.players.find(u=>u.name===name);
const confirm=(name,n)=>until(()=>latest?.game.stats[player(name)?.id]?.plays===n,name+' plays '+n,3800);
const tick=n=>until(()=>latest?.game.tick>=n,'tick '+n,16000);
const capture=(p,name)=>p.screenshot({path:out+'/'+name+'.png'});
try{
  const board=await create(chrome,{viewport:{width:1440,height:860}});
  board.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const m=JSON.parse(payload);if(m.type==='state')latest=m;
  }));
  await board.goto(origin+'/c3/baylight?map=marina');await board.waitForSelector('#demo');
  const code=await board.textContent('#code'),url=await board.getAttribute('.joinLink','href');
  async function phone(name,team){
    const p=await create(wk,{...devices['iPhone 13'],viewport:{width:390,height:774},deviceScaleFactor:2,serviceWorkers:'block'});
    await p.goto(url+'&app=ios&sound=0');if(team)await p.tap('#defend');
    await p.tap('#friends');await p.fill('#nickname',name);await p.tap('#join');await p.tap('#ready');
    return p;
  }
  const [red,blue]=await Promise.all([phone('Mira',0),phone('River',1)]);
  for(const [name,team] of [['Comet',0],['Opal',1],['Jasper',0]]){
    const bot=await open(origin,code,{name,team,mode:'baylight',v:PROTOCOL});
    assert.ok(bot.id);bot.send({type:'ready',heat:1,ready:true});bots.push(bot);
  }
  await Promise.all(all.map(p=>p.waitForSelector('#field[data-render=gl]',{timeout:50000})));
  await until(()=>latest.canStart&&latest.players.length===5,'full room');
  // Mirror the public projection only to find a moving piece's tap position.
  await red.evaluate(async()=>{
    const base=new URL('baylight/',document.baseURI);
    const {cameraRig}=await import(new URL('camera.js',base).href);
    const {festival}=await import(new URL('marina.js',base).href);
    const rig=cameraRig({...festival,height:()=>.00038});
    window.testPoint=(lane,f)=>{
      const b=document.querySelector('#motion').getBoundingClientRect();
      rig.resize(b.width,b.height);rig.frameGame(true);rig.update(0,1);
      const [x,y]=rig.project(...festival.at(lane,f),.006);
      return [x+b.x,y+b.y];
    };
  });
  await board.click('#start');await board.click('#screen');
  await red.waitForSelector('body[data-phase=playing]');
  await send(red,2);await confirm('Mira',1);
  const unit=latest.game.drones[0];
  assert.equal(unit.card,2);assert.equal(unit.lane,0);
  await board.waitForFunction(()=>document.getElementById('lensTitle').textContent==='Atlas · Stage');
  assert.equal(await board.textContent('#lensKind'),'Ride along');
  await board.selectOption('#source','beacon');
  await board.waitForFunction(()=>document.getElementById('lensKind').textContent==='First person');
  await board.selectOption('#source','');
  await tick(unit.start+7);
  const f=(latest.game.tick+1-unit.start)/(unit.end-unit.start);
  // Both phones can act on the same tick. Waiting for C3 to receive the
  // rider before placing Frost could let Atlas leave the first dock.
  const contact=await red.evaluate(f=>window.testPoint(0,f),f);
  await Promise.all([red.touchscreen.tap(...contact),place(blue,3,0)]);
  await red.waitForSelector('#field.riding',{timeout:2200});
  await until(()=>player('Mira')?.view?.[4]===unit.id,'same ride on C3',3800);
  await confirm('River',1);
  await board.waitForFunction(()=>document.getElementById('lensTitle').textContent==='Mira');
  assert.equal(latest.game.lanes[0].frost.owner,player('River').id);
  await Promise.all([capture(board,'paired'),capture(red,'ride'),capture(blue,'freeze')]);
  await red.mouse.move(270,323);await red.mouse.down();await red.mouse.move(137,247,{steps:5});
  await until(()=>player('Mira')?.view?.[5]<-52,'left orbit shared with C3',2600);
  await until(()=>player('Mira')?.view?.[5]<-83&&player('Mira')?.view?.[6]<0,'left and up ride drag',2600);
  await tick(latest.game.tick+3);
  await Promise.all([capture(board,'orbit'),capture(red,'phone-orbit')]);
  await red.mouse.up();
  await board.click('#lens');await board.waitForSelector('#unfollow');
  assert.match(await board.textContent('#unfollow'),/Mira/);
  await tick(latest.game.next[player('River').id]);
  await place(blue,0,1);await confirm('River',2);
  await tick(latest.game.next[player('River').id]);
  await place(blue,2,3);await confirm('River',3);
  await capture(board,'follow');
  await until(()=>latest.game.score.stopped===1,'first stop');
  await until(()=>!player('Mira')?.view,'return to table');
  await board.waitForSelector('#unfollow',{state:'hidden'});
  await board.click('#table');
  console.log('PASS · five seats, C3 auto ride, beacon pin, WebKit Atlas ride, shared orbit, C3 handoff, Frost, Pulse, shield, automatic return.');
  // Earn both bonuses on one team meter each, including overlapping orders.
  const botMove=(index,card,lane,seq,pad)=>bots[index].send({type:'play',heat:1,seq,card,lane,pad});
  botMove(0,0,0,1);botMove(2,0,0,1);botMove(1,3,0,1,2);
  // The ride has released but the camera can still be lifting off. Wait
  // for the moving label to settle before measuring a screen coordinate.
  await red.waitForFunction(()=>!document.querySelector('#field').style.getPropertyValue('--markers'));
  await send(red,0);await confirm('Mira',2);
  await until(()=>latest.game.power.every(p=>p===4),'charged on both sides');
  assert.equal(latest.game.lanes[0].stations[2].pad,2);
  await tick(latest.game.tick+11);await send(red,4);await confirm('Mira',3);
  await tick(latest.game.tick+9);
  const stops=latest.game.score.stopped;
  await place(blue,4,1);await confirm('River',4);
  assert.ok(latest.game.score.stopped>stops,'a piece in the chosen Nova zone was caught');
  assert.deepEqual(latest.game.power,[0,0]);await capture(board,'nova');
  console.log('PASS · shared bonus, Crew run, local Nova and a Pulse at the Cove.');
  await tick(178);await send(red,1);await confirm('Mira',4);
  await place(blue,1,0);await confirm('River',5);
  await tick(198);botMove(0,6,0,2);
  await tick(281);await send(red,1);await confirm('Mira',5);botMove(2,0,0,2);
  // Keep launching with the same charge and release clocks as the phones.
  for(let n=3;n<=6&&latest.phase==='playing';n++){
    await until(()=>latest.phase==='results'||latest.game.charge[0]>=400,'shared charge',6100);
    if(latest.phase==='results')break;
    botMove(0,1,0,n);
    await until(()=>latest.phase==='results'||latest.game.tick>=latest.game.next[bots[0].id]&&latest.game.charge[0]<400,'refill',2700);
  }
  await until(()=>latest.phase==='results','final play',11000);
  assert.equal(latest.game.winner,0);
  assert.equal(new Set(latest.orders.map(r=>r[2])).size,10);
  assert.deepEqual(latest.game,replay(latest.orders,latest.game.tick,null,latest.map));
  for(const bot of bots){
    await until(()=>bot.state.phase==='results','teammate result');
    assert.deepEqual(bot.state.game,latest.game);assert.deepEqual(bot.errors,[]);
  }
  await board.click('#screen');await board.click('#review');await board.waitForSelector('#playback');
  await board.click('#play');
  await board.locator('#scrub').evaluate(s=>{s.value='120';s.dispatchEvent(new Event('input',{bubbles:true}))});
  await capture(board,'replay');
  await board.click('#exitReplay');await board.click('#again');
  for(const bot of bots)bot.close();
  for(const page of [red,blue]){await page.waitForSelector('#ready');await page.tap('#back');await page.tap('#leave')}
  await until(()=>latest.players.length===0,'all seats released');
  assert.deepEqual(errors,[]);console.log('PASS · all ten cards, stage dark, identical replays, seats released.');
}catch(e){
  console.log(latest?.game.tick,latest?.game.score,latest?.game.events.slice(0,4),errors);
  await Promise.all(all.map((p,i)=>capture(p,'failure'+i).catch(()=>{})));throw e;
}finally{
  for(const bot of bots)if(!bot.closed)bot.close();
  await wk.close();await chrome.close();
}
