import * as THREE from 'three';
import { lobbyPose,tourPose,tourStart,duration,chapters,chapterTime,mapStops } from './cinema.js';
import { createWorld } from './world.js';
import { Drone,droneView } from './drone.js';
import { sfx } from './sfx.js';
import { ChaseRig,Flight,distance } from './flight.js';
import { Tabletop,framePilot,plotFlight,tableTravel,tableBearing } from './tabletop.js';
import { TableLens } from './lens.js';
import { marinaHeading } from './orbit.js';
import { floatingBase } from './explore.js';
import { createScore } from './score.js';
import { groundEffect } from './ground-effect.js';
import { makeRing,makeBuoy,makeParcel } from './props.js';
import { RaceCourse } from './course.js';
import { raceColors } from './race.js';
import { needsAlignment } from './sprint.js';
import { createTourStamps } from './tour-stamps.js';

const byId=id=>document.getElementById(id);
function put(id,value) {
  if (byId(id).textContent!==String(value)) byId(id).textContent=value;
}
const symbol=(id,name)=>byId(id).querySelector('use').setAttribute('href','#'+name);
const clamp=THREE.MathUtils.clamp, tau=Math.PI*2;
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
// Opaque-origin practice frames do not have persistent browser storage.
const sessionRecords=new Map();
const storage={
  read(key){
    if(sessionRecords.has(key))return sessionRecords.get(key);
    try{return localStorage.getItem('skyport.'+key)} catch{return null}
  },
  save(key,value){
    sessionRecords.set(key,String(value));
    try{localStorage.setItem('skyport.'+key,value)} catch{}
  }
};
const roomCode=s=>s.toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,12);
const query=new URLSearchParams(location.search);
const call=byId('callsign'), room=byId('room');
// The public, solo hangar has no room or operator controls.
if(room){
  call.value=storage.read('pilot')||'Pilot '+(100+Math.floor(Math.random()*900));
  room.value=roomCode(query.get('room')||storage.read('room')||'BAY27')||'BAY27';
  const updateRoom=()=>{room.value=roomCode(room.value);byId('command').href='/?room='+(room.value||'BAY27')};
  room.oninput=updateRoom;
  updateRoom();
}
const choices=[...document.querySelectorAll('[data-mission]')];
const standalone=!!byId('launchAR');
const touch=matchMedia('(pointer: coarse)').matches;
if(touch){
  for(const el of document.querySelectorAll('#sticks small'))el.hidden=true;
  for(const el of document.querySelectorAll('button[title]'))el.title=el.title.replace(/ \([A-Za-z]+\)$/,'');
}else{
  byId('left').setAttribute('aria-label','Left stick. Turn and lift with the arrow keys.');
  if(standalone)put('mapHint','Drag to turn the map. Scroll to zoom.');
}
const rooms=standalone&&globalThis.skyportRooms;
let liveRace=null;
let redraw=true;
let selected;
function choose(id) {
  // Unknown or retired standalone modes fall back to Map tour, the first choice.
  const button=choices.find(b=>b.dataset.mission===id)||choices[0];
  selected=button.dataset.mission;
  redraw=true;
  if(standalone){
    const map=selected==='tour',launch=byId('launch');
    launch.querySelector('span').textContent=map?'Start tour':'Fly in 3D';
    byId('turntable').setAttribute('aria-label',map?'Rotate the floating map':'Rotate drone');
  }
  for(const b of choices) b.setAttribute('aria-pressed',String(b===button));
  put('missionHint',selected==='tour'?'Drag to turn the map.':button.querySelector('small').textContent);
  if(rooms)rooms.select(selected);
  if(room){
    room.disabled=selected==='sprint';
    byId('flightForm').classList.toggle('solo',room.disabled);
  }
}
for(const b of choices) b.onclick=()=>choose(b.dataset.mission);
choose(query.get('mission')||(rooms?.enabled?'race':null));
const recovery=byId('restoreScene');
let world,routes,drone,parcel,buoy,ring,game,name,code,view=0,night=!standalone;
let resume,seq,phase;
const rig=new ChaseRig();
let gentle=storage.read('gentle')==='on';
function lessonLabel() {
  if(storage.read('lesson')==='complete') {
    byId('lesson').querySelector('span').textContent='Replay lesson';
    symbol('lesson','check');
  }
  byId('gentle').setAttribute('aria-pressed',String(gentle));
}
lessonLabel();
byId('gentle').onclick=()=>{
  gentle=!gentle;
  storage.save('gentle',gentle?'on':'off');
  lessonLabel();
};
let socket,selfId,retry,poseTimer,toastTimer,lastSnapshot=0;
const peers=new Map();
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const cameraModes=['Chase','Cockpit','Orbit'];
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s)%60).padStart(2,'0');
let liveColor=0xff8b46;
const peerColor=0x58e7ff;
const table=new Tabletop(byId('sky'));
let base,previewMap=false,mapStop=null;
const lapKey=()=>selected+'.v1.'+(gentle?'gentle':'standard');
const raceTime=seconds=>{
  const ticks=Math.round(seconds*100);
  return clock(Math.floor(ticks/100))+'.'+String(ticks%100).padStart(2,'0');
};
let startOnTable=false,requesting=false,requestId=0,ghost,course,staging=false;
const rivalModels=[];
const lens=new TableLens(byId('lens'),()=>{
  stopLens();
  if(mapStop!==null)flash('Camera paused. Tap AR to reconnect.');
  else if(game)flash('Camera paused. Tap Use camera to reconnect.');
});
function setStartView(on){
  startOnTable=on;
  if(!byId('startTable'))return;
  byId('startTable').setAttribute('aria-pressed',String(on));
  byId('startChase').setAttribute('aria-pressed',String(!on));
  byId('tableNote').hidden=!on||!!globalThis.DeskPort;
}
if(byId('startTable')){
  byId('startTable').onclick=()=>setStartView(true);
  byId('startChase').onclick=()=>setStartView(false);
}
if(!standalone)setStartView(query.get('view')==='table');
byId('cameraToggle').hidden=!!globalThis.DeskPort;
function cameraStatus(){
  byId('cameraToggle').setAttribute('aria-pressed',String(lens.active));
  const label=requesting?'Cancel camera':lens.active?'Stop camera':'Use camera';
  byId('cameraToggle').querySelector('span').textContent=label;
  byId('cameraToggle').setAttribute('aria-label',label);
  byId('cameraToggle').title=label;
  if(standalone){
    symbol('cameraToggle',requesting?'close':lens.active?'stopCamera':'camera');
    byId('mapFilm').querySelector('span').textContent=lens.active?'Stop AR & fly':'Flyover';
    const stop=byId('stopLens');
    stop.hidden=!requesting&&!lens.active;
    stop.title=label;
    stop.setAttribute('aria-label',label);
    symbol('stopLens',requesting?'close':'stopCamera');
  }
  document.body.classList.toggle('cameraPending',requesting);
  document.body.classList.toggle('cameraOn',lens.active);
}
function stopLens(){
  ++requestId;requesting=false;
  lens.stop();
  cameraStatus();
  if(mapStop!==null)visit(mapStop);
}
byId('cameraToggle').onclick=async()=>{
  if(!table.active||(!game&&mapStop===null)||game?.complete)return;
  if(requesting||lens.active){stopLens();return}
  const id=++requestId;
  requesting=true;cameraStatus();
  try{
    if(await lens.start() && id===requestId){
      lens.recenter();
      if(mapStop!==null)visit(mapStop,true);
      else if(!game.race)flash(standalone?'Right stick moves across the screen. Pinch to zoom.':'Camera on. Drag to turn the model. Pinch to zoom.',3200);
    }
  }catch(error){
    if(id===requestId)flash(error.message,4800);
  }finally{
    if(id===requestId){requesting=false;cameraStatus()}
  }
};
if(standalone)byId('stopLens').onclick=stopLens;
function updateFollow(){
  byId('followTable').setAttribute('aria-pressed',String(table.follow));
  if(standalone)byId('followTable').querySelector('span').textContent=table.follow?'Free view':'Follow drone';
}
function recenter(){
  const heading=game?.goal?game.bearing(game.goal):game?.yaw;
  table.home(standalone,game?.p,heading);lens.recenter();updateFollow();
}
byId('centerTable').onclick=recenter;
const findDrone=byId('findDrone');
// The canvas extends behind the HUD. Cache its obstacles on layout changes
// so finding a drone under a thumb never forces layout on animation frames.
let controlBounds=[];
if(standalone&&globalThis.ResizeObserver){
  const controls=[...document.querySelectorAll('#banner, #raceTrack, #switchMode, #toast, .flightbar button, .stick, #face, .metrics, #mapDock')];
  const observer=new ResizeObserver(()=>{
    controlBounds=controls.map(el=>({box:el.getBoundingClientRect(),round:el.classList.contains('stick')}))
      .filter(({box})=>box.width&&box.height);
    if(mapStop!==null)fitMap();
    else if(table.panel&&(table.panel.w!==innerWidth||table.panel.h!==innerHeight))table.panel=null;
  });
  for(const el of [...controls,byId('hud')])observer.observe(el);
}
function underControls(x,y,radius){
  const pad=findDrone?.hidden?radius*.4:radius*.8;
  if(x<pad||y<pad||x>innerWidth-pad||y>innerHeight-pad)return true;
  for(const {box,round} of controlBounds){
    if(round){
      if(Math.hypot(x-box.x-box.width/2,y-box.y-box.height/2)<box.width/2+pad)return true;
    }else if(x>=box.left-pad&&x<=box.right+pad&&y>=box.top-pad&&y<=box.bottom+pad)return true;
  }
  return false;
}
function followDrone(){
  table.cancelDrag();
  table.alignment=null;
  table.follow=true;table.zoom=game?.race?1.53:1;lens.recenter();updateFollow();
}
if(findDrone)findDrone.onclick=followDrone;
byId('followTable').onclick=()=>{
  if(table.follow)recenter();
  else followDrone();
};
function faceLabel(){
  if(!standalone)return;
  put('faceLabel','Line up');
  const label=(table.active?'Line up the view and drone with the goal':game?.timed?'Line up with the next gate':'Line up with the destination')+(touch?'':' (F)');
  byId('face').setAttribute('aria-label',label);
  byId('face').title=label;
}
function showTable(active){
  if(table.active!==active){
    clearTimeout(toastTimer);
    byId('toast').hidden=true;
  }
  table.active=active;
  if(!active){stopLens();if(!game?.race)staging=false}
  recenter();
  if(active&&game?.race)followDrone();
  world.setTable(active);
  if(!active){world.camera.clearViewOffset();rig.reset()}
  document.body.classList.toggle('tableMode',active);
  byId('table').setAttribute('aria-pressed',String(active));
  byId('table').setAttribute('aria-label',active?'Return to 3D flight':'Open tabletop');
  byId('tableTools').hidden=!active;
  if(findDrone)findDrone.hidden=true;
  byId('plot').toggleAttribute('hidden',!active);
  byId('hint').textContent=active?(touch?'Drag to rotate. Pinch to zoom.':'Drag to rotate. Scroll to zoom.'):
    touch?'Use the sticks. Release to hover.':'Use the sticks or keyboard. Release to hover.';
  if(standalone){
    if(active)put('hint','Right stick moves on screen. Drag to rotate. '+(touch?'Pinch':'Scroll')+' to zoom.');
    put('stickAxis',active?'Move':'Pitch / Roll');
    byId('right').setAttribute('aria-label',active?'Right stick. Move in the direction you see on screen.':
      touch?'Right stick. Move forward, back and sideways.':'Right stick. Move with W A S D.');
    faceLabel();
  }
  byId('view').querySelector('span').textContent=active?'Exit table':cameraModes[view];
  byId('view').setAttribute('aria-label',active?'Exit tabletop':'Change camera view');
  droneView.scale=1;
}
function toggleTable(){
  if(!game||game.complete)return;
  showTable(!table.active);
  if(table.active&&!game.race)flash(touch?'Drag to rotate. Pinch to zoom.':'Drag to rotate. Scroll to zoom.');
}
byId('table').onclick=toggleTable;
let rewardNotice=false;
function flash(text,ms=2200,reward=false) {
  clearTimeout(toastTimer);
  rewardNotice=reward;
  byId('toast').hidden=false;
  put('toast',text);
  toastTimer=setTimeout(()=>{byId('toast').hidden=true},ms);
}

