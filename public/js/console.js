import {Rehearsal} from './rehearsal.js';
import {chart,tint} from './chart.js';
import {sites,Round} from '../shared/round.js';
import {inviteQR,nativeInvite} from './invite.js';
import {Replay} from './replay.js';
const replay=new Replay();

const $=id=>document.getElementById(id);
const glyph={
 broadcast:'M3 4h18v13H3zM8 21h8m-4 0v-4M10 8l5 2.5-5 2.5z',
 qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v4h-3v2m-4 0h-1v-8h8',
 launch:'M4 11 21 3l-7 18-3-8zM11 13 21 3',
 pilots:'M4 20v-1a6 6 0 0 1 12 0v1M10 10a3.7 3.7 0 1 1 0-7.4 3.7 3.7 0 0 1 0 7.4M16.6 3.5a3.5 3.5 0 0 1 0 6.6m1 3.8q3.4 1.3 3.4 5.6',
 route:'M6 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6M18 21a3 3 0 1 0 0-6 3 3 0 1 0 0 6M9 6h8a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h8',
 log:'M2 12h5l3-8 4 16 3-8h5',
 cup:'M6 3h12v5a6 6 0 0 1-12 0zM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 3v6m-4 1h8',
 screen:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6',
 help:'M12 22a10 10 0 1 0 0-20 10 10 0 1 0 0 20m-3-13a3 3 0 1 1 5 2l-2 2v1m0 3v.1',
 hide:'m6 9 6 6 6-6',focus:'M9 3H5L3 5v4m12-6h4l2 2v4M3 15v4l2 2h4m12-6v4l-2 2h-4M12 16a4 4 0 1 0 0-8 4 4 0 1 0 0 8',
 layers:'m12 3 10 5-10 5L2 8zm10 10-10 5-10-5m20 4-10 5-10-5',
 sun:'M12 17a5 5 0 1 0 0-10 5 5 0 1 0 0 10M12 2v1m0 18v1M2 12h1m18 0h1M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
 moon:'M20.8 14.2A9 9 0 0 1 9.8 3.1 9 9 0 1 0 20.8 14.2Z',
 previous:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',
 marker:'M12 22S4 15 4 10a8 8 0 0 1 16 0c0 5-8 12-8 12ZM12 13a3 3 0 1 1 0-6 3 3 0 0 1 0 6',
 tag:'M3 3h9l10 10-9 9L3 12zM8 9a1 1 0 1 0 0-2 1 1 0 1 0 0 2',
 plus:'M12 4v16M4 12h16',minus:'M4 12h16',close:'M5 5l14 14M5 19 19 5',play:'m6 4 14 8-14 8z'
};
const icon=n=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+glyph[n]+'"/></svg>';
for(const b of document.querySelectorAll('[data-icon]'))b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon));
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const qs=new URLSearchParams(location.search),demo=qs.has('demo');
const desk=!!globalThis.DeskPort;
const narrow=matchMedia('(max-width: 960px)');
document.body.classList.toggle('desk',desk);
const room=(qs.get('room')||'BAY27').replace(/[^A-Za-z0-9_-]/g,'').slice(0,12).toUpperCase()||'BAY27';
const link='/fly?room='+room;
$('roomBtn').lastChild.textContent=room;$('fly').href=link;
const modes={explore:'Explore',delivery:'Delivery',tag:'Air tag'};
const sim=new Round();
let sock,commander=demo,selected=null,pane='fleet',placing=false,night=true,world;
let state={players:[],events:[],...sim.snapshot()},retry=0;
let projecting=false,restorePanel=false;
function caption(shot){
  $('shotActivity').textContent=shot.subtitle;
  $('shotName').textContent=shot.title;
}
function projector(on){
  if(!world||projecting===on)return;
  if(on){
    aim(false);
    if(replay.active){replay.close();world.sync(state.players,state.orders)}
    selected=null;world.select(null);pane='fleet';restorePanel=false;
  }
  projecting=on;
  document.body.classList.toggle('projecting',on);
  $('broadcastBar').hidden=!on;
  world.project(on);
  if(!on)world.home();
  paint();
  (on?$('endBroadcast'):$('broadcast')).focus({preventScroll:true});
}
$('broadcast').onclick=()=>projector(true);
$('endBroadcast').onclick=()=>projector(false);
$('broadcast').disabled=true;
const player=()=>state.players.find(p=>p.id===selected);
let timer;
function flash(s){$('announce').textContent=s;$('announce').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('announce').hidden=true,3300)}
function connect(key=''){
   const prev=sock; sock=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live');prev?.close();
   const s=sock;
   s.onopen=()=>s.send(JSON.stringify({type:'join',room,role:'observer',key}));
   s.onmessage=e=>{
     if(s!==sock)return;const m=JSON.parse(e.data);
     if(m.type==='welcome'){
       retry=0;commander=m.commander;
       $('link').textContent='Live';$('link').className='link live';
       if(key&&!commander)flash('Key declined. You are viewing as an observer.');
       paint();
     }else if(m.type==='state')receive(m);
     else if(m.type==='error')flash(m.message);
   };
   s.onclose=()=>{
     if(s!==sock)return;
     commander=false;$('link').textContent='Offline';$('link').className='link';
     // A dropped observer link isn't a room reset. Clear live positions
     // and requests, but keep this round's local replay until the next state.
     replay.interrupt();
     receive({...state,players:[],orders:[],reports:[]},false);
     setTimeout(()=>{if(sock===s)connect(key)},Math.min(4000,500*2**retry++));
   };
}
function receive(m,record=true){
   const ended=state.round.phase!=='debrief'&&m.round.phase==='debrief';
   state=m;
   if(record)replay.record(m);
   if(ended){pane='round';$('panel').hidden=false;selected=null;restorePanel=false;aim(false);world?.select(null)}
   if(selected&&!player())select(null);
   if(!replay.active)world?.sync(m.players,m.orders);paint();
}
function command(op,args={}){
  if(!commander)return unlock();
  const m={type:'cmd',op,...args};
  if(demo){const error=sim.handle('desk',m,state.players);if(error)flash(error)}
  else if(sock?.readyState===1)sock.send(JSON.stringify(m));else flash('Reconnect to send an order.');
}
async function rehearse(){
  $('link').textContent='Demo data';
  try {
    const response=await fetch('/data/missions.json');
    const local=new Rehearsal(sim,await response.json());
    const step=()=>receive(local.step());
    step();
    setInterval(step,100);
  }catch(e){console.error(e);flash('Rehearsal could not load. Reopen the flight package.')}
}
function aim(active){
   placing=active;world?.aim(active);document.body.classList.toggle('placing',active);
   $('banner').hidden=!active;
   if(!active&&selected&&narrow.matches)$('panel').hidden=true;
}
$('choosePlace').onclick=()=>show('places');
$('cancelPlace').onclick=()=>{aim(false);paint()};
const estimate=(p,[x,y,z])=>{
  // Cruise estimate, capped below full speed to allow time for turns.
  const distance=Math.round(Math.hypot(x-p.x,y-p.y,z-p.z));
  return distance+' m · ~'+Math.max(1,Math.ceil(distance/43))+' s at cruise';
};
function assign(point,text){
  const p=player();if(!p)return;
  if(!commander)return unlock();
  aim(false);
  const pID=p.id;
  const html='<p>'+esc(p.name)+' → '+esc(text)+'</p><p>Altitude '+Math.round(point[1])+' m<br>'+estimate(p,point)+'</p>'+
    '<p>Fly within 45 m to complete the assignment.'+(state.orders.some(o=>o.unitId===pID)?' This replaces the pilot’s current order.':'')+'</p>'+
    '<button class="primary">Send assignment</button>';
  modal('Review route',html,()=>command('order',{unitId:pID,p:point,text}));
}
function place(i){
   if(placing)return assign(sites[i].slice(1),sites[i][0]);
   select(null);
   $('panel').hidden=true;
   world?.place(i);
   paint();
}
function select(id){
  if(replay.active&&id)return;
  if(id&&!selected)restorePanel=!$('panel').hidden;
  if(!id&&selected)$('panel').hidden=!restorePanel;
  selected=id;aim(false);world?.select(id);
  paint();
}
narrow.addEventListener('change',()=>{
  if(selected&&!placing)$('panel').hidden=narrow.matches||!restorePanel;
  paint();
});
function show(p){
  // Keep the target pilot when a touch user switches from the map to
  // the landmark list. Other panes should exit assignment mode.
  if(narrow.matches&&selected&&!(placing&&p==='places'))select(null);
  if(p!=='places'&&placing)aim(false);
  pane=p;$('panel').hidden=false;
  if(selected)restorePanel=true;
  paint();
}
function render(id,html){
  // Update a focused value without replacing the button under a finger.
  const parent=$(id);
  if(parent._html===html)return;
  const tpl=document.createElement('template');tpl.innerHTML=html;
  function patch(a,b){
    if(a.nodeType===3){if(a.data!==b.data)a.data=b.data;return}
    for(const attr of [...a.attributes])if(!b.hasAttribute(attr.name))a.removeAttribute(attr.name);
    for(const att of b.attributes)if(a.getAttribute(att.name)!==att.value)a.setAttribute(att.name,att.value);
    children(a,b);
  }
  function children(a,b){
    const parts=[...b.childNodes];
    while(a.childNodes.length>parts.length)a.lastChild.remove();
    parts.forEach((c,i)=>{
       const old=a.childNodes[i];
       if(!old)a.append(c);else if(old.nodeName!==c.nodeName)old.replaceWith(c);else patch(old,c);
    });
  }
  children(parent,tpl.content);parent._html=html;
}
const action=(id,txt,css='chip')=>'<button type="button" '+(id==='close'?'aria-label="Close" ':'')+'class="'+css+'" data-do="'+id+'">'+
  (id==='invite'?icon(desk?'launch':'qr'):id==='quick'&&css==='primary'?icon('route'):'')+txt+'</button>';
