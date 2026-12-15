import {Session,validCode,newCode,stored,boardURL,inviteURL,copy,clock,place} from './session.js';
import {raceColors,raceGates,raceProtocol} from '../skyport/race.js';

const $=id=>document.getElementById(id);
const text=(id,value)=>{const el=$(id);if(el.textContent!==value)el.textContent=value};
const code=new URLSearchParams(location.search).get('room')?.toUpperCase();
const form=$('roomForm'),setup=$('roomSetup'),nameField=$('racerName'),codeField=$('racerRoom');
let name=stored.get('name')||'Pilot '+(100+Math.floor(Math.random()*900));
let room=validCode(code)?{code,create:false}:null;
let leaving=null;

function select(id){
  $('raceWith').hidden=id!=='race';
  $('missionHint').hidden=id==='race';
  text('partyName',room?'Room '+room.code:'2 AI rivals · '+raceGates.length+' gates');
  text('friends',room?'Edit pilot':'Race friends');
  $('friends').setAttribute('aria-label',room?'Edit pilot '+name+' or play solo':'Race friends in a room for up to five pilots');
}
function remember(value){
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
$('friends').onclick=()=>{
  nameField.value=name;
  codeField.value=room?.code||'';
  codeField.required=true;
  setup.showModal();
  (room?nameField:codeField).select();
};
$('roomCancel').onclick=()=>setup.close();
$('soloRace').onclick=()=>remember(null);
nameField.oninput=()=>nameField.setCustomValidity('');
codeField.oninput=()=>{codeField.value=codeField.value.toUpperCase().replace(/[^A-Z0-9]/g,'')};
function choose(create){
  if(!/[\p{L}\p{N}]/u.test(nameField.value)){
    nameField.setCustomValidity('Use at least one letter or number.');nameField.reportValidity();return;
  }
  name=nameField.value.trim();stored.set('name',name);
  const next=create?newCode():codeField.value.toUpperCase();
  remember({code:next,create:create||!!(room?.create&&room.code===next)});
}
form.onsubmit=e=>{e.preventDefault();choose(false)};
$('newRoom').onclick=()=>choose(true);
$('leaveRace').onclick=()=>leaving?.();

const clamp=n=>Math.max(-1,Math.min(1,n));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
function begin(flight,gentle,leave,flash){
  const hud=$('hud'),grid=$('gridRoom'),action=$('gridAction'),invite=$('shareRace');
  const roomCode=room.code;
  let status='connecting',me,state,session,lastInput=-Infinity,seq=0,align=false,stamp=0,inviteTimer;
  let fresh=true,lastCard='',lastGate=0,heat=0;
  leaving=leave;
  hud.classList.add('online');
  text('modeNote','Switching to Map tour leaves this race.');
  text('gridTitle',roomCode);
  $('watchRace').href=boardURL(roomCode);
  invite.onclick=async()=>{
    const ok=await copy(inviteURL(roomCode));
    text('shareRace',ok?'Copied':'Code '+roomCode);
    clearTimeout(inviteTimer);inviteTimer=setTimeout(()=>text('shareRace','Copy invite'),2000);
  };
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
        action.hidden=true;invite.hidden=true;$('gridPilots').replaceChildren();
      }else if(grid.hidden){
        text('networkNote','Reconnecting · controls held');$('networkNote').hidden=false;
      }
    }else{
      fresh=true;invite.hidden=false;$('networkNote').hidden=true;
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
    flight.race.rivalProgress=flight.peers[0]?.progress||0;
    if(fresh||flight.race.leader!==flight.peers[0]?.id){
      flight.race.color=raceColors[me.seat];
      flight.race.leader=flight.peers[0]?.id;
      $('yourLine').style.backgroundColor=flight.race.color;
      $('kiteLine').style.backgroundColor=raceColors[flight.peers[0]?.seat]||'';
    }
    flight.stage=me.gate;flight.checkpoint=flight.route[me.gate];flight.points=me.gate*100;
    if(me.gate>lastGate&&!fresh)flight.race.chime=me.gate;
    lastGate=me.gate;
    paint();
  }
  function error(message,fatal){
    if(!fatal){if(grid.hidden)flash(message,3000);else text('gridNote',message);return}
    status='closed';show(true);
    text('gridLabel','Unable to join');text('gridTitle',roomCode);text('gridNote',message);
    action.hidden=false;action.disabled=false;invite.hidden=true;
    text('gridAction','Edit room');action.onclick=()=>{leave();$('friends').click()};
  }
  session=new Session({code:roomCode,role:'pilot',v:raceProtocol,create:room.create,name,gentle,onState:sync,onLink:link,onError:error});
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
    standBy,
    align(){align=true},
    leave(){
      document.removeEventListener('visibilitychange',background);
      session.stop();clearTimeout(inviteTimer);text('shareRace','Copy invite');
      $('yourLine').style.backgroundColor=$('kiteLine').style.backgroundColor='';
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
window.skyportRooms={select,begin,get enabled(){return !!room}};