// One joined socket per flight. Practice points never enter the shared game.
function send(message) {
  if(socket?.readyState!==WebSocket.OPEN || socket.bufferedAmount>64000) return false;
  socket.send(JSON.stringify(message));
  return true;
}
function pose() {
  if(!game || !selfId) return;
  if(performance.now()-lastSnapshot>6000) { socket.close(); return; }
  send({type:'pose',seq:seq++,...game.p,yaw:game.yaw,score:game.mission==='tag'?0:game.points,stage:game.stage});
}
function disconnected() {
  selfId=null;
  clearInterval(poseTimer);
  byId('signal').classList.remove('live');
  put('signal','Solo · '+code);
  byId('assist').disabled=true;
  put('round','');
  if(game) { game.peers=[]; game.me=game.order=null; }
}
function disconnect() {
  clearTimeout(retry);
  if(socket) { socket.onclose=socket.onmessage=socket.onopen=null;socket.close();socket=null; }
  disconnected();
}
function connect() {
  disconnect();
  if(!game || game.complete || game.timed || game.mission==='lesson' || document.hidden) return;
  const url=new URL('/live',location.href);
  url.protocol=location.protocol==='https:'?'wss:':'ws:';
  const ws=socket=new WebSocket(url);
  ws.onopen=()=>send({type:'join',role:'pilot',room:code,name,mission:game.mission,resume});
  ws.onmessage=({data})=>{
    if(socket!==ws) return;
    const msg=JSON.parse(data);
    if(msg.type==='error') { flash(msg.message);return; }
    lastSnapshot=performance.now();
    if(msg.type==='welcome') {
      if(resume) flash(msg.resumed?'Reconnected · flight restored':'Rejoined as a new pilot');
      selfId=msg.id;
      resume=typeof msg.resume==='string'?msg.resume:undefined;
      seq=0;
      put('signal','Live · '+code);
      byId('signal').classList.add('live');
      pose();
      poseTimer=setInterval(pose,100);
      return;
    }
    if(msg.type!=='state') return;
    game.peers=msg.players.filter(q=>q.id!==selfId);
    const before=game.me;
    game.me=msg.players.find(q=>q.id===selfId);
    if(before && game.mission==='tag' && game.me && before.it!==game.me.it) {
      if(game.me.score>before.score) { sfx.ok();flash('Tag! +100 points'); }
      else flash(game.me.it?'You’re it · chase the nearest drone':'Fly clear of the chaser');
    }
    const order=msg.orders?.find(q=>q.unitId===selfId);
    if(order && order.id!==game.order?.id) { sfx.tap(); game.align=false; }
    if(!order && game.order) {
      const receipt=msg.log?.find(e=>e.unitId===selfId && e.orderId===game.order.id);
      if(receipt?.kind==='arrival') {
        sfx.ok();
        flash(receipt.points?'C3 arrival · +25 team points':'C3 marker reached');
      } else flash(receipt?.kind==='clear'?'C3 cancelled assignment · Resume mission':'Back to your mission');
    }
    game.order=order;
    byId('assist').disabled=!!msg.reports?.some(q=>q.unitId===selfId);
    const r=msg.round;
    if(r?.phase==='debrief' && phase && phase!=='debrief') {
      const result=r.table?.find(p=>p.id===selfId);
      const catches=game.mission==='tag'?' · '+(result?.catches||0)+' tags':'';
      flash((r.result||'Round over')+' · Team '+r.score+' pts'+catches,6500);
    }
    phase=r?.phase;
    put('round',!r||r.phase==='lobby'?'':(r.phase==='active'?clock(r.remaining):r.phase)+' · '+r.score);
  };
  ws.onclose=()=>{
    disconnected();
    if(game && !document.hidden) retry=setTimeout(connect,2500);
  };
}
byId('ack').onclick=()=>{
  if(game?.order) send({type:'ack',orderId:game.order.id});
};
byId('assist').onclick=()=>{
  if(send({type:'report',kind:'sos'})) {byId('assist').disabled=true;flash('Help requested from C3');}
};

// On small screens the first steering input clears the secondary controls.
// A deliberate choice to expand them lasts until the pilot leaves this flight.
const hud=byId('hud'),hudToggle=byId('hudToggle');
const modePicker=byId('modePicker'),switchMode=byId('switchMode');
const flightPanel=byId('flightPanel');
const littleScreen=matchMedia('(max-width: 760px), (max-height: 540px)');
let compact=false,automatic=false;
function flightDetails(hide) {
  if(!hudToggle)return;
  compact=hide;
  hud.classList.toggle('compact',compact);
  const label=compact?'Show flight details':'Hide flight details';
  hudToggle.setAttribute('aria-label',label);
  hudToggle.setAttribute('aria-expanded',String(!compact));
  hudToggle.title=label+(touch?'':' (H)');
  if(standalone)hudToggle.querySelector('span').textContent=compact?'Show details':'Hide details';
  symbol('hudToggle',compact?'contract':'expand');
}
function toggleDetails() {
  if(!hudToggle||hudToggle.hidden||!game||game.complete)return;
  automatic=false;
  flightDetails(!compact);
}
if(hudToggle){
  hudToggle.onclick=toggleDetails;
  byId('sky').addEventListener('click',()=>{
    // Tabletop taps also end rotation and pinch gestures.
    if(compact && !table.active)toggleDetails();
  });
}