const head=(txt,right='')=>'<div class="head">'+txt+'<small>'+right+'</small></div>';
const duration=s=>String(Math.floor(s/60)).padStart(2,0)+':'+String(s%60).padStart(2,0);
function paint(){
 const {players,orders,reports,round:r}=state,n=players.length;
 if(projecting) {
   const label=demo?'Demo':sock?.readyState===1?'Live':'Offline';
   const summary=label+' · '+n+(n===1?' pilot':' pilots')+(r.phase==='lobby'?'':
      ' · '+(r.phase==='debrief'?'Final':r.phase==='paused'?'Paused':duration(r.remaining))+' · '+r.score+' pts');
   if($('broadcastScore').textContent!==summary)$('broadcastScore').textContent=summary;
   return;
 }
 if(pane==='round'&&r.phase==='debrief'&&!$('panel').hidden&&world){
   replay.mount($('replay'),(poses,jump)=>{if(jump)world.sync([],[]);world.sync(poses,[])},
     id=>world.follow(id),()=>{world.home();show('fleet')});
 }else if(!$('replay').hidden){
   replay.close();world?.sync(players,orders);
 }
 if(replay.active)$('link').textContent='Replay';
 else if($('link').textContent==='Replay')$('link').textContent=demo?'Demo data':sock?.readyState===1?'Live':'Offline';
 const who=player(), order=orders.find(o=>o.unitId===selected);
 const sorted=players.slice().sort((a,b)=>Number(reports.some(r=>r.unitId===b.id))-Number(reports.some(r=>r.unitId===a.id)));
 const role=commander?'Commander':'Observer';
 if($('role').textContent!==role)$('role').textContent=role;
 const quick=desk&&pane==='fleet'&&n<=1;
 $('panel').classList.toggle('quick',quick);
 $('panel').classList.toggle('waiting',quick&&!n);
 const session=(demo?'Rehearsal':'Room '+room);
 const phase=r.phase==='lobby'?'Free flight':r.phase==='debrief'?'Final':(r.phase==='paused'?'Paused · ':'')+duration(r.remaining);
 render('summary','<span>'+(quick?'':n+' pilot'+(n===1?'':'s')+' · ')+session+'</span><strong>'+phase+'</strong>');
 document.querySelectorAll('[data-pane]').forEach(e=>{
   const open=e.dataset.pane===pane&&!$('panel').hidden;
   e.classList.toggle('active',open);
   if(e.dataset.pane==='fleet')e.classList.toggle('occupied',n>0&&!who);
   if(e.getAttribute('aria-expanded')!==String(open))e.setAttribute('aria-expanded',String(open));
 });
 pressed('plan',!!world?.lookingDown);
 const site=world?.focusSite??-1;
 const inspect=site>=0&&!who&&!placing&&$('panel').hidden;
 if($('spotlight').hidden===inspect)$('spotlight').hidden=!inspect;
 if(inspect&&$('siteName').textContent!==sites[site][0]){
   $('siteName').textContent=sites[site][0];
   $('siteNumber').textContent=(site+1)+' / '+sites.length;
 }
 let html='',foot='';
 if(pane==='fleet'){
   html=head(quick&&!n?'Waiting for pilot':'Pilots',quick?'':orders.length+' assigned');
   if(!n)html+='<div class="sub">Join room '+room+' on the pilot app to see your flight here.</div>';
   for(const p of sorted){
     const label=reports.some(r=>r.unitId===p.id)?'Help requested':(p.it?'Chasing':modes[p.mission]);
     html+='<button class="row '+(p.id===selected?'active':'')+'" data-do="pilot:'+esc(p.id)+'"><span class="initial" style="color:'+tint(p)+'">'+esc(p.name.slice(0,2).toUpperCase())+'</span><span><strong>'+esc(p.name)+'</strong><small>'+label+' · '+p.score+' pts</small></span><span class="value">'+Math.round(p.y)+' m</span></button>';
   }
   foot=demo?action('live','Go to live room'):n?action('invite','Invite pilots'):action('demo',icon('play')+'Rehearse with four pilots');
 }else if(pane==='places'){
   html=head(placing?'Assign a landmark':'Landmarks',sites.length+' places')+sites.map(([name,x,y,z],i)=>'<button class="row" data-do="place:'+i+'"><span>'+icon('marker')+'</span><span>'+name+'</span><small>'+y+' m</small></button>').join('');
 }else if(pane==='events'){
   html=head('Activity');
   html+=state.log.concat(state.events).map(e=>'<div class="log">'+esc(e.text)+'</div>').join('')||'<div class="sub">Flight activity will appear here.</div>';
 }else{
   html=head('Team challenge',r.phase)+'<div class="sub"><div class="big">'+r.score+' / 600</div>'+(r.result||'Earn 25 points for each C3 arrival and 100 for each live tag in ten minutes. Personal medals count separately.')+'</div>';
   if(r.phase==='debrief')html+=r.table.map(p=>'<div class="log">'+esc(p.name)+' · '+p.points+' pts<br><small>'+p.orders+' arrivals · '+p.catches+' tags</small></div>').join('');
   foot=!commander?action('role','Unlock command'):r.phase==='lobby'?action('start','Start challenge','primary'):r.phase==='debrief'?action('reset','Reset round'):'<div class="line">'+(r.phase==='active'?action('pause','Pause score'):action('resume','Resume'))+action('end','End round')+'</div>';
 }
 render('rows',html);render('foot',foot);
 $('details').hidden=!who;
 if(who){
   let info='<div class="line"><h2>'+esc(who.name)+'</h2>'+action('close',icon('close'),'close')+'</div><div class="meta">'+modes[who.mission]+(who.it?' · Chaser':'')+'</div>';
   info+='<div class="strip"><div><small>Altitude</small><strong>'+Math.round(who.y)+' m</strong></div><div><small>Score</small><strong>'+who.score+'</strong></div><div><small>Heading</small><strong>'+((Math.round(-who.yaw*180/Math.PI)%360+360)%360)+'°</strong></div></div>';
   if(order)info+='<p>'+esc(order.text)+' · '+(order.ack?'Accepted':'Sent')+'<br><small>'+estimate(who,[order.x,order.y,order.z])+'</small></p>';
   if(who.mission==='tag'&&who.cooldown>0)info+='<div class="meta">Tag available in '+who.cooldown+' s</div>';
   const following=world?.following===selected;
   info+='<div class="buttons">'+action('follow',following?'Unfollow':'Follow',following?'chip active':'chip')+action('aim',icon('route')+'Assign route','primary')+action('return','Return to bay')+(order?action('clear','Clear order'):'')+'</div>';
   render('details',info);
 }
 render('alerts',reports.slice(0,2).map(r=>action('ack:'+esc(r.id),esc(r.text)+(commander?' · Resolve':''))).join(''));
}
function modal(title,html,onSubmit){
 if($('modal').open)$('modal').close();
 const form=$('form');form.innerHTML='<div class="line"><h2 id="dialogTitle">'+title+'</h2><button type="button" class="close" aria-label="Close">'+icon('close')+'</button></div>'+html;
 form.querySelector('.close').onclick=()=>$('modal').close();
 form.onsubmit=e=>{e.preventDefault();$('modal').close();onSubmit?.(new FormData(form))};
 $('modal').showModal();
}
function unlock(){
 if(demo){flash('You control this offline rehearsal.');return}
 if(commander){modal('Command unlocked','<p>Return to a view-only console on this screen?</p><button class="chip">Lock console</button>',()=>connect());return}
 modal('Unlock command','<p>Enter the key shown in the host terminal to send assignments and run team challenges.</p><label>Operator key<input name="key" type="password" required autocomplete="off" maxlength="96"></label><button class="primary">Unlock</button>',d=>connect(d.get('key')));
}
function invite(){
 if(demo)return modal('Rehearsal','<p>These pilots are simulated. Open the live room to invite students.</p><button class="primary">Open live room</button>',()=>location.assign('/?room='+room));
 const local=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
 const url=location.origin+link;
 modal('Join a flight','<label>Room code<input name="room" value="'+room+'" maxlength="12" pattern="[a-zA-Z0-9_\\-]{1,12}" required></label><p>'+(local?'For phones, open C3 using the LAN address printed by the host. Then share the room QR code.':'On the same network, open the pilot link or enter the host and room code in the iPhone app.')+'</p><div id="qr"></div><label>Browser pilot<input readonly value="'+esc(url)+'"></label><button class="primary">Open room</button>',d=>location.assign('/?room='+encodeURIComponent(d.get('room').toUpperCase())));
 const code=$('form').elements.namedItem('room');
 const address=$('form').querySelector('input[readonly]');
 const picker=document.createElement('select');
 const showNative=!!nativeInvite(location.origin,room);
 const label=address.parentElement;
 if(showNative) {
   const target=document.createElement('label');
   target.textContent='Scan to open';
   picker.add(new Option('Browser simulator','web'));
   picker.add(new Option('Installed iPhone app','native'));
   target.append(picker);
   $('qr').before(target);
   picker.onchange=refresh;
 }
 function refresh(){
   $('qr').replaceChildren();
   const native=showNative&&picker.value==='native';
   const next=code.value.toUpperCase();
   label.firstChild.textContent=native?'iPhone room link':'Browser pilot';
   address.value=code.checkValidity()?(native?nativeInvite(location.origin,next):location.origin+'/fly?room='+next):'';
   if(!local&&address.value){
     try{$('qr').append(inviteQR(address.value))}
     catch{$('qr').textContent='Address too long for a QR. Share the link below.'}
   }else if(native&&code.checkValidity()){
     $('qr').textContent='Use a shorter room code or enter the host in the app.';
   }
 }
 code.oninput=refresh;refresh();
}
const actions={
 pilot:select,place:i=>place(+i),invite,role:unlock,demo:()=>location.assign('/?demo&room='+room),live:()=>location.assign('/?room='+room),
 follow:()=>{world?.follow(world.following===selected?null:selected);paint()},close:()=>select(null),aim:()=>commander?aim(!placing):unlock(),
 return:()=>assign(sites.at(-1).slice(1),'Bay launch'),clear:()=>command('clearOrder',{unitId:selected}),
 ack:reportId=>command('ackReport',{reportId})
};
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-do]');if(!el)return;
 const [op,id]=el.dataset.do.split(':');
 if(op in actions)actions[op](id);else command(op);
});
function pressed(id,on){
 const b=$(id);
 if(b.getAttribute('aria-pressed')!==String(on))b.setAttribute('aria-pressed',String(on));
}
function hidePanel(){
 $('panel').hidden=true;restorePanel=false;paint();
}
for(const b of document.querySelectorAll('[data-pane]'))b.onclick=()=>b.classList.contains('active')?hidePanel():show(b.dataset.pane);
$('roomBtn').onclick=invite;$('role').onclick=unlock;
$('hidePanel').onclick=hidePanel;
$('home').onclick=()=>{world?.home();select(null)};
$('previousSite').onclick=()=>place((world.focusSite+sites.length-1)%sites.length);
$('nextSite').onclick=()=>place((world.focusSite+1)%sites.length);
$('exitSite').onclick=$('home').onclick;
$('plan').onclick=()=>{world?.plan();paint()};
$('light').onclick=()=>{
 night=!night;world?.setNight(night);pressed('light',!night);
 $('light').innerHTML=icon(night?'sun':'moon');
 $('light').title=night?'Switch to daylight':'Switch to night';
};
$('tags').onclick=()=>{
 if(!world)return;
 const hidden=!world.labels();
 pressed('tags',hidden);
 $('tags').title=hidden?'Show map labels':'Hide map labels';
};
$('zoomIn').onclick=()=>world?.zoom(.78);$('zoomOut').onclick=()=>world?.zoom(1.28);
$('screen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{flash('Fullscreen unavailable on this device.')}};
$('help').onclick=()=>modal('Flight control','<p>Drag to orbit. Scroll or pinch to zoom. Shift-drag to pan. Press H to return to the bay.</p><p>Choose a landmark from Places, then use the left and right arrows to tour the bay.</p><p>Select a pilot to follow their drone. Commanders can press G and choose a destination, or press R to return the pilot to the bay. Esc clears the selection.</p><p>Use the trophy to start a ten-minute challenge. Student scores are separate from team points.</p>'+action('role',commander?'Command access':'Unlock command'));
window.onkeydown=e=>{if($('modal').open)return;
 if(e.metaKey||e.ctrlKey||e.altKey)return;
 if(e.key.toLowerCase()==='p'&&!e.repeat){projector(!projecting);return}
 if(projecting){if(e.key==='Escape')projector(false);return}
 if(!$('spotlight').hidden){
   if(e.key==='ArrowLeft')return $('previousSite').click();
   if(e.key==='ArrowRight')return $('nextSite').click();
   if(e.key==='Escape')return $('exitSite').click();
 }
 switch(e.key.toLowerCase()){case 'h':$('home').click();break;case 'escape':if(placing)aim(false);else select(null);break;case 'g':if(selected)actions.aim();break;case 'r':if(selected)actions.return();break;case '?':$('help').click()}
};
function time(){$('time').textContent=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Singapore',hour12:false})}
time();setInterval(time,1000);
paint();if(demo)rehearse();else connect();
chart($('city'),$('pins'),{select,place,caption,point:p=>assign(p,'Rally point')}).then(w=>{
 world=w;world.sync(state.players,state.orders);world.select(selected);world.aim(placing);$('progress').hidden=true;
 if(!night)world.setNight(false);
 $('broadcast').disabled=false;
 if(qs.has('projector'))projector(true);
}).catch(e=>{console.error(e);$('progress').textContent='3D view unavailable. Try a WebGL 2 browser. Roster remains live.'});
