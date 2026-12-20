// Deterministic C3 UI checks. Use a local Worker and Playwright. The room
// clocks advance here, through the real simulation, with no public rooms.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit} from 'playwright-core';
import {RaceRoom} from '../cloud/room.mjs';
import {BaylightRoom} from '../cloud/baylight.mjs';
import {raceGates} from '../public/js/race.js';
import {steer} from './race-check.mjs';
import {clock} from '../web/js/session.js';
const [origin='http://127.0.0.1:8836',out='smoke-out/timeline',engine='chromium']=process.argv.slice(2);
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
await mkdir(out,{recursive:true});
const flat={around(x,z,y,field){field.floor=0;field.ceiling=Infinity;return field}};
function simulate(mode){
  const race=mode==='race',start=Date.now(),room=race?new RaceRoom(flat):new BaylightRoom();
  const host=room.join({role:'watch',create:true,map:mode==='reach'?'reach':'marina'},start,'host');
  const states=[JSON.stringify(room.snapshot(start))];
  const pilots=[];
  if(race){
    for(const name of ['Aster','Bluejay','Cosmo','Dawn','Echo']){
      const pilot=room.join({name,role:'pilot'},start,name);
      room.command(pilot,{type:'ready',ready:true},start);pilots.push(pilot);
    }
    states.push(JSON.stringify(room.snapshot(start)));
  }
  room.command(host,{type:race?'start':'demo'},start);
  if(!race)room.seed=5;
  for(let i=0;i<=1000;i++){
    const t=room.startAt+100*i;
    room.advance(t);
    const state=room.snapshot(t);
    if(i%2===0||state.phase==='results')states.push(JSON.stringify(state));
    if(state.phase==='results')break;
    pilots.forEach((pilot,index)=>{
      const axes=steer(state.players.find(p=>p.id===pilot.id),i,1,1-.034*index);
      if(axes)room.command(pilot,axes,t);
    });
  }
  const final=JSON.parse(states.at(-1));
  assert.equal(final.phase,'results');
  if(race)assert.ok(final.players.every(p=>p.splits.length===raceGates.length));
  return states;
}
const browser=engine==='webkit'?await webkit.launch():await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']});
try{
 for(const mode of ['race','marina','reach']){
  if(process.argv[5]&&mode!==process.argv[5])continue;
  const race=mode==='race',states=simulate(mode),errors=[],commands=[];
  const page=await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1,reducedMotion:'reduce',serviceWorkers:'block',hasTouch:true});
  page.setDefaultTimeout(23000);
  page.on('pageerror',e=>{errors.push(String(e));console.error(e.message)});
  page.on('console',e=>{if(e.text().includes('Timeline unavailable'))errors.push(e.text())});
  let socket;
  await page.routeWebSocket('**/c3/live/*',ws=>{
    socket=ws;
    ws.onMessage(raw=>{
      const msg=JSON.parse(raw);
      if(msg.type==='join'){
        ws.send(JSON.stringify({type:'welcome',host:true,id:'watch'}));ws.send(states[0]);
      }else if(msg.type==='ping')ws.send(JSON.stringify({type:'pong',now:Date.now(),echo:msg.at}));
      else commands.push(msg.type);
    });
  });
  const loc=s=>page.locator(s);
  const click=id=>loc('#'+id).click();
  const closeReview=()=>click(race?'returnLive':'exitReplay');
  const cursor=()=>loc('#tlPlot').getAttribute('aria-valuenow');
  const checkSpace=async()=>{
    const issues=await page.evaluate(race=>{
      const bad=[],box=q=>document.querySelector(q).getBoundingClientRect();
      const dock=box('.timeline'),field=box(race?'#stage':'#field');
      if(dock.right>innerWidth+1||dock.left<0||dock.bottom>innerHeight||dock.top<0)bad.push('timeline offscreen');
      if(race){
        const footer=box('#raceFooter');
        if(footer.left<innerWidth*.3&&footer.top-box('header').bottom<146)bad.push('no room above timeline');
        if(footer.left>innerWidth*.3&&footer.left<225)bad.push('no room beside timeline');
      }else if(field.width<225||field.height<156)bad.push('field clipped');
      for(const el of document.querySelectorAll('.tl-head button,#play,#returnLive,#exitReplay')){
        const b=el.getBoundingClientRect();
        if(!b.width||!b.height||!el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)))
          bad.push(el.id||el.textContent);
      }
      return bad;
    },race);
    assert.deepEqual(issues,[],mode+' '+JSON.stringify(page.viewportSize())+' obscured controls');
  };
  const settle=async()=>{await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(430)};
  const shot=async id=>{await settle();await page.screenshot({path:out+'/'+mode+'-'+id+'.png'})};
  const frames=async(from,to)=>{
    for(let n=from;n<to;n++){
      socket.send(states[n]);
      if(n%48===0)await page.waitForTimeout(22);
    }
    const last=JSON.parse(states[to-1]);
    const elapsed=race?(last.phase==='results'?last.endAt:last.now)-last.startAt:last.game.tick*100;
    await page.waitForFunction(time=>Number(document.getElementById('tlPlot').getAttribute('aria-valuemax'))===time,elapsed/1000);
  };
  try{
    await page.goto(origin+(race?'/c3/':'/c3/baylight?map='+mode));
    await page.waitForSelector(race?'#stage[data-layer="3d"]':'#field.presented');
    await page.waitForSelector('#tlFold');await shot('waiting');
    assert.equal(await loc('#tlFold').getAttribute('aria-expanded'),'false');
    const half=Math.floor(states.length*.62);
    if(race){
      await loc('#quickQR canvas').waitFor();
      socket.send(states[1]);socket.send(states[2]);
      await loc('#collapse[aria-expanded=false]').waitFor();
      assert.equal(await loc('#tlFold').getAttribute('aria-expanded'),'false');
      await click('tlFold');
    }
    await frames(race?3:1,half);
    await shot('live');
    if(race){
      const leader=JSON.parse(states[half-1]).players[0];
      assert.equal(await loc('#leaderName').innerText(),leader.name);
      assert.equal(await loc('#leadGates').innerText(),leader.gate+' / '+raceGates.length+' gates');
      await click('broadcast');await shot('projector-live');
      assert.match(await loc('#broadcastNote').innerText(),/Fastest leg to gate/);
      assert.equal(await loc('#broadcastOrder li').count(),5);
      await click('broadcast');
    }
    await click('tlKey');await shot('key');await click('tlKey');
    await loc('[data-span="15000"]').click();await shot('short');
    await loc('[data-span="0"]').click();
    await settle();
    // Locate the first orange event by what was drawn, independent of the
    // scale code. Hovering and clicking it should seek the actual 3D map.
    const chart=loc('#tlPlot');
    const mark=await chart.evaluate(el=>{
      const c=el.getContext('2d'),pixels=c.getImageData(0,0,el.width,el.height).data;
      for(let y=19;y<=32;y++)for(let x=102;x<el.width;x++){
        const i=(y*el.width+x)*4;
        if(pixels[i]>248&&pixels[i+1]<185&&pixels[i+2]<119&&pixels[i+3]>242)return {x:x+1,y:y+1};
      }
    });
    assert.ok(mark,'No event marker drawn');
    await chart.hover({position:mark});
    await page.waitForSelector('.tl-hint:not([hidden])');
    if(race)assert.match(await loc('.tl-hint').innerText(),/Aster.*Gate 1/);
    await chart.click({position:mark});
    await page.waitForSelector('.timeline[data-state=Replay]');
    assert.equal(await loc('#play').getAttribute('aria-label'),'Play replay');
    assert.ok(Number(await cursor())<8);
    if(race)assert.equal(await loc('#pilotName').textContent(),'Aster');
    await closeReview();await page.waitForSelector('.timeline[data-state=Live]');
    if(race)assert.ok(await loc('#inspect').isHidden());
    const rect=await chart.boundingBox();
    await page.mouse.move(rect.x+rect.width*.2,rect.y+rect.height-12);
    await page.mouse.down();
    await page.mouse.move(rect.x+rect.width*.58,rect.y+rect.height-12,{steps:5});
    await page.mouse.up();await settle();
    const fraction=Number(await cursor())/Number(await chart.getAttribute('aria-valuemax'));
    assert.ok(fraction>.45&&fraction<.67,'dragged time disagrees with scale');
    if(!race)assert.equal(await loc('#clock').innerText(),await loc('#cursor').innerText());
    await closeReview();await page.waitForSelector('.timeline[data-state=Live]');
    await click('tlList');await shot('events');
    const event=loc('#tlDrawer .tl-items button:enabled');
    assert.ok(await event.count()>2);
    await event.nth(2).click();
    await page.waitForSelector('.timeline[data-state=Replay]');await shot('paused');
    const parked=await cursor();
    await click('tlList');await event.nth(7).waitFor();
    const entry=await event.nth(7).elementHandle();
    await entry.evaluate(b=>{b.focus({preventScroll:true});b.parentElement.scrollTop=200});
    const before=await entry.boundingBox();
    await frames(half,states.length-1);assert.equal(await cursor(),parked);
    const after=await entry.boundingBox();
    assert.ok(after&&Math.abs(after.y-before.y)<2,'incoming events displaced the selected entry');
    assert.ok(await entry.evaluate(b=>b===document.activeElement));
    await click('tlList');
    await closeReview();
    await page.waitForSelector('.timeline[data-state=Live]');
    await frames(states.length-1,states.length);await shot('final');
    if(race){
      const [first,second]=JSON.parse(states.at(-1)).players;
      assert.equal(await loc('#raceClock').innerText(),clock(first.finish));
      assert.equal(await loc('#leaderName').innerText(),first.name);
      assert.equal(await loc('#roster [data-medal="1"] b').innerText(),first.name);
      assert.equal(await loc('#roster [data-medal="2"] small').innerText(),'+'+(Math.round((second.finish-first.finish)/10)/100).toFixed(2)+' s');
      await click('broadcast');await shot('projector-final');
      assert.equal(await loc('#broadcastTime').innerText(),clock(first.finish));
      await click('broadcast');
    }
    await loc('#tlPlot').press('Home');await page.waitForSelector('.timeline[data-state=Replay]');
    await loc('#tlPlot').press('ArrowRight');await settle();
    assert.ok(Number(await cursor())>=1);
    await loc('#tlPlot').press('End');await page.waitForSelector('.timeline[data-state=Final]');
    await chart.press('End');await settle();
    assert.equal(await loc('.timeline').getAttribute('data-state'),'Final');
    await click('tlFold');await shot('fold');
    await page.setViewportSize({width:390,height:744});await shot('phone');
    if(race){
      assert.ok(await loc('#roster li').last().evaluate(el=>
        el.getBoundingClientRect().bottom<=document.getElementById('controls').getBoundingClientRect().top+1),
        'all five positions should fit above the rematch controls');
    }
    await loc('#tlFold').tap();await shot('phone-open');
    await loc('#tlList').tap();await shot('phone-list');
    await event.nth(1).tap();await shot('phone-replay');
    for(const [width,height] of [[320,568],[568,320],[844,390],[1024,780]]){
      await page.setViewportSize({width,height});await settle();
      if(await loc('#tlFold').getAttribute('aria-expanded')==='false')await loc('#tlFold').tap();
      await shot('size-'+width);
      await checkSpace();
    }
    await closeReview();
    // Reopen from a fresh room clock, already in progress. Gate splits can
    // predate local map frames. Completed Baylight rounds have full orders.
    const push=async index=>{
      const next=JSON.parse(states[index]);
      next.heat++;
      socket.send(JSON.stringify(next));await settle();
    };
    await push(0);
    assert.equal(await loc('#tlFold').getAttribute('aria-expanded'),'false');
    if(race){
      await click('heats');await shot('previous-heat');
      assert.equal(await loc('#heatHistory li').count(),1);
      assert.equal(await loc('#heatHistory div').count(),5);
      await click('pilots');
    }
    await push(half);
    if(race)await click('tlFold');
    await page.waitForSelector('.timeline[data-state=Live]');
    assert.ok(Number(await chart.getAttribute('aria-valuemin'))>5);
    await click('tlList');await page.waitForSelector('#tlDrawer button[data-event]:disabled');
    await push(states.length-1);
    await page.waitForSelector('.timeline[data-state=Final]');
    if(race)assert.equal(await loc('#tlDrawer button[data-event]').count(),5*raceGates.length);
    else assert.equal(await loc('#tlDrawer button[data-event]:disabled').count(),0);
    await click('tlList');
    if(race){
      const tied=JSON.parse(states.at(-1));
      tied.heat+=2;
      const [winner,joint]=tied.players;
      joint.finish=winner.finish;joint.rank=1;joint.splits[joint.splits.length-1]=joint.finish;
      const retired=tied.players.at(-1);
      retired.dnf=true;retired.rank=null;retired.finish=null;retired.splits.pop();retired.gate--;
      socket.send(JSON.stringify(tied));
      await page.waitForFunction(()=>document.getElementById('phase').textContent==='Joint winners');
      assert.equal(await loc('#roster [data-medal="1"]').count(),2);
      assert.equal(await loc('#roster [data-medal="2"]').count(),0);
      assert.equal(await loc('#roster li').last().locator('strong').innerText(),'DNF');
      assert.equal(await loc('#heatHistory li').count(),3);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(commands,[]);
    console.log('PASS',mode,states.length,'snapshots and local replay');
  }catch(e){
    await shot('error');console.error(mode,errors,commands);throw e;
  }finally{await page.close()}
 }
 // The viewer and the invitation must still work on a partial load.
 if(!process.argv[5]||process.argv[5]==='missing'){
  for(const [race,file] of [[true,'history.js'],[false,'strip.js'],[true,'timeline.css']]){
    const page=await browser.newPage({viewport:{width:1210,height:766},serviceWorkers:'block'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    let blocked=0;
    await page.route('**/c3/'+file,route=>{blocked++;return route.abort()});
    try{
      await page.goto(origin+(race?'/c3/':'/c3/baylight?map=marina'));
      await page.waitForSelector(race?'#link[data-link=live]':'#demo');
      await page.waitForSelector(race?'#stage[data-layer="3d"]':'#field.presented');
      if(race){
        await page.waitForSelector('#quickQR canvas');
      }else{
        await page.click('#demo');await page.waitForSelector('body[data-phase=playing]');
        await page.click('#stopDemo');await page.waitForSelector('body[data-phase=lobby]');
      }
      assert.ok(blocked);
      assert.equal(await page.locator('#tlFold').count(),0);
      assert.deepEqual(errors,[]);
      console.log('PASS',race?'race':'baylight','without',file);
    }finally{await page.close()}
  }
 }
}finally{await browser.close()}