// Both joysticks support concurrent pointers. Cancel and blur always release them.
const keys=new Set();
const makeStick=id=>{
  const el=byId(id),thumb=el.querySelector('i');
  let lastX=0,lastY=0;
  const stick={active:null,x:0,y:0,
    paint(x,y){
      if(x===lastX&&y===lastY)return;
      lastX=x;lastY=y;
      const length=Math.hypot(x,y),scale=Math.max(1,length);
      x/=scale;y/=scale;
      if(!standalone){thumb.style.transform='translate('+x*100+'%,'+(-y*100)+'%)';return}
      el.classList.toggle('deflected',length>0);
      el.style.setProperty('--x',x);
      el.style.setProperty('--y',-y);
      el.style.setProperty('--travel',Math.min(1,length));
      if(length)el.style.setProperty('--turn',Math.atan2(-y,x)+'rad');
    },
    reset(){this.active=null;this.x=this.y=0;this.paint(0,0)}
  };
  function move(e) {
    if(e.pointerId!==stick.active) return;
    const r=el.getBoundingClientRect();
    const x=(e.clientX-r.left-r.width*.5)/(r.width*.36), y=(r.top+r.height*.5-e.clientY)/(r.height*.36);
    const scale=Math.max(1,Math.hypot(x,y));
    stick.x=x/scale;stick.y=y/scale;
    stick.paint(stick.x,stick.y);
  }
  el.onpointerdown=e=>{
    if(stick.active!==null||e.button>0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);stick.active=e.pointerId;move(e);
  };
  el.onpointermove=move;
  el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>{if(stick.active===e.pointerId) stick.reset()};
  return stick;
};
const left=makeStick('left'),right=makeStick('right');
const release=()=>{keys.clear();left.reset();right.reset();table.cancelDrag();grab=null};
if(flightPanel){
  // A second thumb can release a button while the first is still steering.
  // Mobile browsers do not reliably synthesize a click after that gesture.
  // Consume just this button's touch end and leave the stick captured.
  const touchButton=e=>{
    const button=e.target.closest('button');
    // Chrome can make the end event non-cancelable once two thumbs
    // have moved. A joystick gesture still needs its second action.
    if(!button||(!e.cancelable&&e.currentTarget!==hud))return;
    if(e.cancelable)e.preventDefault();
    for(const touch of e.changedTouches){
      if(button.contains(document.elementFromPoint(touch.clientX,touch.clientY))){
        button.click();
        break;
      }
    }
  };
  for(const panel of [hud,flightPanel,modePicker,byId('complete')])
    panel.addEventListener('touchend',touchButton,{passive:false});
  byId('flightMenu').onclick=()=>{
    if(!game||game.complete||flightPanel.open)return;
    release();
    sfx.hum(0);
    flightPanel.showModal();
  };
  byId('closePanel').onclick=byId('resumePanel').onclick=()=>flightPanel.close();
  byId('flightActions').addEventListener('click',event=>{
    if(event.target.closest('button')&&flightPanel.open)flightPanel.close();
  });
}
addEventListener('blur',release);
addEventListener('orientationchange',release);
document.addEventListener('visibilitychange',()=>{
  release();
  if(!game) return;
  if(document.hidden) sfx.hum(0);
  else if(game.timed||game.mission==='lesson') return;
  else if(!socket || socket.readyState>1) connect();
});
addEventListener('pagehide',disconnect);
addEventListener('pageshow',e=>{if(e.persisted && game && !game.timed && game.mission!=='lesson')connect()});
addEventListener('keydown',e=>{
  if(recovery?.open||leaveFlight?.open||byId('raceQR')?.open)return;
  if(tour)return tourKeys(e);
  if(mapStop!==null&&!modePicker.open&&!e.metaKey&&!e.ctrlKey&&!e.altKey)return mapKeys(e);
  if(!game || game.complete || modePicker?.open || flightPanel?.open || e.metaKey || e.altKey || e.ctrlKey) return;
  if(e.code.startsWith('Arrow')) e.preventDefault();
  keys.add(e.code);
  if(e.repeat) return;
  if(e.code==='KeyT')toggleTable();
  if(e.code==='KeyR'&&table.active)recenter();
  if(e.code==='KeyC') cycle();
  if(e.code==='KeyH') toggleDetails();
  if(e.code==='KeyM'&&switchMode&&!switchMode.hidden)switchMode.click();
  if(e.code==='KeyF') faceGoal();
  if(e.code==='Escape'){e.preventDefault();requestDeparture(exit)}
});
addEventListener('keyup',e=>keys.delete(e.code));
function input() {
  let axes=[];
  try { axes=Array.from(navigator.getGamepads?.()||[]).find(x=>x?.mapping==='standard')?.axes||[]; } catch {}
  const analog=i=>Math.abs(axes[i])>.1?axes[i]:0;
  const key=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
  const yaw=left.x || key('ArrowRight','ArrowLeft') || key('KeyE','KeyQ') || analog(0);
  const lift=left.y || key('ArrowUp','ArrowDown') || (table.active?0:key('KeyR','KeyX')) || -analog(1);
  const strafe=right.x || key('KeyD','KeyA') || analog(2);
  const forward=right.y || key('KeyW','KeyS') || -analog(3);
  if(left.active===null) left.paint(yaw,lift);
  if(right.active===null) right.paint(strafe,forward);
  return {yaw,lift,strafe,forward};
}
function cycle() {
  if(table.active){showTable(false);return}
  view=(view+1)%cameraModes.length;
  byId('view').querySelector('span').textContent=cameraModes[view];
  flash(cameraModes[view],950);
}
byId('view').onclick=cycle;
function faceGoal(){
  liveRace?.align();
  game.face();
  if(!standalone||!table.active||!game.goal||game.mission==='lesson')return;
  lens.recenter();
  table.aim(game.p,game.bearing(game.goal),reduceMotion,game.goal,innerWidth/innerHeight);
}
byId('face').onclick=faceGoal;
function lightingControls(){
  if(standalone){
    document.body.classList.toggle('daylight',!night);
    byId('chromeColor').content=night?'#0b1220':'#ecf6fc';
    byId('light').querySelector('span').textContent=night?'Daylight':'Dusk';
  }
  for(const id of ['light','tourTime','hangarTime',...(standalone?['mapLight']:[])]){
    symbol(id,night?'sun':'moon');
    const label=night?'Switch to daylight':'Switch to dusk';
    byId(id).setAttribute('aria-label',label);
    byId(id).title=label;
  }
  const label=byId('hangarTime').querySelector('span');
  if(label)label.textContent=night?'Daylight':'Dusk';
}
lightingControls();
byId('light').onclick=byId('tourTime').onclick=byId('hangarTime').onclick=()=>{
  if(!world)return;
  night=!night;world.setNight(night);lightingControls();
  if(previewMap||mapStop!==null)base(true,night);
};
function soundIcon(){
  symbol('sound',sfx.muted?'sound-off':'sound-on');
  if(standalone)byId('sound').querySelector('span').textContent=sfx.muted?'Sound on':'Mute sound';
  byId('sound').setAttribute('aria-pressed',String(!sfx.muted));
  byId('sound').setAttribute('aria-label',sfx.muted?'Turn sound on':'Mute sound');
}
byId('sound').onclick=()=>{sfx.setMuted(!sfx.muted);soundIcon();sfx.tap()};
soundIcon();

