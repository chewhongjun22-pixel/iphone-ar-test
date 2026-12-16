import {starter,presets,palette,tiles,network,valid,label,readCity,placed,address,venue,facility,road,sea} from './city.js';
import {Board,crews,modes,durations,elapsed,options,describe,readiness,clock,served,score,pending,targetOk} from './engine.js';
import {Scene,thumbnails} from './scene.js';
import {Room,newCode,codeOK,inviteURL,ticket} from './room.js';
import {icon,art} from './icons.js';
import {inviteQR} from './invite.js';
import * as audio from './audio.js';

const $=id=>document.getElementById(id);
const modal=$('modal'),body=document.body;
const hostActor={name:'Director',host:true,id:'director'};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const button=(action,text,glyph='',cls='outline',extra='')=>`<button type="button" class="${cls}" data-do="${action}" ${extra}>${glyph?icon(glyph):''}${text}</button>`;
const mini=(action,glyph,title,extra='')=>button(action,'',glyph,'icon',`aria-label="${title}" title="${title}" ${extra}`);
const num=n=>n.toLocaleString('en-SG');
function load(key,def){try{return JSON.parse(localStorage.getItem('sims.'+key))??def}catch{return def}}
function save(key,data){try{localStorage.setItem('sims.'+key,JSON.stringify(data));return true}catch{return false}}
function lastCity(){try{return readCity(load('draft',null))}catch{return starter()}}
function library(){try{return load('cities',[]).slice(0,16).map(readCity)}catch{return []}}
const brief=['r','h','t','p','m','d','q'],narrow=matchMedia('(max-width:600px)');
let scene,solo=new Board(lastCity()),state={...solo.snapshot(),people:[hostActor]},net=solo.net;
let room=null,link='',tool='',inject='',focus=-1,selected=null,extra=false,flat=false,noticeTimer;
let sheet='',lastPanel='',lastPins='',setup={mode:'joint',duration:90};
const director=()=>!room||room.host;
const assignment=()=>state.people.find(p=>p.id===room?.id)?.crew||'';
const now=()=>room?room.now():Date.now();
const ms=()=>state.game?elapsed(state.game,now()):0;
function toast(text,warn=false) {
  clearTimeout(noticeTimer);$('status').hidden=!text;$('status').textContent=text;
  $('status').classList.toggle('warn',warn);
  if(text)noticeTimer=setTimeout(()=>$('status').hidden=true,warn?4000:2250);
}
function promptLine(text=''){
  $('hint').hidden=!text;$('hint').innerHTML=text;
}
function showHelp() {
  const g=state.game;
  if(scene?.walk)return promptLine('Drag to look · Move with the pad or WASD');
  if(inject)return promptLine('<b>'+crews[inject].job+'</b> · Tap a highlighted site '+button('cancel','Cancel','','link'));
  if(g)return promptLine();
  if(!director())return promptLine((assignment()?'<b>'+crews[assignment()].name+'</b> · ':'')+'Waiting for the director to start.');
  if(focus!==-1||extra)return promptLine();
  if(tool){
    const tips={r:'Drag a road across water to build a bridge',x:'Tap or drag to clear tiles','.':'Paint land where you want to build','~':'Paint water to carve a channel',f:'Tap or drag to plant woodland'};
    return promptLine(tips[tool]||'Tap land to place <b>'+tiles[tool].toLowerCase()+'</b> · Tap tool again to finish');
  }
  promptLine('Drag to rotate · '+(matchMedia('(pointer:coarse)').matches?'Pinch':'Scroll')+' to zoom');
  clearTimeout(showHelp.timer);
  showHelp.timer=setTimeout(()=>{if(!tool&&!state.game&&!scene?.walk&&director())promptLine()},7800);
}
function makeTools() {
  const item=k=>`<button data-kind="${k}" aria-label="${tiles[k]}" aria-pressed="false" title="${tiles[k]}"><span class="model">${icon(art[k])}</span>${tiles[k]}</button>`;
  const main=narrow.matches?brief.slice(0,4):brief;
  $('palette').innerHTML=main.map(item).join('')+'<span class="sep"></span>'+
    `<button data-do="extra" id="more" aria-label="More tools" aria-expanded="false"><span class="model">${icon('more')}</span>More</button>`+item('x');
  $('extra').innerHTML=palette.filter(k=>k!=='x'&&!main.includes(k)).map(item).join('');
}
function toggleExtra(value) {
  extra=value;body.classList.toggle('extra',value);$('extra').hidden=!value;
  $('more').setAttribute('aria-expanded',String(value));showHelp();
}
function selectTool(k) {
  if(scene.walk)scene.street(false);
  focus=-1;$('info').hidden=true;inject='';tool=k;
  for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===k));
  const inMore=k&&$('extra').querySelector('[aria-pressed=true]');
  $('more').setAttribute('aria-pressed',String(!!inMore));
  $('more').innerHTML=inMore?inMore.innerHTML:'<span class="model">'+icon('more')+'</span>More';
  scene.setTool(k);toggleExtra(false);renderPins();
}
function send(a) {
  if(room)return room.act(a);
  try {
    const t=now();
    const changed=solo.tick(t);
    if(solo.act(a,hostActor,t)||changed)sync({...solo.snapshot(),people:[hostActor]});
  }catch(e){toast(e.message,true)}
}
function place(indices) {
  if(extra){toggleExtra(false);return}
  const i=indices.at(-1),g=state.game,cells=state.city.cells;
  if(inject) {
    if(!targetOk(cells,net,i,inject))return toast('Pick a home, tower or port with a road to '+crews[inject].base+'.',true);
    if(g.calls.some(c=>pending(c)&&c.i===i))return toast('There is already a call here.',true);
    const crew=inject;cancelEvent();send({type:'inject',crew,i});return;
  }
  if(g) {
    const c=g.calls.find(c=>pending(c)&&c.i===i);
    if(c)selectCall(c.id);return;
  }
  if(!tool||!director())return inspect(i);
  const changed=indices.filter(k=>placed(cells[k],tool)!==cells[k]);
  if(!changed.length){
    if(sea(cells[i])&&tool!=='r'&&tool!=='~'&&tool!=='x')toast('Add meadow before building on water.');
    return;
  }
  send({type:'paint',kind:tool,indices:changed});
  audio.cue(tool==='x'||tool==='~'?'clear':'build');
}
function inspect(i){
  const c=state.city.cells[i];focus=i;toggleExtra(false);promptLine();
  const detail=venue(c)?(net.routes.has(i)?[...new Set(net.routes.get(i).map(v=>crews[v.crew].name))].join(' · '):'No road to a response crew'):
    facility(c)?crews[c].name+(net.links.has(i)?' · Connected':' · No route to a site'):
    road(c)?'Carries response vehicles':c==='~'?'Lay a road to build a bridge':c==='.'?'Open plot':c==='p'?'Community green':'City landmark';
  $('info').hidden=false;
  $('info').innerHTML=`<span><b>${tiles[c]} · ${address(i)}</b><small>${detail}</small></span>`+
    (flat?'':mini('visit','street','View from nearby street'))+mini('cancel','close','Close details');
  scene.highlight([i]);position();
}

