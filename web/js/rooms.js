import {Session,validCode,newCode,stored,boardURL,inviteURL,copy,shareInvite,clock,place} from './session.js';
import {raceColors,raceGates,raceProtocol} from '../skyport/race.js';
import {inviteQR} from '../skyport/invite.js';

const $=id=>document.getElementById(id);
const text=(id,value)=>{const el=$(id);if(el.textContent!==value)el.textContent=value};
const code=new URLSearchParams(location.search).get('room')?.toUpperCase();
const form=$('roomForm'),setup=$('roomSetup'),nameField=$('racerName'),codeField=$('racerRoom');
// Only the nickname follows an invite into a new tab. Seat tokens stay per-tab.
let name=stored.get('name');
try{name||=localStorage.getItem('bay-race.name')||''}catch{}
let room=validCode(code)&&stored.get('pilot.'+code)?{code,create:false}:null;
let pending=code!=null&&!room;
let leaving=null;

// Reclaim an existing seat while the city loads on a slow reload. A new
// invitation never opens a socket here. No controls or ready check are
// sent until the pilot launches. Stop holding the socket in the hangar.
let returning,returnTimer;
function releaseReturn(){
  clearTimeout(returnTimer);
  returning?.stop(false);
  returning=null;
}
const params=new URLSearchParams(location.search);
if(room&&(params.get('mission')||'race')==='race'&&!params.has('tour')&&
   window.performance?.getEntriesByType?.('navigation')[0]?.type==='reload'){
  returning=new Session({code,role:'pilot',v:raceProtocol,name,onState(){},onError:releaseReturn});
  returnTimer=setTimeout(releaseReturn,35000);
  window.addEventListener('pagehide',releaseReturn,{once:true});
}

function select(id){
  if(id!=='race')releaseReturn();
  $('raceWith').hidden=id!=='race';
  $('missionHint').hidden=id==='race';
  text('partyName',room?'Room '+room.code:'2 AI rivals · '+raceGates.length+' gates');
  text('friends',room?'Edit pilot':'Race friends');
  $('friends').setAttribute('aria-label',room?'Edit pilot '+name+' or play solo':'Race friends in a room for up to five pilots');
  if(id==='race'&&pending){
    pending=false;
    openSetup(code);
  }
}
function remember(value){
  if(value?.code!==returning?.code||value?.create)releaseReturn();
  room=value;
  const url=new URL(location.href);
  url.searchParams.set('mission','race');
  url.searchParams.delete('view');
  if(room)url.searchParams.set('room',room.code);else url.searchParams.delete('room');
  history.replaceState(null,'',url);
  select('race');
  setup.close();
  $('launch').focus();
}
function fieldError(field,message=''){
  text(field.id+'Error',message);
  if(message)field.setAttribute('aria-invalid','true');
  else field.removeAttribute('aria-invalid');
}
function openSetup(invite){
  const invited=invite!=null;
  text('roomTitle',invited?'Join a race':'Race friends');
  nameField.value=name||(invited?'':'Pilot '+(100+Math.floor(Math.random()*900)));
  codeField.value=invited?(validCode(invite)?invite:''):room?.code||'';
  fieldError(nameField);
  fieldError(codeField,invited&&!validCode(invite)?'This invite needs a 6-character room code.':'');
  $('roomCancel').onclick=()=>invited?remember(null):setup.close();
  setup.showModal();
  const field=codeField.value?nameField:codeField;
  field.focus();field.select();
}
$('friends').onclick=()=>openSetup();
setup.oncancel=e=>{e.preventDefault();$('roomCancel').click()};
$('soloRace').onclick=()=>remember(null);
nameField.oninput=()=>fieldError(nameField);
codeField.oninput=()=>{
  codeField.value=codeField.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
  fieldError(codeField);
};
function choose(create){
  const pilot=nameField.value.normalize('NFKC').trim().replace(/\s+/g,' ');
  const next=create?newCode():codeField.value.toUpperCase();
  const nameError=!pilot?'Enter a pilot name.':!/[\p{L}\p{N}]/u.test(pilot)?'Use at least one letter or number.':
    !/^[\p{L}\p{M}\p{N} ._-]+$/u.test(pilot)?'Use letters, numbers, spaces, dots, dashes or underscores.':
    [...pilot].length>16?'Use up to 16 characters.':'';
  const codeError=!next?'Enter a room code or choose Create room.':!validCode(next)?'Use 6 letters or numbers.':'';
  fieldError(nameField,nameError);fieldError(codeField,codeError);
  if(nameError||codeError){
    (nameError?nameField:codeField).focus();
    return;
  }
  name=pilot;stored.set('name',name);
  try{localStorage.setItem('bay-race.name',name)}catch{}
  remember({code:next,create:create||!!(room?.create&&room.code===next)});
}
form.onsubmit=e=>{e.preventDefault();choose(false)};
$('newRoom').onclick=()=>choose(true);
$('leaveRace').onclick=()=>leaving?.();