function enter(lesson=false,keepView=false) {
  if(!world || !routes || tour) return;
  setPreview(false);
  world.camera.userData.closeup=false;
  if(standalone&&!lesson&&selected==='tour')return openMap();
  globalThis.deskMode?.(lesson?'lesson':selected);
  name=call?.value.trim()||'Pilot';code=roomCode(room?.value||'BAY27')||'BAY27';
  if(room){storage.save('pilot',name);storage.save('room',code)}
  resume=undefined;phase=null;rig.reset();
  const sprint=!lesson && selected==='sprint';
  const online=!lesson&&selected==='race'&&rooms?.enabled;
  const soloLap=sprint||(!online&&!lesson&&selected==='race');
  game=new Flight(lesson?'lesson':selected,routes,world.field,{
    gentle,touch,pilotControls:standalone,scanZone:standalone,
    ghost:soloLap?storage.read(lapKey()):null,seed:Math.random()*Math.PI*2,
    seat:online?0:undefined
  });
  if(standalone){
    hud.classList.toggle('exploring',game.scanning);
    byId('face').querySelector('svg').style.transform='';
    if(game.scanning)byId('face').setAttribute('aria-describedby','objective action');
    else byId('face').removeAttribute('aria-describedby');
    hud.classList.toggle('racing',!!game.race);
    hud.classList.toggle('timed',!!game.timed);
    byId('raceTrack').hidden=!game.race;
    put('round','');
  }
  if(online){
    liveRace=rooms.begin(game,gentle,exit,flash);
  }else if(game.race){
    // Keep the chosen finish. Swap the matching AI to orange if the pilot
    // is flying Lagoon or Orchid, so the three aircraft always read apart.
    const track=byId('raceTrack');
    track.style.setProperty('--you','#'+liveColor.toString(16).padStart(6,'0'));
    for(const pilot of game.race.rivals){
      const clash=pilot.seat===1?liveColor===finishes.lagoon:liveColor===finishes.orchid;
      const paint=raceColors[clash?0:pilot.seat];
      const model=new Drone(world.scene,{color:parseInt(paint.slice(1),16),trail:true,name:pilot.name,high:false});
      model.lockHeading=model.quiet=true;
      model.trail.width=.66;
      model.trail.mesh.material.opacity=reduceMotion?.25:.55;
      model.tilt={pitch:0,roll:0};
      model.pos.copy(pilot.flight.p);
      const key=pilot.name.toLowerCase(),badge=byId(key+'Badge');
      badge.style.setProperty('--pilot',paint);
      track.style.setProperty('--'+key,paint);
      rivalModels.push({pilot,model,badge,line:byId(key+'Line')});
    }
  }
  if(game.timed?.personal?.samples.length){
    ghost=new Drone(world.scene,{color:sprint?peerColor:0x59f5bc,trail:true,name:'Personal best',high:false});
    ghost.lockHeading=ghost.quiet=true;
    ghost.trail.mesh.material.opacity=reduceMotion?.14:.36;
  }
  resetParcel();
  byId('skip').hidden=!lesson;
  if(switchMode)switchMode.hidden=lesson;
  if(hudToggle){
    hudToggle.hidden=lesson;
    if(!keepView){
      automatic=!lesson;
      flightDetails(false);
    }
  }
  byId('face').hidden=lesson;
  byId('assist').hidden=lesson||!!game.timed;
  byId('left').classList.toggle('teaching',lesson);
  byId('right').classList.remove('teaching');
  call?.blur();room?.blur();release();
  if(!keepView){view=0;showTable(!lesson && startOnTable)}
  else if(game.race&&table.active)showTable(true);
  else faceLabel();
  staging=!!game.race&&!online||(sprint&&table.active);
  byId('countdown').classList.toggle('ready',staging);
  sfx.unlock();sfx.whoosh();
  put('identity',name);
  byId('hangar').hidden=true;byId('hud').hidden=false;
  byId('complete').close();byId('toast').hidden=true;
  if(lesson) {
    put('signal','Training');
    put('round','');
  } else if(game.timed){
    put('signal',online?'Live race':game.race?'Race Kite and Echo':'Solo time trial');put('round','');
  } else connect();
  // Show the new mode immediately, even if WebGL is recovering on this frame.
  if(standalone&&game.timed)guidance(0);
}
byId('lesson').onclick=()=>{
  byId('options')?.close();
  if(byId('launchAR'))setStartView(false);
  enter(true);
};
if(standalone)byId('learn').onclick=()=>byId('lesson').click();
byId('skip').onclick=()=>enter();
byId('flightForm').onsubmit=e=>{
  e.preventDefault();
  if(!world || !routes || tour || game)return;
  const camera=e.submitter?.id==='launchAR';
  if(standalone)setStartView(camera);
  enter();
  // iOS needs both permission requests in the original tap, before any await.
  if(camera)byId('cameraToggle').click();
};
// A round owns its targets, other aircraft and timers. The view and the
// camera stream belong to the flight session and survive a mode change.
function clearRound() {
  if(standalone){
    hud.classList.remove('timed');
    byId('face').classList.remove('turnNow');
  }
  if(mapStop!==null)closeMap();
  if(liveRace){
    liveRace.leave();liveRace=null;
    byId('raceTrack').hidden=true;
    hud.classList.remove('racing');
  }
  release();disconnect();
  clearTimeout(toastTimer);
  byId('toast').hidden=true;
  if(ghost){ghost.dispose();ghost=null}
  if(rivalModels.length){
    for(const {model,badge} of rivalModels){model.dispose();badge.hidden=true}
    rivalModels.length=0;
    byId('raceTrack').hidden=true;
    hud.classList.remove('racing');
  }
  course?.reset();
  byId('countdown').hidden=true;
  for(const {model,badge} of peers.values()) { model.dispose();badge.remove(); }
  peers.clear();
  ring.visible=parcel.visible=buoy.visible=false;
}
function exit() {
  redraw=true;
  clearRound();
  showTable(false);
  globalThis.deskMode?.('hangar');
  game=null;resume=undefined;sfx.hum(0);
  drone.setColor(liveColor);
  byId('hud').hidden=true;byId('hangar').hidden=false;
  byId('complete').close();
}
const leaveFlight=byId('leaveFlight');
let leaving;
// A room keeps its official clock while the modal is open. Releasing
// the sticks is safe. Sending "not ready" would cancel everyone's start.
export function requestDeparture(proceed){
  if(!leaveFlight||!game?.timed||game.complete||staging||(liveRace&&!liveRace.active))return proceed();
  release();
  sfx.hum(0);
  leaving=proceed;
  put('leaveTitle',game.sprint?'Leave Bay Sprint?':'Leave the race?');
  put('leaveNote',liveRace?'The heat keeps running. Leaving retires your drone from this heat.':
    'This lap is paused. Leaving discards this run and keeps your personal best.');
  put('quit',liveRace?'Leave heat':'End run');
  leaveFlight.showModal();
}
if(leaveFlight){
  byId('stay').onclick=()=>leaveFlight.close();
  leaveFlight.onclose=()=>{leaving=null};
  byId('quit').onclick=()=>{
    const proceed=leaving;
    leaveFlight.close();
    proceed?.();
  };
}
if(modePicker){
  // Reuse the hangar's names, artwork and game descriptions.
  const options=choices.map(choice=>{
    const id=choice.dataset.mission;
    const button=choice.cloneNode(true);
    button.removeAttribute('data-mission');
    button.id='play-'+id;
    button.onclick=()=>{
      modePicker.close();
      if(id===(mapStop!==null?'tour':game.mission))return;
      requestDeparture(()=>{
        clearRound();
        choose(id);
        // A plain tour uses the tabletop for browsing only. Keep an active AR session.
        if(standalone&&id!=='tour'&&!lens.active&&!requesting){
          view=0;
          showTable(false);
        }
        enter(false,true);
      });
    };
    byId('modeChoices').append(button);
    return button;
  });
  switchMode.onclick=()=>{
    if((!game&&mapStop===null)||game?.complete||game?.mission==='lesson'||modePicker.open)return;
    const current=mapStop!==null?'tour':game.mission;
    release();
    sfx.hum(0);
    for(const button of options)button.setAttribute('aria-pressed',String(button.id==='play-'+current));
    modePicker.showModal();
  };
  byId('resumeFlight').onclick=()=>modePicker.close();
}
byId('exit').onclick=()=>requestDeparture(exit);
byId('change').onclick=exit;
byId('again').onclick=()=>{
  if(game.race){clearRound();enter(false,true);return}
  exit();enter();
};
if(standalone)byId('nextRace').onclick=()=>{exit();choose('race');setStartView(false);enter()};
byId('complete').oncancel=e=>{e.preventDefault();exit()};
if(standalone)byId('finishLap').onclick=()=>{
  if(!game?.race?.continueLap())return;
  byId('complete').close();
  byId('raceTrack').hidden=true;
  for(const {model,badge} of rivalModels){
    model.mesh.visible=model.trail.mesh.visible=false;
    badge.hidden=true;
  }
  release();
  flash('Finish your lap for a time',1700);
};
function lapReport(lap){
  const record=lap.record();
  if(record)storage.save(lapKey(),record);
  const best=record?lap.time:lap.best;
  const splits=byId('splits');
  splits.hidden=!lap.splits.length;
  lap.splits.forEach((split,i)=>{
    const item=document.createElement('li'),time=document.createElement('strong');
    item.textContent=standalone?(i+1)+' · '+lap.route[i].name:'Gate '+(i+1);
    time.textContent=raceTime(split);
    if(standalone&&lap.personal){
      const delta=split-lap.personal.splits[i],diff=document.createElement('span');
      diff.textContent=(delta>0?'+':'')+delta.toFixed(2);
      diff.classList.toggle('ahead',delta<0);
      item.append(diff);
    }
    item.append(time);splits.append(item);
  });
  if(!standalone)return !!record;
  const finish=!!lap.medal,training=!!lap.heat;
  const target=record?(lap.best?'New best by '+(lap.best-lap.time).toFixed(2)+' s':'New best'):
    best?'Personal best '+raceTime(best):'No complete lap yet';
  put('lapBest',[game.race&&finish?lap.medal:null,target,
    lap.preset==='gentle'?'Gentle':'Standard'].filter(Boolean).join(' · '));
  const targets=Object.entries(lap.targets).map(([name,limit])=>{
    const item=document.createElement('li'),time=document.createElement('strong');
    item.textContent=name;time.textContent=clock(limit);
    item.classList.toggle('earned',lap.medal===name);
    item.append(time);
    return item;
  });
  byId('medalTargets').replaceChildren(...targets);
  const tip=byId('lapTip');
  tip.hidden=!game.race;
  if(game.race)tip.textContent=lap.tip();
  byId('lapDetails').open=false;
  byId('lapDetails').hidden=splits.hidden;
  put('splitTitle','Gate times · '+lap.splits.length+'/'+lap.route.length+(lap.personal?' · vs best':''));
  byId('finishLap').hidden=!game.race||finish||training||splits.hidden;
  byId('lapReport').hidden=false;
}
function finish() {
  release();pose();disconnect();sfx.ok();sfx.hum(0);
  stopLens();
  const splits=byId('splits');
  splits.hidden=true;
  splits.replaceChildren();
  if(standalone){
    byId('lapReport').hidden=true;
    byId('nextRace').hidden=!!game.timed;
    byId('again').querySelector('span').textContent=game.race?'Rematch':'Fly again';
    put('finishLabel',game.race?'RACE FINISH':game.sprint?'BAY SPRINT':'MISSION COMPLETE');
  }
  if(game.race){
    const {winner,winnerName,gap,rank,heat}=game.race;
    const margin=Math.abs(gap)<1?'Under 1 m':Math.round(Math.abs(gap))+' m';
    put('result',winner==='player'?'You won!':winner==='rival'?winnerName+' wins':'Dead heat');
    put('summary',heat?'Winner '+raceTime(heat.time)+' · Your lap '+raceTime(game.elapsed):
      (rank>1?'Winning time ':'')+raceTime(game.elapsed)+' · '+
      (winner==='draw'&&rank===1?'Tied for first':margin+(winner==='player'?' ahead':' behind'))+
      (rank>1?' · '+rank+' / 3':''));
    lapReport(game.race);
    byId('complete').showModal();
    return;
  }
  if(game.sprint){
    const race=game.sprint;
    put('result',race.medal+' · '+raceTime(game.elapsed));
    const improved=lapReport(race);
    put('summary',standalone?'Eight gates cleared':improved?'New personal best':'Best '+raceTime(race.best));
    byId('complete').showModal();
    return;
  }
  const key='best.'+game.mission, t=Math.ceil(game.elapsed), best=Math.min(t,Number(storage.read(key))||Infinity);
  storage.save(key,best);
  put('result',game.mission==='explore'?'Skyline explored':'Parcels delivered');
  const quality=game.mission==='delivery'?' · Handling '+game.rating+'/100':'';
  put('summary',game.points+' points · '+clock(t)+' · Best '+clock(best)+quality);
  byId('complete').showModal();
}

const target=new THREE.Vector3(),tmp=new THREE.Vector3(),offset=new THREE.Vector3();
let cargoState,attach,swingX,swingZ,rateX,rateZ;
const parcelAnchor=new THREE.Vector3();
function resetParcel() {
  cargoState=parcel.visible=false;
  attach=swingX=swingZ=rateX=rateZ=0;
}
function updateParcel(dt) {
  if(game.mission!=='delivery') return;
  if(game.cargo!==cargoState) {
    cargoState=game.cargo;
    if(!cargoState) parcelAnchor.copy(game.p);
  }
  const side=cargoState?1:-1;
  attach=reduceMotion?Number(cargoState):clamp(attach+side*dt*1.75,0,1);
  parcel.visible=attach>0;
  if(!parcel.visible) return;
  // Animate the straps around the hook while the box is attached. On release,
  // the drop keeps the last world position even if the pilot flies away.
  if(cargoState) parcelAnchor.copy(game.p);
  const step=dt/Math.max(1,Math.ceil(dt*90));
  for(let i=0;i<Math.ceil(dt*90);i++) {
    const x=cargoState&&!reduceMotion?game.pitch*.8:0;
    const z=cargoState&&!reduceMotion?game.roll*.7:0;
    rateX+=((x-swingX)*51-rateX*7)*step;
    rateZ+=((z-swingZ)*51-rateZ*7)*step;
    swingX+=rateX*step;swingZ+=rateZ*step;
  }
  const blend=attach*attach*(3-2*attach);
  parcel.position.copy(parcelAnchor);
  const floor=world.field.around(parcelAnchor.x,parcelAnchor.z,parcelAnchor.y).floor;
  parcel.position.y=Math.max(floor+5.35,parcelAnchor.y-.55-11*(1-blend));
  parcel.scale.setScalar(.1+.9*blend);
  parcel.rotation.set(swingX,game.yaw,swingZ,'YXZ');
}

