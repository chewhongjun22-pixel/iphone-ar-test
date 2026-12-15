import {linkGames,Session,newCode,validCode,boardURL,inviteURL,copy,clock} from '/ar/js/session.js';
import {raceGates,raceColors,raceProtocol} from '/ar/skyport/race.js';
import {inviteQR} from '/ar/skyport/invite.js';
import {initMap,display} from './map.js';

const $=id=>document.getElementById(id);
const icons={
  drone:'M6 6 18 18M6 18 18 6M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  room:'M5 4v16M5 5c6-5 8 5 15 0v10c-7 5-9-5-15 0',
  invite:'M13 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2m9-13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0m7 1v8m-4-4h8',
  home:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  layers:'m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',
  moon:'M20.5 13.7A9 9 0 1 1 10.3 3.5 7.6 7.6 0 0 0 20.5 13.7Z',
  plus:'M4 12h16M12 4v16',minus:'M4 12h16',
  expand:'M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6',
  flag:'M5 21V3m0 1c6-4 9 4 15 0v10c-6 4-9-4-15 0',
  follow:'M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  close:'M6 6l12 12M18 6 6 18',launch:'M10 5H4v15h15v-6M13 4h7v7M20 4 9 15',
  copy:'M8 8h12v13H8ZM4 16V3h12',play:'M6 4v16l13-8Z',pause:'M8 4v16m8-16v16'
};
function icon(button,key){
  const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
  node.setAttribute('viewBox','0 0 24 24');
  node.setAttribute('aria-hidden','true');
  const path=document.createElementNS(node.namespaceURI,'path');
  path.setAttribute('d',icons[key]);node.append(path);button.prepend(node);
}
for(const button of document.querySelectorAll('[data-icon]'))icon(button,button.dataset.icon);
function label(id,value,art){
  const el=$(id);
  if(el.textContent===value)return;
  el.textContent=value;
  if(art)icon(el,art);
}
const pressed=(id,on)=>$(id).setAttribute('aria-pressed',!!on);
let toast;
function notify(msg){
  label('notice',msg);$('notice').hidden=false;clearTimeout(toast);
  toast=setTimeout(()=>{$('notice').hidden=true},4500);
}
const requested=new URLSearchParams(location.search).get('room')?.toUpperCase();
const code=validCode(requested)?requested:newCode();
const link=inviteURL(code);
const modal=$('modal'),roomField=$('roomCode');
function showDialog(invite,title){
  label('title',title||(invite?'Invite pilots':'Change room'));
  $('invite').hidden=!invite;$('openRoom').hidden=invite;
  if(!modal.open)modal.showModal();
  if(!invite)roomField.select();
}
$('close').onclick=()=>modal.close();
$('watchRoom').onclick=$('room').onclick=()=>showDialog(false);
$('share').onclick=()=>showDialog(true);
$('openRoom').onsubmit=e=>{
  e.preventDefault();
  const room=roomField.value.toUpperCase().trim();
  if(!validCode(room))return;
  if(room===code&&client.connected)modal.close();
  else location.assign(boardURL(room));
};
$('create').onclick=()=>location.assign('/c3/');
roomField.oninput=()=>roomField.value=roomField.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
$('copy').onclick=async()=>{
  if(await copy(link)){
    label('copy','Copied','copy');setTimeout(()=>label('copy','Copy pilot link','copy'),1600);
  }else{$('copyValue').hidden=false;$('copyValue').value=link;$('copyValue').select()}
};
label('code',code);$('share').disabled=true;$('inviteCard').hidden=true;
for(const b of document.querySelectorAll('.roomText'))b.textContent=code;
for(const a of document.querySelectorAll('.launch'))a.href=link;
for(const id of ['quickQR','qr'])$(id).append(inviteQR(link));
label('length',raceGates.length+' gates · '+(raceGates.at(-1).end/1000).toFixed(2)+' km');
const gates=raceGates.map((g,i)=>{
  const li=document.createElement('li'),dot=document.createElement('i'),name=document.createElement('span');
  dot.textContent=i+1;name.textContent=g.name;li.append(dot,name);
  li.title=g.name;
  $('gates').append(li);return li;
});
let current,live,selected=null,track=false,activity=false,revision='',playing=false;
let replay=-1,frames=[],replayStart=0,strip,beforeInspect;
const footer=document.querySelector('footer.panel');
function inspectFrame(index,pilot){
  if(!frames.length||index===replay&&!playing&&!pilot)return;
  if(pilot){
    beforeInspect??={selected,track};
    selected=pilot;track=false;
  }
  if(replay<0)document.body.classList.add('replay');
  pause(false);seek(index,true);
}
// The standings and inspection card share the foot of a portrait map.
new ResizeObserver(([entry])=>{
  const height=entry.target.offsetHeight+'px';
  // Updating a sibling's max-height in the same layout pass can cause a
  // second notification at the same depth in WebKit.
  requestAnimationFrame(()=>$('stage').parentElement.style.setProperty('--dock',height));
}).observe(footer);
const roster=new Map();
function tab(events){
  activity=events;
  pressed('events',events);pressed('pilots',!events);
  $('feed').hidden=!events;$('roster').hidden=events;
}
$('events').onclick=()=>tab(true);
$('pilots').onclick=()=>tab(false);
function expandRace(open){
  $('panelBody').hidden=!open;
  $('collapse').setAttribute('aria-expanded',String(open));
  $('collapse').title=open?'Hide race panel':
    document.body.classList.contains('empty')?'Show room invitation':'Show standings';
}
$('collapse').onclick=()=>expandRace($('panelBody').hidden);
function select(id,follow){
  beforeInspect=null;
  selected=id;track=!!follow;
  if(current)paint(current);
}
$('closePilot').onclick=()=>select(null,false);
$('follow').onclick=()=>select(selected,!track);
function row(p){
  const el=document.createElement('li'),button=document.createElement('button');
  el.style.setProperty('--pilot',raceColors[p.seat]);
  button.innerHTML='<span class="rank"></span><span class="swatch"></span><span class="pname"><b></b><span class="bars"></span></span><span><strong></strong><small></small></span>';
  const find=q=>button.querySelector(q);
  find('.pname b').textContent=p.name;
  icon(find('.swatch'),'drone');
  const bars=raceGates.map(()=>find('.bars').appendChild(document.createElement('i')));
  button.onclick=()=>select(selected===p.id?null:p.id,false);
  button.dataset.pilot=p.id;
  el.append(button);
  return {el,button,bars,rank:find('.rank'),main:find('strong'),sub:find('small')};
}
const speed=p=>Math.round(p.speed*3.6)+' km/h';
const put=(node,text)=>{if(node.textContent!==text)node.textContent=text};
function scoreboard(s){
  label('broadcastPhase',client.connected?$('phase').textContent:'Offline');
  const order=$('broadcastOrder');
  while(order.children.length>s.players.length)order.lastElementChild.remove();
  for(const [i,p] of s.players.entries()){
    const li=order.children[i]||order.appendChild(document.createElement('li'));
    li.style.setProperty('--pilot',raceColors[p.seat]);
    put(li,(p.dnf?'DNF ':s.phase==='lobby'?'':p.rank+' ')+p.name);
  }
}
function pilots(s){
  const lobby=s.phase==='lobby',list=$('roster');
  for(const [key,r] of roster)if(!s.players.some(p=>p.id===key)){
    r.el.remove();roster.delete(key);
  }
  for(const [i,p] of s.players.entries()){
    if(!roster.has(p.id))roster.set(p.id,row(p));
    const r=roster.get(p.id);
    if(list.children[i]!==r.el)list.insertBefore(r.el,list.children[i]||null);
    r.button.setAttribute('aria-pressed',selected===p.id);
    put(r.rank,lobby?'':p.rank?String(p.rank):'–');
    r.bars.forEach((el,j)=>el.classList.toggle('on',j<p.gate));
    put(r.main,p.dnf?'DNF':p.finish!=null?clock(p.finish):!p.online?'Offline':lobby?p.ready?'Ready':'Waiting':speed(p));
    r.main.className=p.dnf||!p.online?'lost':p.finish!=null||lobby&&p.ready?'ready':'';
    put(r.sub,lobby?(p.id===s.captain?'Lead pilot':''):p.finish!=null?'Finished':p.gate+' / '+raceGates.length+' gates');
  }
}
function controls(s){
  const has=s.players.length>0,lobby=s.phase==='lobby',results=s.phase==='results';
  $('inviteCard').hidden=has||(!client.connected&&client.status!=='retry');
  $('tabs').hidden=!has;
  if(!has)tab(false);
  label('count',s.players.length+' / 5');
  $('controls').hidden=!has||!lobby&&!results||replay>=0;
  $('start').hidden=!client.host||!lobby&&!results;
  $('start').disabled=!client.connected||lobby&&!s.canStart;
  label('start',results?'Open next heat':'Start race','flag');
  const lead=s.players.find(p=>p.id===s.captain)?.name;
  label('instruction',!client.connected?'Connection lost. Waiting for a fresh update.':
    results?client.host?'The next heat resets all ready checks.':'The host or lead pilot can open the next heat.':
    s.players.length<2?'Invite at least one more pilot to start.':
    s.canStart?client.host?'Everyone is ready.':'Waiting for '+lead+' or the host to start.':
    'Waiting for '+s.players.filter(p=>!p.online||!p.ready).map(p=>p.name).join(', ')+'.');
}
$('start').onclick=()=>{
  if(!client.host||replay>=0)return;
  client.send({type:live?.phase==='results'?'rematch':'start'});
};
function events(s){
  const key=s.heat+'.'+s.revision;
  if(revision===key)return;
  revision=key;
  $('feed').replaceChildren(...s.events.map(e=>{
    const li=document.createElement('li'),at=document.createElement('time');
    at.textContent=new Date(e.at).toLocaleTimeString('en-SG',{hour12:false});
    li.append(at,e.text);return li;
  }));
}
function paint(s,seek=false){
  current=s;
  const lobby=s.phase==='lobby',end=s.phase==='results',review=replay>=0;
  let pilot=s.players.find(p=>p.id===selected);
  if(!pilot||pilot.dnf){if(selected)track=false;selected=null;pilot=null}
  const active=pilot??s.players[0];
  label('heat',(review?'Replay · ':'')+'Heat '+String(s.heat).padStart(2,'0'));
  label('phase',lobby?(s.players.length?s.canStart?'Ready to race':'On the grid':'Waiting for pilots'):
    end?'Final standings':s.phase==='countdown'?'Starting soon':review?'Race replay':'Racing');
  pilots(s);events(s);controls(s);scoreboard(s);
  $('inspect').hidden=!pilot;
  if(pilot){
    $('pilotName').style.setProperty('--pilot',raceColors[pilot.seat]);
    label('pilotName',pilot.name);label('speed',speed(pilot));
    label('altitude',Math.round(pilot.y)+' m');
    label('next',raceGates[pilot.gate]?.name??'Finished');
    $('split').hidden=!pilot.gate;
    if(pilot.gate){
      const time=pilot.splits.at(-1);
      const first=Math.min(...s.players.map(p=>p.splits[pilot.gate-1]??Infinity));
      label('split','Gate '+pilot.gate+' · '+clock(time)+(time===first?' · Fastest split':' · +'+((time-first)/1000).toFixed(2)+' s'));
    }
    label('follow',track?'Following':'Follow','follow');pressed('follow',track);
  }
  const watchReplay=end&&frames.length>1;
  $('review').hidden=!watchReplay||review;
  label('leader',watchReplay?'Replay heat':'Follow leader',watchReplay?'play':'follow');
  $('leader').disabled=!active||active.dnf&&!watchReplay;
  pressed('leader',track&&!selected);
  $('leader').hidden=$('gates').hidden=review;
  $('playback').hidden=!review;
  gates.forEach((g,i)=>g.className=i<active?.gate?'done':i===(active?.gate??0)?'next':'');
  display(s,selected,track?active?.id:null,seek,review);
  tick();
}
function tick(){
  if(!current)return;
  const s=current,now=s.phase==='results'?s.endAt:replay>=0||!client.connected?s.now:Math.max(s.now,client.now());
  const time=s.phase==='lobby'?'0:00':s.phase==='countdown'?String(Math.max(1,Math.ceil((s.startAt-now)/1000))):
    clock(Math.min(s.endAt,now)-s.startAt);
  label('raceClock',time);
  label('broadcastTime',time);
}
setInterval(tick,100);
function pause(play){
  if(playing===play)return;
  playing=play;
  const b=$('play');
  b.replaceChildren();icon(b,play?'pause':'play');b.setAttribute('aria-label',play?'Pause replay':'Play replay');
  if(play)replayStart=performance.now()-frames[replay].now;
}
function seek(index,jump){
  replay=index;$('seek').value=index;
  strip?.cursor(index);
  paint(frames[index],jump);
}
function exitReplay(){
  pause(false);replay=-1;document.body.classList.remove('replay');
  if(beforeInspect){({selected,track}=beforeInspect);beforeInspect=null}
  strip?.cursor(null);
  paint(live,true);
  if(live.phase==='results')expandRace(true);
}
$('review').onclick=$('leader').onclick=()=>{
  if(live?.phase==='results'&&frames.length>1){
    document.body.classList.add('replay');$('seek').max=frames.length-1;
    seek(0,true);pause(true);
  }else select(null,selected?true:!track);
};
$('returnLive').onclick=exitReplay;
$('play').onclick=()=>{
  if(!playing&&replay===frames.length-1)seek(0,true);
  pause(!playing);
};
$('seek').oninput=()=>{pause(false);seek(Number($('seek').value),true)};
setInterval(()=>{
  if(!playing)return;
  let to=replay;
  while(to<frames.length-1&&frames[to+1].now<=performance.now()-replayStart)to++;
  if(to!==replay)seek(to,false);
  if(to===frames.length-1){
    if(live.phase==='racing')exitReplay();else pause(false);
  }
},40);
function onState(s){
  const changed=live&&s.heat!==live.heat;
  if(changed){
    frames=[];replay=-1;pause(false);document.body.classList.remove('replay');
    track=false;selected=null;beforeInspect=null;
  }
  // Save the state that acknowledges a split or retirement even when it
  // falls between regular map samples. The mark is actionable immediately.
  if(s.phase==='racing'&&(!frames.length||s.revision!==frames.at(-1).revision||s.now-frames.at(-1).now>=140)||
     s.phase==='results'&&frames.length&&frames.at(-1).phase!=='results'){
    frames.push(s);
  }
  strip?.update(s,frames,changed);
  $('seek').max=Math.max(0,frames.length-1);
  label('returnLive',s.phase==='results'?'Exit replay':'Go live');
  // Leave the course clear while waiting. Reveal the host controls on a
  // transition, never on each position update after someone folds the list.
  const occupied=!!s.players.length;
  document.body.classList.toggle('empty',!occupied);
  const results=s.phase==='results'&&live?.phase!=='results';
  const lobby=s.phase==='lobby'&&(changed||!live?.players.length||live.phase!=='lobby');
  if(occupied&&(lobby||results)&&replay<0)expandRace(true);
  else if(s.phase==='racing'&&live?.phase!=='racing')expandRace(false);
  else if(!occupied&&live?.players.length)expandRace(false);
  live=s;
  if(replay<0)paint(s,changed);
}
function onLink(status){
  strip?.online(status==='live');
  const words={live:'Live',connecting:'Connecting',retry:'Reconnecting',closed:'Offline'};
  $('link').dataset.link=status;$('link').title=words[status];
  $('link').querySelector('span').textContent=words[status];
  $('share').disabled=status!=='live';
  if(status==='live'){
    history.replaceState(null,'',boardURL(code));
    linkGames('race',code);
    if($('notice').textContent.startsWith('Reconnecting'))$('notice').hidden=true;
  }
  else if(live){controls(live);scoreboard(live);if(status==='retry')notify('Reconnecting · showing last known positions')}
}
function onError(message,fatal,otherMode){
  if(fatal){
    if(otherMode==='baylight'){location.replace('/c3/baylight?room='+code);return}
    onLink('closed');
    $('inviteCard').hidden=true;
    label('phase','Room unavailable');
    showDialog(false,'Open a race room');
    $('openRoom').querySelector('p').textContent=message;
  }else notify(message);
}
const client=new Session({code,role:'watch',v:raceProtocol,create:!validCode(requested),onState,onLink,onError});
initMap(select);
// Connect and start drawing without waiting for the optional chart. A
// slow load can catch up from the same recorded frames as the replay bar.
import('./timeline.js').then(({raceTimeline})=>{
  strip=raceTimeline(footer,raceGates,raceColors,inspectFrame,exitReplay);
  strip.online(client.connected);
  if(live)strip.update(live,frames,true);
  if(replay>=0)strip.cursor(replay);
}).catch(error=>{
  strip=null;
  console.warn('Timeline unavailable',error);
  notify('Timeline unavailable. Reload to try again.');
});