function roomInvites(code){
  const url=inviteURL(code),panel=$('gridInvites'),qr=$('raceQR'),link=$('raceInviteURL'),image=$('raceQRImage');
  let timer,request=0;
  link.value=url;
  link.onclick=()=>link.select();
  // Keep Escape and typing shortcuts inside the dialog, away from flight controls.
  qr.onkeydown=e=>e.stopPropagation();
  $('closeRaceQR').onclick=()=>qr.close();
  function showQR(manual=false){
    if(panel.hidden)return;
    if(!image.firstChild){
      try{
        const canvas=inviteQR(url);
        canvas.setAttribute('role','img');
        canvas.setAttribute('aria-label','QR code to join race '+code);
        image.append(canvas);
      }catch{} // Long hostnames may exceed the local QR encoder's capacity.
    }
    text('raceQRTitle',image.firstChild?'Scan to join':'Join by link');
    text('raceQRNote',manual?'Select and copy the link, or share room code '+code+'.':
      image.firstChild?'Room '+code:'QR unavailable. Share the link or room code '+code+'.');
    qr.showModal();
    if(manual){link.focus();link.select()}
  }
  async function sendInvite(copyOnly){
    const id=++request;
    clearTimeout(timer);text('raceInviteStatus','');
    const result=copyOnly?(await copy(url)?'copied':'failed'):await shareInvite(url,'Join my Skyport race · '+code);
    // A share sheet or clipboard permission can outlive this lobby.
    if(id!==request||panel.hidden)return;
    if(result==='failed'){showQR(true);return}
    if(result==='cancelled')return;
    text('raceInviteStatus',result==='shared'?'Invite shared':'Link copied');
    timer=setTimeout(()=>text('raceInviteStatus',''),2400);
  }
  $('shareRace').onclick=()=>sendInvite(false);
  $('copyRace').onclick=()=>sendInvite(true);
  $('showRaceQR').onclick=()=>showQR();
  return visible=>{
    if(!visible){
      request++;clearTimeout(timer);text('raceInviteStatus','');
      if(qr.open)qr.close();
      image.replaceChildren();
    }
    panel.hidden=!visible;
  };
}

// The server already sends the field in rank order. Keep one row per
// position and update its contents in place as the pilots trade places.
function raceStandings(){
  const list=document.createElement('ol'),rows=[];
  list.className='liveStandings';
  $('raceTrack').append(list);
  function makeRow(){
    const row=document.createElement('li'),rank=document.createElement('span'),label=document.createElement('bdi');
    const track=document.createElement('span'),line=document.createElement('i'),gates=document.createElement('span');
    track.className='liveTrack';
    track.setAttribute('role','progressbar');
    track.append(line);row.append(rank,label,track,gates);list.append(row);
    return {row,rank,label,track,line,gates};
  }
  function update(players,id){
    while(rows.length>players.length)rows.pop().row.remove();
    players.forEach((p,i)=>{
      const r=rows[i]??=makeRow();
      if(r.pilot!==p.id){
        r.pilot=p.id;
        r.row.style.setProperty('--pilot',raceColors[p.seat]);
        r.label.textContent=(p.id===id?'You · ':'')+p.name;
        r.track.setAttribute('aria-label',r.label.textContent);
      }
      const rank=String(p.rank||'–');
      const gates=p.dnf?'DNF':p.finish!=null?'Done':!p.online?'Offline':p.gate+'/'+raceGates.length;
      if(r.rank.textContent!==rank)r.rank.textContent=rank;
      if(r.gates.textContent!==gates)r.gates.textContent=gates;
      if(r.progress!==p.progress){
        r.progress=p.progress;
        r.line.style.transform='scaleX('+p.progress+')';
        r.track.setAttribute('aria-valuenow',String(Math.round(p.progress*100)));
      }
    });
  }
  return {update,remove:()=>list.remove()};
}