let turn=0,targetTurn=0,grab=null,tour=null;
const rotating=byId('turntable');
// Mouse movement adds a small viewing offset, independent of drag and
// phone orientation. Never move a pin away while someone aims at it.
const hover={yaw:0,pitch:0,x:0,y:0,manual:false};
function restHover(){
  hover.x=hover.y=0;
}
function mapHover(dt){
  if(hover.manual||lens.active||requesting||reduceMotion)return null;
  if(grab||table.pointers.size)return hover;
  const k=1-Math.exp(-11*dt);
  hover.yaw+=(hover.x-hover.yaw)*k;
  hover.pitch+=(hover.y-hover.pitch)*k;
  return hover;
}
// Start a manual turn from exactly what the player was looking at. A
// pointer leaving the canvas must not undo part of a drag. The next
// landmark or Home re-enables the gentle mouse preview.
function takeMapControl(){
  if(hover.manual)return;
  hover.manual=true;
  if(lens.active||requesting||reduceMotion)return;
  table.azimuth+=hover.yaw;
  table.elevation+=hover.pitch;
}
function dismissMapHint(){
  byId('mapDock').classList.remove('teaching');
}
if(standalone&&!reduceMotion){
  const sky=byId('sky');
  for(const surface of [rotating,sky])surface.addEventListener('pointerleave',restHover);
  addEventListener('pointermove',e=>{
    if(hover.manual||selected!=='tour'||tour||lens.active||requesting||modePicker.open)return;
    const preview=e.target===rotating&&previewMap;
    if(!preview&&(e.target!==sky||mapStop===null))return;
    if(e.pointerType!=='mouse'||e.buttons||table.pointers.size||table.drag.active||grab)return;
    if(!preview&&stops.some(s=>!s.pin.hidden&&Math.hypot(e.clientX-s.x,e.clientY-s.y)<34)){
      hover.x=hover.yaw;
      hover.y=hover.pitch;
      return;
    }
    const panel=preview?mapPanel:table.panel;
    const w=panel?.width||innerWidth,h=panel?.height||innerHeight;
    hover.x=-.075*clamp(2*(e.clientX-(panel?.x??innerWidth/2))/w,-1,1);
    hover.y=.04*clamp(2*(e.clientY-(panel?.y??innerHeight/2))/h,-1,1);
  });
}
// The browser toolbar, safe areas and wrapping copy can all change the
// height of the opening. Only measure when the layout actually changes.
let opening,mapPanel;
if(standalone && typeof ResizeObserver!=='undefined'){
  const hangar=byId('hangar'),form=byId('flightForm'),header=hangar.querySelector('header');
  const measure=new ResizeObserver(()=>{
    if(hangar.hidden)return;
    const bottom=form.getBoundingClientRect().top;
    opening={top:header.getBoundingClientRect().bottom,bottom};
    const area=rotating.getBoundingClientRect();
    const portrait=innerWidth<innerHeight;
    const top=portrait?opening.top:area.top,end=portrait?bottom:area.bottom;
    mapPanel={x:area.left+area.width*.5,y:top+(end-top)*.49,
      width:Math.max(90,area.width*.98),height:Math.max(98,(end-top)*.88)};
    hangar.style.setProperty('--opening',bottom+'px');
  });
  for(const element of [hangar,form,header,rotating])measure.observe(element);
}
function showTurn(angle){
  rotating.setAttribute('aria-valuenow',String((Math.round(angle*180/Math.PI)%360+360)%360));
}
function spin(dx,dy=0){
  if(previewMap){
    takeMapControl();
    table.rotate(dx,dy);
    showTurn(mapAngle-table.azimuth-table.drag.yaw);
  }else{
    targetTurn+=dx*.012;
    showTurn(targetTurn);
  }
}
function resetTurn(){
  redraw=true;
  if(previewMap)resetMap();
  else targetTurn=0;
  showTurn(0);
}
rotating.onpointerdown=e=>{
  if(grab || e.button!==0)return;
  if(previewMap)table.cancelDrag();
  rotating.setPointerCapture(e.pointerId);grab={id:e.pointerId,x:e.clientX,y:e.clientY};
};
rotating.onpointermove=e=>{
  if(grab?.id!==e.pointerId)return;
  spin(e.clientX-grab.x,e.clientY-grab.y);
  grab.x=e.clientX;grab.y=e.clientY;
};
rotating.onpointerup=rotating.onpointercancel=rotating.onlostpointercapture=e=>{
  if(grab?.id!==e.pointerId)return;
  if(previewMap&&e.type!=='pointerup'){table.cancelDrag();showTurn(mapAngle-table.azimuth)}
  grab=null;
};
rotating.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','Home'].includes(e.code))return;
  e.preventDefault();
  if(e.code==='Home')resetTurn();
  else spin((e.code==='ArrowRight'?1:-1)*(previewMap?36:18));
};
rotating.ondblclick=resetTurn;
const finishes={ember:0xff8b46,lagoon:0x35deda,orchid:0xdf84ff,pearl:0xffffff};
function setFinish(key){
  if(!Object.hasOwn(finishes,key))key='ember';
  liveColor=finishes[key];
  for(const k of Object.keys(finishes))byId(k).setAttribute('aria-pressed',String(k===key));
  put('finish',key[0].toUpperCase()+key.slice(1));
  drone?.setColor(liveColor);
}
for(const key of Object.keys(finishes))byId(key).onclick=()=>{
  setFinish(key);storage.save('finish',key);
};
setFinish(storage.read('finish'));
const qualityPicker=byId('fidelity');
const preferred=query.get('quality')||storage.read('quality');
qualityPicker.value=['high','low','auto'].includes(preferred)?preferred:'auto';
qualityPicker.onchange=()=>{
  world?.setQuality(qualityPicker.value);storage.save('quality',qualityPicker.value);
};
const music=createScore();
let soundtrack=false;
function syncMusic(){
  if(!tour||tour.paused||document.hidden||recovery?.open||!soundtrack)music.pause();
  else if(!music.play(tour.time))soundtrack=false;
  symbol('tourMusic',soundtrack?'sound-on':'sound-off');
  byId('tourMusic').setAttribute('aria-pressed',String(soundtrack));
  byId('tourMusic').setAttribute('aria-label',soundtrack?'Mute music':'Play music');
}
byId('tourMusic').onclick=()=>{soundtrack=!soundtrack;syncMusic()};
document.addEventListener('visibilitychange',()=>{if(tour)syncMusic()});
addEventListener('pagehide',e=>{if(!e.persisted)music.dispose()});
function playback(paused){
  tour.paused=paused;syncMusic();
  symbol('playback',paused?'play':'pause');
  byId('playback').setAttribute('aria-label',paused?'Play':'Pause');
}
function cleanTour(clean){
  tour.clean=clean;
  byId('tour').classList.toggle('clean',clean);
  if(clean)byId('tour').focus?.();else byId('playback').focus?.();
}
function startTour(index=0){
  if(!world||game||tour)return;
  setPreview(false);
  if(mapStop!==null){
    if(lens.active||requesting)stopLens();
    table.active=false;
    table.cancelDrag();
    document.body.classList.remove('tableMode');
    hud.hidden=true;
    base(false,night);
    world.setTable(false);
    world.camera.clearViewOffset();
    byId('endTour').setAttribute('aria-label','Return to map tour');
  }
  tour={time:chapterTime(index),index,paused:false,clean:false};
  byId('hangar').hidden=true;byId('tour').hidden=false;
  playback(false);cleanTour(false);
  globalThis.deskMode?.('tour');
}
function endTour(){
  if(!tour)return;
  tour=null;music.pause();byId('tour').hidden=true;
  if(mapStop!==null){
    byId('endTour').setAttribute('aria-label','Return to hangar');
    hud.hidden=false;
    drone.mesh.visible=false;
    world.camera.userData.closeup=false;
    showTable(true);
    base(true,night);
    visit(mapStop);
    byId('mapFilm').focus?.();
    return;
  }
  byId('hangar').hidden=false;
  globalThis.deskMode?.('hangar');byId('watch').focus?.();
}
function seek(inc){
  const next=(tour.index+inc+chapters.length)%chapters.length;
  tour.index=next;tour.time=chapterTime(next);syncMusic();
}
byId('watch').onclick=()=>startTour();
byId('endTour').onclick=endTour;
byId('nextSite').onclick=()=>seek(1);
byId('prevSite').onclick=()=>seek(-1);
byId('clean').onclick=()=>cleanTour(true);
byId('tour').onclick=e=>{if(tour?.clean&&e.target===byId('tour'))cleanTour(false)};
byId('playback').onclick=()=>playback(!tour.paused);
function tourKeys(e){
  if(e.metaKey||e.altKey||e.ctrlKey||e.repeat)return;
  if(e.code==='Escape'){if(tour.clean)cleanTour(false);else endTour()}
  else if(e.code==='ArrowLeft')seek(-1);
  else if(e.code==='ArrowRight')seek(1);
  else if(e.code==='KeyH')cleanTour(!tour.clean);
  else if(e.code==='Space'&&e.target?.tagName!=='BUTTON')playback(!tour.paused);
  else return;
  e.preventDefault();
}
// Map tour and its home preview share the same floating model.
const level={pitch:0,yaw:0,roll:0};
const mapAngle=marinaHeading;
const mapElevation=()=>innerWidth<innerHeight?.805:.51;
function fitMap(){
  const dock=byId('mapDock').getBoundingClientRect();
  const bar=byId('exit').getBoundingClientRect();
  if(!dock.height||!bar.bottom)return;
  // Turn the phone without undoing an elevation chosen by dragging.
  if(table.elevation===table.panel?.elevation)table.elevation=mapElevation();
  const top=bar.bottom+9;
  const bottom=dock.top-13;
  table.panel={x:innerWidth*.5,y:(top+bottom)*.5,width:innerWidth*.945,height:Math.max(100,bottom-top),
    w:innerWidth,h:innerHeight,elevation:mapElevation()};
}
function resetMap(){
  restHover();
  hover.manual=false;
  hover.yaw=hover.pitch=0;
  table.home(true);
  table.azimuth=mapAngle;
  table.elevation=mapElevation();
  table.zoom=1;
  if(mapStop!==null&&!hud.hidden)fitMap();
}
// Each map stop shares its name, sight line and cut with the flyover.
// The first and last cuts feature the aircraft. Use Marina Bay as home.
const stops=standalone?mapStops.map((stop,index)=>{
  const pin=document.createElement('i');
  if(index)byId('mapPins').append(pin);
  return {name:stop.name,yaw:stop.yaw,frame:stop.frame,pin,focus:new THREE.Vector3(stop.x,stop.y,stop.z)};
}):[];
const tourStamps=standalone?createTourStamps(stops,storage):null;