// Marker anchors are projections of the same grid as the visible buildings.
let markers=[];
const moving=new Map();
function travel(id,[x,y]){
  const node=moving.get(id);
  if(node)node.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
}
function position(){
  if(!scene?.cam)return;
  $('bearing').style.transform='rotate('+scene.az+'rad)';
  const w=scene.w,h=scene.h;
  const accepted=[];
  for(const entry of markers) {
    const {i,node,call,site}=entry;
    const height=site ? .145 : call ? .42 : ({q:1.04,d:.59,m:.88})[state.city.cells[i]]||.48;
    let [x,y]=scene.project(i,height);
    const hide=x<5||x>w-5||y<12||y>h+20||scene.walk;
    if(hide){node.hidden=true;continue}
    if(call){
      let j=0;
      while(accepted.some(([a,b])=>Math.hypot(x-a,y-b)<38)&&j++<6)y-=38;
      accepted.push([x,y]);
    }
    node.hidden=false;node.style.transform=`translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }
}
function renderPins() {
  const g=state.game;
  const list=inject&&g?net.targets.filter(i=>targetOk(state.city.cells,net,i,inject)&&!g.calls.some(c=>c.i===i&&pending(c))).map(i=>({i,site:true,crew:inject})):
    g?g.calls.filter(pending).map(c=>({i:c.i,call:c,crew:c.crew})):net.sources.slice(0,14).map(i=>({i,crew:state.city.cells[i]}));
  const id=JSON.stringify([list.map(e=>[e.i,e.crew,e.call?.id,e.call?.status]),inject,tool]);
  if(id!==lastPins){
    lastPins=id;markers=[];moving.clear();$('pins').replaceChildren();
    if(!tool)for(const item of list){
      const {i,call,crew,site}=item, node=document.createElement('button');
      if(site){
        node.className='target';node.dataset.do='site';node.dataset.id=i;
        node.setAttribute('aria-label',crews[crew].job+' at '+address(i));node.textContent='+';
        $('pins').append(node);markers.push({...item,node});continue;
      }
      const text=call?describe(call):tiles[crew]+' · '+address(i);
      node.title=text;node.setAttribute('aria-label',text);
      node.className='pin'+(call?' call '+call.status:'');
      node.style.setProperty('--accent',crews[crew].colour);
      node.dataset.do=call?'call':'inspect';node.dataset.id=call?.id||i;
      node.innerHTML=call?call.id:icon(crews[crew].icon);
      $('pins').append(node);markers.push({...item,node});
      if(call?.trip){
        const unit=document.createElement('span');
        unit.className='travelling';unit.style.setProperty('--accent',crews[crew].colour);
        unit.innerHTML=icon(call.trip.air?'air':'truck');moving.set(call.id,unit);$('pins').append(unit);
      }
    }
  }
  for(const {node,call} of markers)node.classList.toggle('selected',!!call&&call.id===selected);
  position();
}
function soundIcon(){
  for(const b of document.querySelectorAll('[data-do=sound]')){
    b.innerHTML=icon(audio.enabled()?'audio':'mute')+(b.id?'':'Sound '+(audio.enabled()?'on':'off'));
    b.title=audio.enabled()?'Mute sound':'Enable sound';b.setAttribute('aria-pressed',String(audio.enabled()));
  }
}
function header(){
  const g=state.game,host=director(),on=!!room,live=link==='live';
  body.classList.toggle('building',host&&!g);
  body.classList.toggle('drill',!!g);
  body.classList.toggle('guest',!host);
  $('cityName').textContent=state.city.name;$('city').title=state.city.name+' · City menu';
  $('invite').classList.toggle('online',on&&live);
  $('roomText').textContent=on?(live?room.code:'Linking…'):'Invite';
  $('invite').setAttribute('aria-label',on?'Room '+room.code:'Invite players');
  $('invite').disabled=!!g&&!on;
  $('invite').hidden=!on&&!!g;
  $('join').hidden=on||!!g;
  $('run').hidden=!!g||!host;
  $('city').disabled=false;
  $('undo').disabled=!state.canUndo;$('redo').disabled=!state.canRedo;
  $('connected').textContent=net.routes.size+' / '+net.targets.length;
  $('population').textContent=num(net.population);
}
function sync(next) {
  if(!room && next.game)next={...next,game:structuredClone(next.game)};
  const previousCrew=assignment();
  const prev=state,old=prev.game,newGame=next.game;
  const changed=next.city.cells!==prev.city.cells;
  const transition=old?.phase!==newGame?.phase;
  state=next;
  if(assignment()!==previousCrew){
    selected=null;
    toast(assignment()?'Your team · '+crews[assignment()].name:'You can dispatch all crews');
    if(!newGame)showHelp();
  }
  if(changed)net=network(next.city.cells);
  if(director() && (changed || prev.city.name!==next.city.name) && !save('draft',next.city))
    toast('Device storage is full. Export a copy from the city menu.',true);
  if(room&&director()&&!transition&&prev.people.some(p=>p.id==='director')&&!(sheet==='room'&&modal.open)){
    const arrived=next.people.find(p=>!p.host&&!prev.people.some(a=>a.id===p.id));
    const gone=prev.people.find(p=>!p.host&&!next.people.some(a=>a.id===p.id));
    if(arrived)toast(arrived.name+' joined · '+(next.people.length-1)+'/5 players');
    else if(gone)toast(gone.name+' left the table.');
  }
  if(changed || !scene.cells)scene.setCity(next.city);
  if(transition){
    if(!old || !newGame || old.phase==='ended'){
      selected=null;focus=-1;selectTool('');$('director').classList.remove('compact');
    }
    if(newGame?.phase==='ended'){cancelEvent();audio.cue('end');summary()}
    if(newGame?.phase==='paused')toast('Exercise paused');
    if(newGame?.phase==='live'&&old?.phase==='paused')toast('Exercise resumed');
    if(newGame?.phase!=='ended'&&sheet==='summary')modal.close();
    scene.dirty=true;
  }
  if(newGame && old && !transition){
    if(newGame.calls.length>old.calls.length)audio.cue('open');
    if(served(newGame)>served(old)){
      audio.cue('done');
      const calls=newGame.calls.filter((c,i)=>c.status==='done'&&old.calls[i]?.status!=='done');
      const name=calls.length===1?calls[0].trip.name+' · '+address(calls[0].i):calls.length+' calls resolved';
      toast(name+'  +'+(score(newGame)-score(old))+' pts');
    }
    if(newGame.calls.some((c,i)=>c.trip&&!old.calls[i]?.trip))audio.cue('sent');
  }
  if(newGame!==null)scene.setGame(newGame,now);else if(old)scene.setGame(null,now);
  header();panel(true);renderPins();
  if(transition)showHelp();
  if(sheet==='room'&&modal.open)roster();
  if(changed&&focus>=0)inspect(focus);
}
function display(which,title,contents){
  sheet=which;
  modal.innerHTML=`<div class="modalHead"><h2 id="modalTitle">${esc(title)}</h2>${mini('dismiss','close','Close')}</div><div class="content">${contents}<p class="inlineError" role="alert"></p></div>`;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
  modal.querySelector('[autofocus]')?.focus({preventScroll:true});
}
function warning(msg){
  if(modal.open)modal.querySelector('.inlineError').textContent=msg;else toast(msg,true);
}
function confirmBox(title,detail,text,fn){
  display('confirm',title,`<p>${esc(detail)}</p><div class="row">${button('dismiss','Cancel')}${button('confirm',esc(text),'','primary')}</div>`);
  modal.querySelector('[data-do=confirm]').onclick=()=>{modal.close();fn()};
}
function nameField(){return `<label>City name<input id="newName" maxlength="24" value="${esc(state.city.name)}"></label>`}
function cities(){
  const editor=director()&&!state.game;
  display('cities',state.city.name,`
  ${editor?`<div class="row">${nameField()}${button('rename','Rename','','outline','style="align-self:end;flex:none"')}</div>
  <div class="row">${button('save','Save city','save')}${button('load','My cities','city')}</div>
  <div class="row">${button('export','Export','export')}${button('import','Import','import')}</div>
  <p>Edits save here automatically. Save a named copy to keep different layouts on this device.</p>
  <hr><h3>New city</h3><div class="stack">${presets.map(([name,text],i)=>button('preset',`<span>${name}<small>${text}</small></span>${icon('right')}`,['city','tree','water','table'][i],'slot','data-id="'+i+'"')).join('')}</div>`:'<p>City editing is available to the director between exercises.</p>'}
  <hr><div class="row">${button('help','Help','help')}${button('sound','Sound')}</div>
  <div class="row">${room?button('room','Room '+room.code,'people'):state.game?'':button('join','Join room','login')}${button('report','City report','network')}</div>`);
  soundIcon();
}

function saveCity(){
  const name=label($('newName')?.value);
  if(!name)return warning('Enter a city name.');
  const saved=library(),city={...state.city,name};
  const index=saved.findIndex(c=>c.name===name);
  const commit=()=>{
    if(index!==-1)saved.splice(index,1);
    saved.unshift(city);
    if(!save('cities',saved))return warning('Device storage is unavailable. Export a file instead.');
    if(name!==state.city.name)send({type:'rename',name});
    modal.close();toast('Saved '+name);
  };
  if(index!==-1)return confirmBox('Update saved city?','Replace the saved copy of '+name+' with this layout.','Update',commit);
  if(saved.length>=16)return warning('You have 16 saved cities. Delete one or export a file.');
  commit();
}
function showLibrary(){
  const cities=library();
  display('library','My cities',`<div class="stack">${cities.length?cities.map((c,i)=>`<div class="row">${button('saved',`<span>${esc(c.name)}<small>${num(network(c.cells).population)} residents</small></span>`,'city','slot','data-id="'+i+'"')}${mini('delete','close','Remove saved city','data-id="'+i+'"')}</div>`).join(''):'<p>Save a city from the city menu to keep a copy here.</p>'}</div>${button('cities','City menu')}`);
}
function useCity(city){
  if(!city)return;
  confirmBox('Open '+city.name+'?','This replaces the layout on the table. Undo will bring the current city back. Saved copies stay on this device.','Open city',()=>{
    selectTool('');send({type:'load',city});scene.home();
  });
}
function report(){
  const c=state.city.cells;
  display('report','City report',`<h3>${esc(state.city.name)}</h3><div class="result"><span><small>Residents</small><b>${num(net.population)}</b></span><span><small>Connected sites</small><b>${net.routes.size} / ${net.targets.length}</b></span></div>
  <div class="stack">${Object.entries(crews).map(([k,a])=>{
    const reachable=[...net.routes.values()].filter(l=>l.some(v=>v.crew===k)).length;
    return `<div class="row"><i style="color:${a.colour}">${icon(a.icon)}</i><b>${a.name}</b><div class="spacer"></div>${[...c].filter(t=>t===k).length} ${a.base}<small> · ${reachable} sites</small></div>`;
  }).join('')}</div><p class="note">${readiness(state.city,net)}</p>
  <p>Homes, towers and ports are exercise sites. Each needs a road to a crew building. A diagonal contact does not connect a road.</p>
  ${net.targets.some(i=>!net.routes.has(i))?button('find','Show disconnected site','pin'):''}
  ${button('dismiss','Return to map','','primary')}`);
}
function help(){
  display('help','How to play',`
    <h3>Build your city</h3><p>Choose a tool and tap land. Drag to paint roads, forests or water. Roads become bridges over water. Select the tool again to put it away.</p>
    <h3>Explore the table</h3><p>Drag to rotate, pinch or scroll to zoom. Slide two fingers or right-drag to pan. In Street view, drag to look and move with the pad or WASD.</p>
    <h3>Direct a relief exercise</h3><p>Invite up to five players before starting. Place an HQ, hospital or depot on a road leading to homes, towers or a port. Choose waves or add calls yourself.</p>
    <h3>Work together</h3><p>Pick a numbered call and dispatch a crew before time runs out. Each facility sends one vehicle at a time. Returning crews need time, too. Your team has two shared airlifts for tight deadlines.</p>
    <p class="note">Earn 100 points per response plus speed and streak bonuses. An airlift costs 25 points. A missed call breaks the streak.</p>
    <div class="row">${button('sound','Sound')}${button('dismiss','Got it','','primary')}</div>`);soundIcon();
}
function connect(code,opts) {
  if(room)return;
  if(!codeOK(code))return warning('Enter the six characters shown by the director.');
  let joined=false;
  display('connect',opts.create?'Opening a room':'Joining '+code,'<div class="row"><div class="loader"></div><p>Connecting to the shared table…</p></div>'+button('abort','Cancel'));
  room=new Room(code,opts,{
    status:s=>{
      link=s;
      if(s==='retry')toast('Connection lost. Rejoining the table…',true);
      if(s==='live')toast('');
      if(room)header();
    },
    error:warning,
    frame:frame=>{
      if(!joined) {
        joined=true;history.replaceState(null,'',inviteURL(code));
        selectTool('');modal.close();scene.home();lastPanel='';
      }
      sync(frame);
      if(opts.create){opts.create=false;openRoom()}
      else if(!frame.game&&!director())showHelp();
    },
    fail:message=>{
      leave(false);
      if(!joined&&!opts.create){joinForm(code);warning(message)}
      else toast(message,true);
    }
  });
}
function leave(sendLeave=true) {
  const city=room?.host?state.city:solo.city;
  room?.stop(sendLeave);room=null;link='';
  history.replaceState(null,'',location.pathname);modal.close();sheet='';
  solo=new Board(city);selectTool('');cancelEvent();scene.home();
  sync({...solo.snapshot(),people:[hostActor]});
  showHelp();
}
function joinForm(code=''){
  display('join','Join a room',`<p>Join the director’s city as a player. Your own layouts stay on this device.</p>
    <label>Room code<input id="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="6 characters" value="${esc(code)}" ${!code?'autofocus':''}></label>
    <label>Player name<input id="player" maxlength="16" autocomplete="nickname" placeholder="Your name" value="${esc(label(load('name',''),16))}" ${code?'autofocus':''}></label>
    ${button('enter','Join exercise','login','primary')}`);
}
function roster(){
  if(!$('roster'))return;
  const html=state.people.map(p=>{
    const select=director()&&!p.host;
    const role=p.host?'Director':p.crew?crews[p.crew].name:'All crews';
    const control=select?`<select aria-label="Crew for ${esc(p.name)}" data-seat="${p.id}"><option value="">All crews</option>${Object.entries(crews).map(([k,c])=>`<option value="${k}" ${p.crew===k?'selected':''}>${c.name}</option>`).join('')}</select>`:
      `<small>${p.id===room.id?'You · ':''}${role}</small>`;
    return `<div class="row">${icon(p.host?'flag':'people')}<b>${esc(p.name)}</b>${control}</div>`;
  }).join('');
  if($('roster').dataset.last!==html){$('roster').innerHTML=html;$('roster').dataset.last=html}
  $('seats').textContent=state.people.filter(p=>!p.host).length+' / 5 players';
}
function openRoom(){
  if(!room){
    if(state.game)return;
    return connect(newCode(),{create:true,city:state.city});
  }
  if(!room.online)return toast('Waiting for the connection…');
  display('room','Exercise room',`<div class="qr"><div id="qr"></div></div>
    <div class="row">${button('copy','Copy link','copy','primary')}${navigator.share?button('share','Share','export'):''}</div>
    <div class="between"><h3>Team</h3><small id="seats"></small></div><div class="members" id="roster"></div>
    <p>${director()?'Assign crews here or let everyone handle any call. You can always dispatch all crews. Keep this tab open.':'The director controls the exercise. Your team shares crews and airlifts.'}</p>
    <div class="row">${button('leave',director()?'Close room':'Leave room','','danger')}${button('dismiss','Back to city')}</div>`);
  const qr=inviteQR(inviteURL(room.code));qr.setAttribute('aria-label','Scan to join this exercise');
  $('qr').insertAdjacentHTML('afterend',`<div class="stack"><b class="roomCode">${room.code}</b><p>Scan or enter this code in Join room.</p></div>`);
  $('qr').replaceWith(qr);roster();
}

function setupScreen(){
  const ready=net.routes.size>0;
  display('setup','Run exercise',`
    <div class="between"><span class="tag">Military relief exercise</span><small>${room?state.people.length-1+' / 5 players':'Solo rehearsal'}</small></div>
    <div class="stack" id="modes">${Object.entries(modes).map(([k,m])=>button('mode',`<span>${m.name}<small>${m.detail}</small></span>${icon('check')}`,({joint:'people',surge:'time',custom:'flag'})[k],'choice',`data-mode="${k}" aria-pressed="${k===setup.mode}"`)).join('')}</div>
    <div class="label">Time limit<div class="seg">${durations.map(t=>button('duration',clock(t*1000),'','',`data-id="${t}" aria-pressed="${setup.duration===t}"`)).join('')}</div></div>
    <div class="note ${ready?'':'warn'}">${readiness(state.city,net)}</div>
    ${!room?'<p>Play solo or invite the team before you start. Each facility sends one crew. Your team shares two airlifts.</p>':''}
    <div class="row">${!room?button('room','Invite','invite'):''}${ready?button('start','Start drill','play','primary'):button('dismiss','Keep building','hammer','primary')}</div>`);
}
function chooseEvent(){
  if(!director()||!state.game)return;
  display('event','Add a call',`<p>Choose an exercise event, then tap a connected home, tower or port on the map.</p>
    <div class="stack">${Object.entries(crews).map(([key,c])=>button('crew',`<span>${c.job}<small>${net.available.has(key)?c.name+' · '+c.base:'Connect a '+c.base+' first'}</small></span>${icon('right')}`,c.icon,'slot',`data-crew="${key}" ${net.available.has(key)?'':'disabled'}`)).join('')}</div>
    <small>Pause the exercise to place several events before the team moves.</small>`);
}
function setEvent(key){
  if(!state.game||state.game.phase==='ended')return;
  modal.close();selectTool('');inject=key;scene.setTool('event');
  $('director').classList.add('compact');
  showHelp();renderPins();
  if(!markers.length){cancelEvent();toast('No available sites for this crew.',true)}
}
function cancelEvent(){
  inject='';scene.setTool('');$('director').classList.remove('compact');showHelp();renderPins();
}
function selectCall(id) {
  const g=state.game,c=g?.calls.find(c=>c.id===id);
  if(!c)return;
  if(inject)cancelEvent();
  selected=id;$('director').classList.remove('compact');
  const [x,y]=scene.project(c.i);
  if((x<25||x>scene.w-25||y<80||y>scene.h-32)&&!scene.walk)scene.centre(c.i);
  panel(true);renderPins();
}
function summary() {
  const g=state.game;
  if(!g||g.phase!=='ended')return;
  const total=g.calls.length,done=served(g);
  const jobs=new Map();
  for(const c of g.calls)if(c.trip){
    const job=jobs.get(c.trip.name)||{count:0,points:0};
    if(c.status==='done'){job.count++;job.points+=c.points}
    jobs.set(c.trip.name,job);
  }
  display('summary','Exercise debrief',`<div class="between"><b>${modes[g.mode].name}</b><small>${esc(g.reason)} · ${clock(g.ms)}</small></div>
    <div class="result"><span><small>Calls resolved</small><b>${done} / ${total}</b></span><span><small>Team points</small><b>${num(score(g))}</b></span></div>
    <p>${total===0?'No calls issued. Use Add call to create your own incidents.':done===total?'All calls resolved. The team made every deadline.':(total-done)+' calls missed. Try a shorter road or a second crew building.'}</p>
    <div class="members">${[...jobs].sort((a,b)=>b[1].points-a[1].points).map(([name,j])=>`<div class="row"><b>${esc(name)}</b><small>${j.count} resolved</small>${j.points} pts</div>`).join('')}</div>
    ${director()?`<div class="row">${button('edit','Edit city','hammer')}${button('again','Run again','play','primary')}</div>`:'<p>Waiting for the director to set up the next exercise.</p>'}`);
}
function panel(force=false) {
  const g=state.game,p=$('director');
  p.hidden=!g;
  if(!g){lastPanel='';p.replaceChildren();return}
  const calls=g.calls.filter(pending);
  const team=assignment();
  if(!calls.some(c=>c.id===selected&&c.status==='open'&&(!team||team===c.crew))) {
    const next=calls.find(c=>!c.trip&&(!team||c.crew===team))?.id||calls.find(c=>c.id===selected)?.id||calls[0]?.id||null;
    if(selected!==next){selected=next;renderPins()}
  }
  const active=calls.find(c=>c.id===selected),t=ms(),end=g.phase==='ended',paused=g.phase==='paused';
  const k=[g.phase,g.next,selected,g.calls.map(c=>c.status).join('.'),director(),g.mode].join('-');
  if(k!==lastPanel||force) {
    lastPanel=k;
    const who=director()?'Director':team?crews[team].name:'Player';
    p.innerHTML=`<div class="between headline"><div><span class="tag">${who} · ${paused?'Paused':end?'Complete':g.mode==='custom'?'Live':'Wave '+Math.min(3,1+Math.floor(3*t/g.duration))+' / 3'}</span>
      <h3>${paused?'Paused':end?'Complete':team?crews[team].name:modes[g.mode].name}</h3></div>
      <b id="timer" class="${paused?'frozen':''}"></b>${mini('compact','down','Expand or collapse controls','id="compact"')}</div>
      <div class="meter"><i id="remaining"></i></div>
      <div id="tally"><span><small>Resolved</small><b>${served(g)}/${g.calls.length}</b></span><span><small>Points</small><b>${num(score(g))}</b></span><span><small>Airlifts</small><b>${g.air}</b></span></div>
      <h3 class="sectionTitle">${end?'Results':'Live calls'}</h3>
      ${end?button('debrief','View debrief','flag','primary'):''}
      <div id="calls">${calls.map(c=>{
        const crew=crews[c.crew];
        return button('call',`<span class="num">${c.id}</span><span>${crew.job}<small>${address(c.i)} · ${c.trip?esc(c.trip.name)+' en route':crew.name}</small></span><time id="due${c.id}"></time>`,'','callTab',`aria-pressed="${c.id===selected}" data-id="${c.id}" style="--accent:${c.trip?'var(--mint)':crew.colour}"`)
      }).join('')}</div>
      <div id="dispatch"></div>
      <div id="feed"><div class="tag">Exercise log</div>${g.calls.slice().reverse().slice(0,6).map(c=>`<div><b>${describe(c)}</b> · <span class="${c.status==='done'?'good':c.status==='missed'?'bad':''}">${c.status==='done'?esc(c.trip.name)+' +'+c.points:c.status==='missed'?'Missed':c.trip?esc(c.trip.name)+' sent':'New call'}</span></div>`).join('')||'Waiting for the first call.'}</div>
      ${!director()?'':end?`<div class="row" id="admin">${button('edit','Edit city')}${button('again','Run again','','primary')}</div>`:`<div class="row" id="admin">${button('event','Add call','plus','outline')}${mini(paused?'resume':'pause',paused?'play':'pause',paused?'Resume':'Pause')}${mini('end','end','End exercise')}</div>`}`;
    const b=p.querySelector('.callTab[aria-pressed=true]');
    if(b&&b.parentNode.scrollWidth>b.parentNode.clientWidth)b.parentNode.scrollLeft=b.offsetLeft-b.parentNode.offsetLeft;
  }
  $('timer').textContent=clock(g.duration-t);
  $('remaining').style.width=(100-100*t/g.duration)+'%';
  for(const c of calls)$('due'+c.id).textContent=clock((c.trip?.arrive??c.due)-t);
  dispatch(g,active,t);
}

function dispatch(g,c,t) {
  if(g.phase==='ended')return;
  let html='';
  if(c&&!c.trip&&g.phase==='live'&&assignment()&&assignment()!==c.crew){
    html=`<div class="waiting"><b>${crews[c.crew].name} needed</b>Waiting for a call for your crew.</div>`;
  }else if(!c||c.trip||g.phase==='paused') {
    const next=g.schedule[g.next];
    const title=g.phase==='paused'?'Clock paused':c?.trip?'Crew en route':next!=null?'Next call in '+clock(next-t):'Ready for a call';
    const detail=g.phase==='paused'?(director()?'Add calls or resume when ready.':'Waiting for the director to resume.'):
      c?.trip?esc(c.trip.name)+' sent '+crews[c.crew].name.toLowerCase()+' to '+address(c.i):
      next!=null?'Prepare to dispatch the next crew.':director()?'Choose Add call, then tap a site.':'The director will place a call on the map.';
    html=`<div class="waiting"><b>${title}</b>${detail}</div>`;
  }else{
    const o=options(g,net,c,t);
    const go=(air,error,time)=>button('dispatch',`<span>${icon(air?'air':'truck')}${air?'Airlift':'Dispatch'}</span><small>${error||Math.ceil(time/1000)+'s · '+(air?'−25 pts':crews[c.crew].name)}</small>`,'',air?'outline':'primary',`data-id="${c.id}" data-air="${air}" ${error?'disabled':''}`);
    html=`<div class="row">${go(false,o.roadError,o.roadTime)}${go(true,o.airError,o.airTime)}</div>`;
  }
  if($('dispatch').dataset.last!==html){$('dispatch').innerHTML=html;$('dispatch').dataset.last=html}
}
function action(b){
  const {do:cmd,id,crew,air,mode}=b.dataset;
  switch(cmd) {
    case 'cities': cities();break;
    case 'dismiss':
      if(sheet==='connect'){leave(false);break}
      if(sheet==='join'&&!room)history.replaceState(null,'',location.pathname);
      modal.close();break;
    case 'sound':audio.toggle();soundIcon();break;
    case 'help':help();break;
    case 'reload':location.reload();break;
    case 'load':showLibrary();break;
    case 'preset':useCity(starter(+id));break;
    case 'saved':useCity(library()[+id]);break;
    case 'delete':{
      const copy=library();if(!copy[+id])break;
      confirmBox('Remove saved city?',copy[+id].name+' will be removed from this device. The layout on the table will stay.','Remove',()=>{
        copy.splice(+id,1);save('cities',copy);showLibrary();
      });break;
    }
    case 'save':saveCity();break;
    case 'rename':{
      const name=label($('newName').value);
      if(!name)return warning('Enter a city name.');
      send({type:'rename',name});modal.close();break;
    }
    case 'export':{
      const city={...state.city,name:label($('newName').value)||state.city.name};
      const url=URL.createObjectURL(new Blob([JSON.stringify(city)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download=city.name+'.sims.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),4000);break;
    }
    case 'import':$('file').click();break;
    case 'report':report();break;
    case 'find':{
      const site=net.targets.find(i=>!net.routes.has(i));
      if(!valid(site))break;
      modal.close();selectTool('');scene.centre(site);inspect(site);break;
    }
    case 'undo':case 'redo':send({type:cmd});break;
    case 'extra':toggleExtra(!extra);break;
    case 'cancel':
      if(inject)cancelEvent();else selectTool('');
      break;
    case 'in':case 'out':scene.zoom(cmd==='in'?1.28:1/1.28);break;
    case 'reset':scene.home();break;
    case 'north':scene.orbit.clear();scene.az=0;scene.dirty=true;break;
    case 'street':case 'visit':{
      const plot=focus;if(inject)cancelEvent();selectTool('');scene.street(true,plot);break;
    }
    case 'table':if(scene.walk)scene.street(false);else scene.home();break;
    case 'inspect':if(!tool)inspect(+id);break;
    case 'join':joinForm();break;
    case 'enter':{
      const code=$('code').value.trim().toUpperCase(),name=label($('player').value,16);
      if(!name)return warning('Enter a player name.');
      save('name',name);connect(code,{name});break;
    }
    case 'abort':leave(false);break;
    case 'leave':confirmBox(director()?'Close room for everyone?':'Leave the room?',director()?'The exercise will end. This layout stays on your device.':'Your crew seat will be released.','Confirm',()=>leave());break;
    case 'room':
      if(!room && b.id==='invite' && !$('join').offsetWidth) {
        display('together','Play together',button('host','Invite players','invite','primary')+button('join','Join a room','login'));
      }else openRoom();
      break;
    case 'host':openRoom();break;
    case 'share':navigator.share({title:'Join '+state.city.name,url:inviteURL(room.code)}).catch(()=>{});break;
    case 'copy':{
      const url=inviteURL(room.code);
      const manual=()=>{const f=document.createElement('input');f.value=url;f.readOnly=true;b.parentNode.after(f);f.select()};
      if(navigator.clipboard?.writeText)navigator.clipboard.writeText(url).then(()=>b.textContent='Copied').catch(manual);
      else manual();
      break;
    }
    case 'setup':setupScreen();break;
    case 'mode':case 'duration':{
      if(cmd==='mode')setup.mode=mode;else setup.duration=+id;
      for(const el of b.parentNode.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el===b));
      break;
    }
    case 'start':case 'again':modal.close();selectTool('');send({type:'start',...setup});break;
    case 'edit':case 'pause':case 'resume':modal.close();send({type:cmd});break;
    case 'end':confirmBox('End this exercise?','Open calls will count as missed. Everyone will see the debrief.','End drill',()=>send({type:'end'}));break;
    case 'event':chooseEvent();break;
    case 'crew':setEvent(crew);break;
    case 'site':if(inject)place([+id]);break;
    case 'call':selectCall(+id);break;
    case 'dispatch':send({type:'dispatch',id:+id,air:air==='true'});break;
    case 'debrief':summary();break;
    case 'compact':$('director').classList.toggle('compact');break;
  }
}

function boot() {
  modal.addEventListener('change',e=>{
    if(e.target.dataset.seat)send({type:'assign',id:e.target.dataset.seat,crew:e.target.value});
  });
  for(const node of document.querySelectorAll('[data-icon]'))node.outerHTML=icon(node.dataset.icon);
  makeTools();header();soundIcon();
  scene=new Scene($('map'),{
    act:place,outside:()=>{if(!state.game)selectTool('')},
    ok:i=>inject?targetOk(state.city.cells,net,i,inject):placed(state.city.cells[i],tool)!==state.city.cells[i],
    inset:()=>body.classList.contains('building')&&!scene?.walk?$('tools').offsetHeight+21:0,
    position,travel,
    mode:on=>{
      body.classList.toggle('walk',on);$('stick').hidden=!on;
      $('table').setAttribute('aria-pressed',String(!on));$('street').setAttribute('aria-pressed',String(on));showHelp();
    },
    flat:()=>{flat=true;$('view').hidden=true;toast('3D unavailable. Using a flat map.')},
    lost:value=>{$('loading').hidden=!value;$('loading').querySelector('b').textContent='Restoring 3D…';$('loading').querySelector('button').hidden=false}
  });
  narrow.addEventListener('change',()=>{
    makeTools();thumbnails(document.querySelectorAll('[data-kind]'))(scene.renderer);scene.resize();
    if(!scene.walk&&!inject)selectTool(tool);
  });
  $('file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{
      if(file.size>3000)throw Error();
      useCity(readCity(JSON.parse(await file.text())));
    }catch{warning('Choose a valid .sims.json city file.')}
  };
  document.addEventListener('pointerdown',audio.unlock,{passive:true});
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b||b.disabled)return;
    if(b.dataset.kind){
      if(!state.game&&director())selectTool(tool===b.dataset.kind?'':b.dataset.kind);
    }else action(b);
  });
  modal.addEventListener('cancel',e=>{e.preventDefault();action({dataset:{do:'dismiss'}})});
  modal.addEventListener('click',e=>{
    if(e.target!==modal)return;
    const b=modal.getBoundingClientRect();
    if(e.clientX<b.left||e.clientY<b.top||e.clientX>b.right||e.clientY>b.bottom)action({dataset:{do:'dismiss'}});
  });
  document.addEventListener('keydown',e=>{
    if(modal.open) {
      if(e.key==='Enter'&&e.target.tagName==='INPUT'){
        if(sheet==='join')action({dataset:{do:'enter'}});
        if(sheet==='cities')action({dataset:{do:'rename'}});
      }
      return;
    }
    if(e.key==='Escape'){
      if(scene.walk)scene.street(false);else if(inject)cancelEvent();else selectTool('');
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&director()&&!state.game){
      e.preventDefault();send({type:e.shiftKey?'redo':'undo'});
    }
  });
  const stick=$('stick');
  let dragId;
  function steer(e){
    const bounds=stick.getBoundingClientRect(),x=e.clientX-bounds.left-bounds.width/2,y=e.clientY-bounds.top-bounds.height/2;
    const limit=bounds.width*.32,d=Math.max(Math.hypot(x,y),limit);
    scene.stick=[x/d,-y/d];stick.firstChild.style.transform=`translate(${limit*x/d}px,${limit*y/d}px)`;
  }
  stick.onpointerdown=e=>{dragId=e.pointerId;stick.setPointerCapture(dragId);steer(e)};
  stick.onpointermove=e=>{if(e.pointerId===dragId)steer(e)};
  stick.onlostpointercapture=stick.onpointercancel=stick.onpointerup=e=>{
    if(dragId!==e.pointerId)return;
    scene.stick=[0,0];dragId=null;stick.firstChild.style.transform='';
  };
  sync(state);showHelp();
  setInterval(()=>{
    if(!room&&solo.tick(Date.now()))sync({...solo.snapshot(),people:[hostActor]});
    if(state.game&&!document.hidden)panel();
  },160);
  requestAnimationFrame(()=>{
    $('loading').hidden=true;
    document.documentElement.dataset.ready='true';
    const code=new URL(location.href).searchParams.get('room')?.toUpperCase();
    if(codeOK(code)){
      if(ticket(code))connect(code,{});else joinForm(code);
    }
  });
}
try{boot()}catch(e){
  console.error(e);$('loading').hidden=false;$('loading').querySelector('b').textContent='The city could not open.';
  const retry=$('loading').querySelector('button');retry.hidden=false;retry.onclick=()=>location.reload();
}