const clamp=n=>Math.max(-1,Math.min(1,n));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function begin(flight,gentle,leave,flash){
  const hud=$('hud'),grid=$('gridRoom'),action=$('gridAction');
  const roomCode=room.code,invites=roomInvites(roomCode),standings=raceStandings();
  let status='connecting',me,state,session,lastInput=-Infinity,seq=0,align=false,stamp=0;
  let fresh=true,lastCard='',lastGate=0,heat=0;
  leaving=leave;
  hud.classList.add('online');
  text('modeNote','Switching games leaves this race.');
  text('gridTitle',roomCode);
  $('watchRace').href=boardURL(roomCode);
  function show(on){
    grid.hidden=!on;
    hud.classList.toggle('inGrid',on);
    if(on){$('networkNote').hidden=true;$('sticks').inert=true}
    else $('sticks').inert=false;
  }
  function paint(){
    if(!me||!state)return;
    const end=state.phase==='results',done=me.finish!=null||me.dnf;
    const waiting=state.phase==='lobby',leader=state.captain===me.id;
    const card=[state.heat,state.phase,state.revision,me.id,me.finish,me.dnf,status,
      done&&!end?state.players.map(p=>p.id).join('-'):''].join('.');
    if(lastCard===card)return;
    lastCard=card;
    invites(waiting&&status==='live');
    show(waiting||done||end);
    if(grid.hidden)return;
    const tied=me.finish!=null&&state.players.some(p=>p.id!==me.id&&p.finish===me.finish);
    const title=end?(me.dnf?'Heat over':tied?'Tied for '+place(me.rank):me.rank===1?'You won!':place(me.rank)+' place'):done?(me.dnf?'Retired':'Finished'):roomCode;
    text('gridTitle',title);
    text('gridLabel',waiting?'Race room · '+state.players.length+'/5':'Heat '+state.heat+' · '+roomCode);
    const rows=state.players.map(p=>{
      const li=document.createElement('li'),b=document.createElement('b'),info=document.createElement('span');
      li.style.setProperty('--pilot',raceColors[p.seat]);
      b.textContent=(waiting?'':(p.rank||'–')+'  ')+p.name+(p.id===me.id?' · You':'');
      info.textContent=p.dnf?'DNF':p.finish!=null?clock(p.finish):!p.online?'Offline':waiting?p.ready?'Ready':'Waiting':p.gate+'/'+raceGates.length;
      li.classList.toggle('ready',waiting?p.ready:p.finish!=null);
      li.append(b,info);return li;
    });
    $('gridPilots').replaceChildren(...rows);
    const start=waiting&&state.canStart&&leader;
    action.hidden=!waiting&&!(end&&leader);
    action.disabled=status!=='live';
    text('gridAction',end?'Rematch':start?'Start race':me.ready?'Not ready':'Ready');
    action.onclick=()=>{
      if(end)session.send({type:'rematch'});
      else if(start)session.send({type:'start'});
      else session.send({type:'ready',ready:!me.ready});
    };
    const lead=state.players.find(p=>p.id===state.captain)?.name;
    text('gridNote',status!=='live'?'Reconnecting to the race…':
      end?leader?'Open the next heat with these pilots.':'Waiting for the next heat.':
      done?'Other pilots are still racing.':
      state.players.length===1?'Share the code or invite link. You need at least two pilots.':
      state.canStart?leader?'All ready. Start when everyone is here.':'Waiting for '+lead+' or C3 to start.':
      me.ready?'Waiting for the other pilots.':'Tap Ready when you are lined up.');
  }
  function link(s){
    status=s;
    if(s!=='live'){
      if(!state){
        show(true);text('gridLabel','Race room');text('gridNote',s==='retry'?'Reconnecting…':'Connecting to the room…');
        action.hidden=true;invites(false);$('gridPilots').replaceChildren();
      }else if(grid.hidden){
        text('networkNote','Reconnecting · controls held');$('networkNote').hidden=false;
      }
    }else{
      fresh=true;$('networkNote').hidden=true;
      room.create=false;
    }
    paint();
  }
  function sync(snapshot,client){
    const pilot=snapshot.players.find(p=>p.id===client.id);
    if(!pilot){client.fail('Your seat expired. Rejoin the room.');return}
    if(heat!==snapshot.heat){fresh=true;lastGate=0;heat=snapshot.heat;align=false}
    state=snapshot;me=pilot;stamp=performance.now();
    flight.peers=snapshot.players.filter(p=>p.id!==me.id&&!p.dnf);
    flight.race.countdown=state.phase==='countdown'?Math.max(0,(state.startAt-client.now())/1000):0;
    flight.race.playerProgress=me.progress;
    flight.race.missed=me.missed;
    flight.race.position=place(me.rank)+' / '+state.players.length;
    flight.race.color=raceColors[me.seat];
    if(state.phase==='countdown'||state.phase==='racing')standings.update(state.players,me.id);
    flight.stage=me.gate;flight.checkpoint=flight.route[me.gate];flight.points=me.gate*100;
    if(me.gate>lastGate&&!fresh)flight.race.chime=me.gate;
    lastGate=me.gate;
    paint();
  }
  function error(message,fatal){
    if(!fatal){if(grid.hidden)flash(message,3000);else text('gridNote',message);return}
    status='closed';show(true);
    text('gridLabel','Unable to join');text('gridTitle',roomCode);text('gridNote',message);
    action.hidden=false;action.disabled=false;invites(false);
    text('gridAction','Edit room');action.onclick=()=>{leave();$('friends').click()};
  }
  const handlers={onState:sync,onLink:link,onError:error};
  if(returning){
    clearTimeout(returnTimer);
    session=returning;
    returning=null;
    Object.assign(session,handlers);
    link(session.status);
    if(session.connected&&session.state)sync(session.state,session);
  }else{
    session=new Session({code:roomCode,role:'pilot',v:raceProtocol,create:room.create,name,gentle,...handlers});
  }
  function send(stick){
    const {forward,strafe,yaw,lift,travel}=stick;
    const sent=session.send({type:'input',heat,seq:++seq,forward:clamp(forward),strafe:clamp(strafe),
      yaw:clamp(yaw),lift:clamp(lift),align,travel:travel?{x:clamp(travel.x),z:clamp(travel.z)}:undefined});
    if(sent)align=false;
  }
  function standBy(){
    if(!session.connected)return;
    align=false;
    if(state?.phase==='lobby'||state?.phase==='countdown')session.send({type:'ready',ready:false});
    else if(state?.phase==='racing')send({forward:0,strafe:0,yaw:0,lift:0});
  }
  function background(){if(document.hidden)standBy()}
  document.addEventListener('visibilitychange',background);
  return {
    get active(){
      return status!=='closed'&&(state?.phase==='countdown'||state?.phase==='racing')&&me.finish==null&&!me.dnf;
    },
    standBy,
    align(){align=true},
    leave(){
      document.removeEventListener('visibilitychange',background);
      status='closed';session.stop();invites(false);standings.remove();
      show(false);hud.classList.remove('online');leaving=null;$('networkNote').hidden=true;
      text('modeNote','Switching games starts a new round.');
    },
    drive(stick,dt){
      if(!me||status!=='live')return;
      const now=performance.now(),running=state.phase==='racing'&&me.finish==null&&!me.dnf;
      const active=(running||state.phase==='countdown')&&now-stamp<1200;
      if(active&&(now-lastInput>=70||align)){
        send(stick);lastInput=now;
      }
      if(state.phase==='countdown')flight.race.countdown=Math.max(.01,(state.startAt-session.now())/1000);
      const age=Math.max(0,Math.min(.18,(now-stamp+(session.rtt||0)/2)/1000));
      flight.elapsed=running?Math.max(0,(session.now()-state.startAt)/1000):(me.finish??0)/1000;
      if(me.blocked)flight.blockedUntil=flight.elapsed+.12;
      // Predict only the local display, never points or gates. Smooth small
      // network corrections and snap after a reconnect or a new heat.
      if(running&&active&&!fresh){
        const n=Math.max(1,Math.ceil(dt*90));
        for(let j=0;j<n;j++)flight.integrate(dt/n,stick);
      }
      const snap=fresh||!running||Math.hypot(flight.p.x-me.x,flight.p.y-me.y,flight.p.z-me.z)>32;
      const k=snap?1:1-Math.exp(-dt*10);
      for(const axis of ['x','y','z']){
        const v=me['v'+axis];
        flight.p[axis]+=(me[axis]+(active?v*age:0)-flight.p[axis])*k;
        flight.v[axis]+=(v-flight.v[axis])*k;
      }
      flight.yaw+=wrap(me.yaw+me.turn*age-flight.yaw)*k;
      flight.turn+=(me.turn-flight.turn)*k;
      flight.pitch+=(me.pitch-flight.pitch)*k;
      flight.roll+=(me.roll-flight.roll)*k;
      if(snap)flight.align=me.align;
      fresh=false;
    }
  };
}
window.skyportRooms={select,begin,get enabled(){return !!room||pending}};