function visit(index,reframe=false){
  redraw=true;
  mapStop=(index+stops.length)%stops.length;
  if(mapStop)dismissMapHint();
  const site=stops[mapStop];
  put('mapPlace',site.name);
  put('mapCount',mapStop?'Stop '+mapStop+' / '+(stops.length-1):'Overview');
  tourStamps.visit(mapStop);
  for(const s of stops)s.pin.classList.toggle('selected',s===site);
  // In AR, moving between markers must not reset the user's viewing angle.
  if(lens.active&&mapStop&&!reframe)return;
  resetMap();
  lens.recenter();
  if(mapStop&&!lens.active&&!requesting){
    table.focus.copy(site.focus);
    table.azimuth=site.yaw;
    table.site=site.frame;
    table.elevation=site.frame?.elevation??.59;
    table.zoom=site.frame?1:site.name==='Raffles Place'?4.5:7;
  }
}
function selectPin(x,y){
  let gap=24,index=0;
  for(let i=1;i<stops.length;i++){
    const s=stops[i];
    if(s.pin.hidden)continue;
    const d=Math.hypot(x-s.x,y-s.y);
    if(d<gap){index=i;gap=d}
  }
  if(!index)index=tourStamps.hit(x,y);
  if(index)visit(index);
}
function renderMap(dt){
  const {camera,city}=world;
  table.pose(camera,city.bounds,table.focus,innerWidth,innerHeight,lens.sample(dt),dt,table.panel,mapHover(dt));
  for(let i=1;i<stops.length;i++){
    const site=stops[i],pin=site.pin;
    const point=tmp.copy(site.focus).project(camera);
    // The close subject is already centred and named in the dock. Show
    // the pin again when zoomed out, on the overview and in AR.
    const hidden=(mapStop!==0&&mapStop!==i)||(!!table.site&&table.zoom>.48)||Math.abs(point.z)>1;
    if(pin.hidden!==hidden)pin.hidden=hidden;
    if(hidden)continue;
    site.x=(1+point.x)*innerWidth*.5;
    site.y=(1-point.y)*innerHeight*.5;
    const transform='translate('+site.x.toFixed(1)+'px,'+site.y.toFixed(1)+'px)';
    if(site.transform!==transform)pin.style.transform=site.transform=transform;
  }
  tourStamps.project(table.panel);
}
function openMap(){
  game=null;
  sfx.hum(0);
  drone.mesh.visible=false;
  hud.hidden=false;
  byId('hangar').hidden=true;
  hud.classList.add('exploring');
  hud.classList.add('touring');
  switchMode.hidden=false;
  switchMode.setAttribute('aria-label','Change game mode, Map tour');
  byId('face').removeAttribute('aria-describedby');
  put('objective','');
  put('action','');
  put('mode','Map tour');
  put('round','');
  byId('toast').hidden=byId('skip').hidden=true;
  byId('mapCamera').hidden=byId('mapDock').hidden=byId('mapPins').hidden=false;
  showTable(true);
  base(true,night);
  table.onTap=selectPin;
  table.onManipulate=()=>{takeMapControl();dismissMapHint()};
  byId('mapDock').classList.add('teaching');
  visit(0);
}
function closeMap(){
  mapStop=null;
  table.onTap=table.onManipulate=null;
  table.cancelDrag();
  hud.classList.remove('touring');
  hud.classList.remove('exploring');
  byId('mapCamera').hidden=byId('mapDock').hidden=byId('mapPins').hidden=true;
  base(false,night);
  drone.mesh.visible=true;
}
if(standalone){
  byId('mapCamera').onclick=()=>byId('cameraToggle').click();
  byId('mapPrev').onclick=()=>visit(mapStop-1);
  byId('mapNext').onclick=()=>visit(mapStop+1);
  byId('mapHome').onclick=()=>visit(0);
  byId('mapLight').onclick=()=>byId('light').click();
  byId('mapFilm').onclick=()=>startTour(mapStop+1);
}
function mapKeys(e){
  if(e.code==='Escape')exit();
  else if(e.code==='KeyM')switchMode.click();
  else if(e.code==='KeyR')visit(0);
  else if(e.code==='ArrowLeft'||e.code==='ArrowRight')visit(mapStop+(e.code==='ArrowLeft'?-1:1));
  else return;
  e.preventDefault();
}

function setPreview(on){
  if(previewMap===on)return;
  previewMap=on;
  world.setTable(on);
  world.camera.userData.closeup=false;
  document.body.classList.toggle('mapPreview',on);
  base(on,night);
  grab=null;
  if(on)resetTurn();
  else{table.cancelDrag();showTurn(targetTurn);world.camera.clearViewOffset()}
}
function previewTour(dt){
  const {camera,city}=world;
  if(mapPanel&&!hover.manual)table.elevation=clamp(mapPanel.height/mapPanel.width*.79,.32,.716);
  table.pose(camera,city.bounds,table.focus,innerWidth,innerHeight,level,dt,mapPanel,mapHover(dt));
  drone.mesh.visible=false;
}
function hangar(t,dt) {
  droneView.scale=1;
  setPreview(standalone&&!tour&&selected==='tour');
  if(previewMap)return previewTour(dt);
  if(tour){
    if(!tour.paused&&!globalThis.deskPaused&&!document.hidden)tour.time=(tour.time+Math.max(0,Math.min(.4,dt)))%duration;
    const view=tourPose(world.camera,drone,innerWidth,innerHeight,tour.time,tour.paused?0:dt);
    tour.index=view.index;
    put('locationName',view.name);
    put('counter','Chapter '+(view.index+1)+' / '+chapters.length);
    byId('tourLine').style.transform='scaleX('+view.u+')';
  }else{
    turn+=reduceMotion?targetTurn-turn:(targetTurn-turn)*(1-Math.exp(-14*dt));
    lobbyPose(world.camera,drone,innerWidth,innerHeight,t,dt,{reduced:reduceMotion,yaw:turn,opening});
  }
}

function positionCamera(t,dt) {
  const {camera}=world;
  const {p,yaw,pitch}=game;
  if(table.active){
    drone.mesh.visible=true;
    const range=table.pose(camera,world.city.bounds,p,innerWidth,innerHeight,lens.sample(dt),reduceMotion?0:dt);
    droneView.scale=standalone?1:clamp(range/580,1,7);
    return;
  }
  camera.aspect=innerWidth/innerHeight;
  const orbit=view===2;
  const angle=orbit?yaw+(reduceMotion ? .72 : Math.sin(t*.3)*1.05):yaw;
  const portrait=innerWidth<innerHeight;
  // Fit all three starting lanes on a narrow phone. Keep the boom fixed
  // during overtakes so the rivals cannot yank the camera left and right.
  const racing=game.race&&!orbit;
  const arm=orbit?163:racing?clamp(38/camera.aspect,50,100):portrait?50:43;
  const rise=orbit?124:racing?arm*.58:portrait?33:26;
  const x=Math.sin(angle),z=Math.cos(angle);
  const fraction=rig.sample(game,dt,angle,arm,rise,reduceMotion);
  camera.fov=(orbit?48:innerWidth<innerHeight?78:63)+rig.fovKick;
  camera.updateProjectionMatrix();
  const cockpit=view===1||rig.obstructed;
  drone.mesh.visible=!cockpit;
  if(cockpit) {
    camera.position.copy(p);camera.position.y+=2;
    camera.rotation.set(-.085-(reduceMotion?0:pitch*.16),yaw,0,'YXZ');
  } else {
    camera.position.copy(p).add(offset.set(x*arm,rise,z*arm).multiplyScalar(fraction));
    const lead=orbit?0:fraction;
    const ahead=orbit?30:portrait?(innerHeight<620?30:39):17;
    camera.lookAt(p.x-x*ahead+rig.leadX*lead,p.y+(orbit?2:4)+rig.leadY*lead,p.z-z*ahead+rig.leadZ*lead);
  }
  camera.updateMatrixWorld();
}

let practiceRadius=0;
function updatePeers(t,dt) {
  practiceRadius=0;
  const active=new Set();
  const labels=[];
  const nearby=game.peers.slice();
  if(game.bot) nearby.push(game.bot);
  nearby.sort((a,b)=>distance(a,game.p)-distance(b,game.p));
  // The main target is always rendered even with a busy event room.
  const goal=game.goal;
  const index=goal?.id?nearby.findIndex(q=>q.id===goal.id):-1;
  if(index>0) nearby.unshift(...nearby.splice(index,1));
  for(const q of nearby.slice(0,12)) {
    active.add(q.id);
    if(!peers.has(q.id)) {
      const model=new Drone(world.scene,{color:peerColor,trail:true,high:!liveRace});
      model.lockHeading=true;model.quiet=true;model.pos.copy(q);model.heading=q.yaw;
      const badge=document.createElement('div');
      badge.className='peer';byId('peers').append(badge);
      peers.set(q.id,{model,badge});
    }
    const {model,badge}=peers.get(q.id);
    const local=standalone&&table.active&&q===game.bot;
    // The local practice aircraft already has a continuous simulation. Keep
    // its mesh, brackets and scoring point aligned even on a slow frame.
    const k=local?1:1-Math.exp(-14*dt);
    if(!local||dt>0)model.vel.copy(q).sub(model.pos).multiplyScalar(local?1/dt:8).clampLength(0,70);
    model.pos.lerp(q,k);
    model.heading+=wrap(q.yaw-model.heading)*k;
    const color=liveRace?Number.parseInt(raceColors[q.seat].slice(1),16):q.it?0xff8b46:peerColor;
    if(color!==model.color) model.setColor(color);
    model.orient(dt,t);
    if(liveRace&&table.active)plotPilotSize(model,true);
    if(local)practiceRadius=framePilot(world.camera,model.mesh,innerWidth,innerHeight,true);
    model.trail.push(model.pos,dt);
    const projected=tmp.copy(model.pos).project(world.camera);
    badge.hidden=active.size>6 || q.id===goal?.id || projected.z>1 || projected.z<0 || Math.abs(projected.x)>.9 || Math.abs(projected.y)>.8;
    if(!badge.hidden) {
      let x=(projected.x+1)*innerWidth*.5,y=(1-projected.y)*innerHeight*.5-23;
      if(liveRace){
        const half=Math.min(54,12+4.3*q.name.length);
        badge.style.setProperty('--pilot',raceColors[q.seat]);
        x=clamp(x,half+6,innerWidth-half-6);
        const overlaps=()=>labels.some(([a,b,r])=>Math.abs(a-x)<r+half&&Math.abs(y-b)<24);
        if(overlaps())y-=25;
        if(!q.online||overlaps()||underControls(x,y-10,half)||y<28){badge.hidden=true;continue}
        labels.push([x,y,half]);
      }
      badge.classList.toggle('it',!!q.it);
      const text=q.name+(q.it?' · IT':'');
      if(badge.textContent!==text)badge.textContent=text;
      badge.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)';
    }
  }
  for(const [id,{model,badge}] of peers) if(!active.has(id)) {
    model.dispose();badge.remove();peers.delete(id);
  }
}

function plotPilotSize(model,other=false){
  const {mesh}=model;
  const radius=framePilot(world.camera,mesh,innerWidth,innerHeight,other);
  if(!game.race)return radius;
  // Keep nearby airframes small and correctly placed on the tabletop.
  const cap=clamp(Math.min(innerWidth,innerHeight)*.027,8,16);
  if(radius>cap)mesh.userData.frame.scale.multiplyScalar(cap/radius);
  return Math.min(radius,cap);
}
function pilotMix(flight,stick){
  return {pitch:flight.pitch*1.8,roll:flight.roll*1.6,yaw:-flight.turn/flight.response.yaw,
    throttle:.53+.24*stick.lift+flight.speed*.003};
}

function drawRival(t,dt,entry,other){
  const {camera}=world,{pilot,model,badge,line}=entry;
  const {flight:rival,stick}=pilot;
  line.style.transform='scaleX('+pilot.progress+')';
  model.pos.copy(rival.p);model.vel.copy(rival.v);model.heading=rival.yaw;
  model.tilt.pitch=rival.pitch;model.tilt.roll=rival.roll;
  model.mix=pilotMix(rival,stick);
  model.orient(dt,t);
  model.trail.push(model.pos,dt);
  const depth=-tmp.copy(rival.p).applyMatrix4(camera.matrixWorldInverse).z;
  const radius=table.active?plotPilotSize(model,true):
    model.mesh.userData.frame.userData.radius*innerHeight*.5*camera.projectionMatrix.elements[5]/Math.max(1,depth);
  const point=tmp.copy(rival.p).project(camera);
  const x=(point.x+1)*innerWidth*.5;
  let y=(1-point.y)*innerHeight*.5-radius*.7-8;
  if(other&&!other.badge.hidden&&Math.abs(other.x-x)<64&&Math.abs(other.y-y)<28)y=other.y-29;
  entry.x=x;entry.y=y;
  badge.hidden=point.z>1||point.z< -1||x<34||x>innerWidth-34||y<32||underControls(x,y-10,33);
  if(!badge.hidden)badge.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)';
}

function guidance(t) {
  const {camera}=world;
  const {mode,title,hint,progress}=game.guidance();
  if(switchMode){
    const [name,stage]=mode.split(' · ');
    const label=game.sprint?'Sprint':name;
    if(byId('mode').textContent!==label)switchMode.setAttribute('aria-label','Change game mode, '+label);
    put('mode',label);
    put('modeStage',switchMode.hidden?mode:stage||'');
  } else put('mode',mode);
  const tabletopTag=standalone&&table.active&&game.bot&&game.goal===game.bot;
  const blocked=game.elapsed<game.blockedUntil||game.elapsed<game.verticalUntil;
  let objective=title;
  if(tabletopTag&&!game.cooldown&&game.separated){
    const {p,bot}=game;
    // Aircraft can appear to touch in plan view while far apart in height.
    if(!blocked&&Math.abs(bot.y-p.y)>45&&Math.hypot(bot.x-p.x,bot.z-p.z)<90)
      objective=bot.y>p.y?'Left stick up to climb':'Left stick down to descend';
    else if(compact)objective='Tag the blue drone within 45 m';
  }
  put('objective',objective);
  put('action',staging?(game.race?'Push the right stick up':'Push forward to start the race.'):hint);
  if(hudToggle){
    const approach=game.mission==='delivery'?2:1.55;
    const close=!game.timed && game.goal && game.range<(game.goal.radius??45)*approach;
    if(rewardNotice&&(blocked||game.dwell)){
      byId('toast').hidden=true;
      rewardNotice=false;
    }
    const approachHint=tabletopTag?!game.separated:close;
    hud.classList.toggle('important',!!(staging||blocked||game.cooldown||approachHint||
      game.timed&&(game.timed.missed||needsAlignment(game))));
  }
  const training=game.mission==='lesson';
  byId('left').classList.toggle('teaching',training && game.stage<2);
  byId('right').classList.toggle('teaching',training && game.stage===2);
  let detail='';
  if(game.race){
    const {rank,countdown,playerProgress,heat}=game.race;
    const position=liveRace?game.race.position||'Live':(rank===1?'1st':rank===2?'2nd':'3rd')+' / 3';
    put('round',staging?'3 pilots':countdown?'Start in '+Math.ceil(countdown):game.elapsed<.65?'GO':heat?raceTime(game.elapsed):position);
    if(!liveRace)byId('yourLine').style.transform='scaleX('+playerProgress+')';
  }else if(game.sprint){
    const race=game.sprint;
    const gap=race.delta;
    detail=gap==null?(race.best?'Best '+raceTime(race.best):'Gold in '+race.targets.Gold+' s')
      :Math.abs(gap).toFixed(2)+' s '+(gap<=0?'ahead of':'behind')+' best';
    // The full-screen countdown would cover the player on the tabletop.
    const starting=standalone&&table.active&&!staging&&!byId('countdown').hidden;
    put('round',starting?(race.countdown?'Start in '+Math.ceil(race.countdown):'GO'):raceTime(game.elapsed));
  } else if(game.mission==='tag') {
    detail=game.chasing?'CHASER':'RUNNER';
    if(game.cooldown) detail+=' · Grace '+game.cooldown+' s';
    else if(game.bot) detail+=' · '+Math.floor(game.practiceScore/100)+' practice tags';
    else detail+=' · '+Math.floor(game.points/100)+' live tags';
  } else if(game.mission==='delivery') {
    detail=game.cargo?'Parcel attached':'No parcel';
    if(game.ratings.length) detail+=' · Handling '+game.rating+'/100';
  }
  byId('detail').hidden=!detail;
  byId('detail').classList.toggle('chaser',game.chasing);
  put('detail',detail);
  byId('ack').hidden=!game.order||game.order.ack;
  if(!game.scanning)byId('progress').firstElementChild.style.transform='scaleX('+progress+')';
  put('speed',Math.round(game.speed*3.6));put('alt',Math.round(game.p.y));put('score',game.score);
  const degrees=(360-Math.round(game.yaw*180/Math.PI))%360;
  put('heading',['N','NE','E','SE','S','SW','W','NW'][Math.round(degrees/45)%8]+' '+String(degrees).padStart(3,'0')+'°');
  byId('compass').firstElementChild.style.backgroundPositionX=-degrees*2+'px';
  const goal=game.goal;
  if(table.active){
    const radius=standalone?plotPilotSize(drone):0;
    const visible=plotFlight(camera,game,innerWidth,innerHeight,byId('plotPilot'),byId('plotGoal'),
      byId('routeLine'),radius,byId('plotChase'),practiceRadius,standalone?underControls:null)||!!table.alignment;
    byId('centerTable').classList.toggle('attention',!visible);
    if(findDrone&&findDrone.hidden!==visible)findDrone.hidden=visible;
  }
  buoy.visible=training && !!goal && distance(game.p,goal)>13;
  if(buoy.visible) {
    buoy.position.copy(goal);
    if(!reduceMotion) buoy.position.y+=Math.sin(t*2)*.7;
  }
  ring.visible=!!goal;
  const pin=byId('scanPin');
  if(pin)pin.hidden=!game.scanning || table.active || game.range<=goal.radius;
  byId('guide').hidden=!goal||game.scanning;
  byId('face').disabled=!goal;
  if(game.timed){
    course??=new RaceCourse(world.scene,reduceMotion);
    course.update(game,t);
  }
  if(!goal) return;
  const d=game.range, dy=Math.round(goal.y-game.p.y);
  target.copy(goal);
  ring.position.copy(target);
  const scan=game.scanning;
  const scale=(goal.radius||45)*(game.timed||scan?1:.58);
  ring.scale.setScalar(scale);
  const strength=ring.children[0].material.uniforms.power;
  if(scan){
    // This level circle is the actual scan footprint. A camera-facing hoop
    // looked like a race gate and grew across the screen on final approach.
    ring.rotation.set(-Math.PI/2,0,0);
    strength.value=.3+.7*THREE.MathUtils.smoothstep(d,scale*.78,scale*1.55);
  }else{
    ring.quaternion.copy(camera.quaternion);
    ring.rotateZ(reduceMotion?0:t*.26);
    strength.value=1;
  }
  ring.visible=!game.timed&&(scan||d>scale*.9)&&!(standalone&&table.active&&game.bot);
  const guide=byId('guide');
  const turn=wrap(game.yaw-game.bearing(goal));
  if(standalone){
    // The range arrow and the right stick share the same reference frame.
    const lift=scan?game.scanLift:Math.abs(dy)>10?dy:0;
    const inside=scan && d<=goal.radius && !lift;
    // Only cue height once the pilot is over a stop. The altitude readout
    // stays numeric, and the full instruction is available on Line up.
    if(scan){
      const alt=byId('alt');
      const cue=d<=goal.radius&&lift?(lift>0?'↑':'↓'):'';
      if(alt.dataset.lift!==cue)alt.dataset.lift=cue;
    }
    if(pin&&!pin.hidden){
      const p=tmp.copy(target).project(camera);
      const x=(1+p.x)*innerWidth*.5,y=(1-p.y)*innerHeight*.5;
      pin.hidden=p.z< -1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;
      if(!pin.hidden){
        pin.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)';
        pin.style.opacity=THREE.MathUtils.smoothstep(d,goal.radius,goal.radius*1.5);
      }
    }
    const direction=table.active?tableBearing(camera,game.p,goal):turn;
    const bearing='rotate('+((inside?0:direction*180/Math.PI)-45)+'deg)';
    if(scan||game.timed)byId('face').querySelector('svg').style.transform=bearing;
    if(!scan)guide.querySelector('svg').style.transform=bearing;
    if(game.timed){
      byId('face').classList.toggle('turnNow',Math.abs(direction)>Math.PI/9&&!game.timed.countdown&&!game.align);
    }
    put('range',(inside?'In range':Math.ceil(d)+' m')+(lift?' · '+(lift>0?'↑':'↓')+Math.ceil(Math.abs(lift))+' m':''));
    return;
  }
  const pos=tmp.copy(target).project(camera);
  const behind=pos.z>1||pos.z<0;
  const w=innerWidth,h=innerHeight;
  const dx=pos.x*(behind?-1:1),dy2=pos.y*(behind?-1:1);
  let x=(1+dx)*w*.5, y=(1-dy2)*h*.5;
  const radiusPx=scale*h*.5*camera.projectionMatrix.elements[5]/Math.max(1,camera.position.distanceTo(target));
  y-=table.active?38:Math.min(radiusPx+26,h*.21);
  const off=behind||x<78||x>w-78||y<80||y>h-130;
  if(off) {
    if(behind || x<78 || x>w-78) { x=turn>0?w-84:84; y=h*.49; }
    else y=dy>0?h*.32:h*.62;
    if(x<335 && y<220) { x=w*.5;y=Math.max(h*.51,Math.min(h-100,224)); }
  }
  const rot=off?Math.atan2(dx,dy2)*180/Math.PI-45:(table.active?135:-45);
  guide.style.transform='translate('+clamp(x,70,w-70)+'px,'+clamp(y,70,h-85)+'px) translate(-50%,-50%)';
  guide.querySelector('svg').style.transform='rotate('+rot+'deg)';
  put('range',Math.round(d)+' m'+(Math.abs(dy)>10?' · '+(dy>0?'↑':'↓')+Math.abs(dy)+' m':''));
}

const travel={};
function flying(t,dt) {
  const before=game.score, wasDone=game.complete, stage=game.stage, practice=!!game.bot;
  const stick=input();
  if(standalone&&table.active&&game.mission!=='lesson'){
    stick.travel=tableTravel(world.camera,game.p,stick.strafe,stick.forward,travel);
  }
  if(automatic&&littleScreen.matches&&!requesting&&
     (Math.abs(stick.yaw)+Math.abs(stick.lift)+Math.abs(stick.strafe)+Math.abs(stick.forward)>.18)){
    automatic=false;
    flightDetails(true);
  }
  const count=game.timed?Math.ceil(game.timed.countdown):0;
  if(staging && stick.forward>.2 && !requesting)staging=false;
  if(liveRace){
    liveRace.drive(stick,dt);
    if(game.race.chime){sfx.gate(game.race.chime);sfx.haptic();game.race.chime=0}
  }else if(!staging && !(requesting && (standalone||count>0)))game.step(dt,stick);
  if(game.timed){
    const left=Math.ceil(game.timed.countdown);
    if(count!==left){if(left)sfx.tap();else sfx.whoosh()}
    byId('countdown').hidden=game.race&&staging||left===0&&game.elapsed>.65||!!liveRace&&!liveRace.active;
    byId('countdown').classList.toggle('ready',staging);
    put('countdown',staging?'Push forward to race':left||'GO');
    if(ghost){
      const sample=game.timed.ghost();
      ghost.mesh.visible=!!sample && !left && distance(sample,game.p)>12;
      if(sample){
        ghost.vel.copy(sample).sub(ghost.pos).multiplyScalar(1/Math.max(.001,dt)).clampLength(0,76);
        ghost.pos.copy(sample);ghost.heading=sample.yaw;
        ghost.orient(dt,t);ghost.trail.push(ghost.pos,dt);
      } else ghost.trail.clear();
      ghost.trail.mesh.visible=!!sample&&!left;
    }
  }
  if(game.mission==='lesson' && stage!==game.stage) {
    sfx.haptic();
    if(game.complete) {
      storage.save('lesson','complete');
      lessonLabel();sfx.ok();enter();
      flash('Lesson complete · mission started');
      return;
    }
    sfx.tap();
  }
  if(!wasDone && game.complete) finish();
  else if(game.score>before && (game.mission!=='tag'||(game.bot&&practice))) {
    if(game.timed)sfx.gate(game.stage);else sfx.ok();
    sfx.haptic();
    if(game.sprint){
      flash('Gate '+game.stage+' · '+raceTime(game.sprint.splits.at(-1)),1050);
    } else if(game.mission==='delivery') {
      flash((game.cargo?'Parcel collected':'Delivered')+' · Handling '+game.ratings.at(-1)+'/100',2200,true);
    } else if(game.bot && game.practiceScore%300===0) {
      flash('Three catches! Practice set '+game.practiceScore/300+' complete',3200);
    } else if(!game.race)flash('+'+(game.score-before)+' points',2200,true);
  }
  if(liveRace&&hud.classList.contains('inGrid'))sfx.hum(0);
  else if(!game.complete) sfx.hum(.52,game.speed/76);
  if(!table.active)droneView.scale=1;
  const color=liveRace&&game.race.color?Number.parseInt(game.race.color.slice(1),16):
    game.mission==='tag'?(game.chasing?0xff8b46:peerColor):liveColor;
  if(drone.color!==color) drone.setColor(color);
  drone.pos.copy(game.p);drone.vel.copy(game.v);drone.heading=game.yaw;
  drone.tilt.pitch=game.pitch;drone.tilt.roll=game.roll;
  drone.mix=standalone?pilotMix(game,stick):{pitch:stick.forward*.6,roll:stick.strafe*.6,yaw:stick.yaw,
    throttle:.53+.24*stick.lift+game.speed*.003};
  drone.orient(dt,t);
  updateParcel(dt);
  positionCamera(t,dt);
  if(rivalModels.length&&!game.race.heat){
    for(let i=0;i<rivalModels.length;i++)drawRival(t,dt,rivalModels[i],rivalModels[i-1]);
  }else updatePeers(t,dt);
  guidance(t);
}

async function start(){
  const loading=byId('loadCity');
  const onStage=(n,label)=>{if(loading)loading.textContent=n+' / 5 · '+label+'…'};
  if(loading){
    byId('missions').inert=false;
    onStage(1,'Loading Marina Bay');
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  }
  [world,routes]=await Promise.all([
    createWorld(byId('sky'),{mobile:touch,tabletop:true,night,prewarm:!!loading,onStage}),
    fetch('/data/missions.json').then(r=>r.json())
  ]);
  if(!globalThis.DeskPort)world.setQuality(qualityPicker.value);
  drone=new Drone(world.scene,{color:liveColor,trail:false});
  drone.lockHeading=drone.quiet=true;drone.tilt={pitch:0,roll:0};
  parcel=makeParcel(world.scene);resetParcel();
  buoy=makeBuoy(world.scene);
  ring=makeRing(world.scene);
  if(standalone)base=floatingBase(world);
  const effect=groundEffect(world.scene,world.city);
  let previous=performance.now();
  // Browsers sometimes evict a WebGL context on app switch. Three
  // rebuilds its GPU resources. Keep the same flight and animation loop.
  if(recovery){
    const reload=byId('restartScene');
    let timer;
    recovery.oncancel=e=>e.preventDefault();
    reload.onclick=()=>location.reload();
    byId('sky').addEventListener('webglcontextlost',e=>{
      e.preventDefault();
      world.invalidateSurface();
      liveRace?.standBy();
      release();
      sfx.hum(0);
      reload.hidden=true;
      put('restoreHelp','The game will resume automatically.');
      recovery.showModal();
      if(tour)syncMusic();
      timer=setTimeout(()=>{
        put('restoreHelp','Still waiting for graphics. You can reload to start a new flight.');
        reload.hidden=false;
      },8000);
    });
    byId('sky').addEventListener('webglcontextrestored',()=>{
      clearTimeout(timer);
      release();
      previous=performance.now();
      recovery.close();
      if(tour)syncMusic();
    });
  }
  const optionsPanel=byId('options');
  let idleSince=0;
  for(const type of ['resize','orientationchange','pointerdown','keydown','wheel'])
    addEventListener(type,()=>{redraw=true},{passive:true});
  function tick(now){
    if(recovery?.open){requestAnimationFrame(tick);return}
    // Room updates arrive independently. Spare the GPU behind the lobby
    // and result cards, but keep AR and the shared countdown at full speed.
    const menu=modePicker?.open||flightPanel?.open||leaveFlight?.open;
    const idle=!table.active&&(liveRace?hud.classList.contains('inGrid'):menu||optionsPanel?.open||game?.complete);
    // Water and rotors still animate at rest. Keep normal cadence for
    // gestures, inertial turns, camera tracking, the film and active flight.
    const browsing=standalone&&!game&&!tour&&!lens.active&&!requesting&&!grab&&!table.pointers.size&&
      !table.drag.active&&Math.abs(targetTurn-turn)<.001&&
      (hover.manual||Math.abs(hover.x-hover.yaw)+Math.abs(hover.y-hover.pitch)<.001);
    const interval=idle?80:browsing?1000/30:0;
    if(interval&&!redraw&&idleSince&&now-idleSince<interval-.5){
      if(menu)previous=now;
      requestAnimationFrame(tick);
      return;
    }
    idleSince=interval?now:0;
    redraw=false;
    const dt=Math.max(.001,Math.min((now-previous)*.001,.1)),t=now*.001;
    previous=now;
    if(mapStop!==null&&!tour)renderMap(dt);
    else if(!game)hangar(t,dt);
    else if(!menu&&!document.hidden&&(!game.complete||liveRace))flying(t,dt);
    const map=previewMap||table.active;
    effect.update(game,map,reduceMotion,standalone&&map?drone.mesh.userData.frame.scale.x:0);
    world.render(tour?tour.time+11:t,idle||browsing);
    requestAnimationFrame(tick);
  }
  if(loading){
    onStage(5,'Lighting the bay');
    if(!query.has('tour'))hangar(0,0);
    await world.prepareView();
    previous=performance.now();
    rotating.inert=false;
    document.body.classList.remove('loading');
  }
  // Share links should paint the requested shot on the first frame.
  if(query.has('tour'))startTour(tourStart(query.get('tour')));
  tick(previous);
  byId('watch').disabled=byId('hangarTime').disabled=false;
  byId('launch').disabled=byId('lesson').disabled=false;
  const ar=byId('launchAR');
  if(ar){
    byId('learn').disabled=false;
    document.dispatchEvent(new Event('skyport-ready'));
    ar.disabled=false;
    ar.querySelector('span').textContent='Start AR';
  } else byId('launch').querySelector('span').textContent='Launch flight';
}
start().catch(error=>{
  if(byId('baylight')?.dataset?.leaving)return;
  document.body.classList.remove('loading');
  console.error(error);
  byId('fault').hidden=false;
  put('fault','Can’t load the city. Check your connection and WebGL support, then refresh.');
  if(byId('launchAR'))byId('launchAR').hidden=true;
  byId('launch').querySelector('span').textContent='City unavailable';
});
