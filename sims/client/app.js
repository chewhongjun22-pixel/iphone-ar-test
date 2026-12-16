import {W,H,clamp,starter,presets,palette,network,valid,label,readCity,placed,address,venue,facility,road,paved,sea,closedRoad,townTools,townSite,titleOf,trainingTown,tasks,block,adjustable,maxSerials,walkway} from './city.js';
import {Board,crews,modes,durations,elapsed,options,describe,readiness,clock,served,score,pending,targetOk,programme,job,accessTime,siteLabel} from './engine.js';
import {Scene,buildThumbnails} from './scene.js';
import {BuildOverlay,preparing,defenceButton,buildHint,firstPiece} from './builder.js';
import {roofHeight} from './town.js';
import {planPanel,serialForm,buildingForm,briefing,afterAction,streetImpact,reviews} from './planner.js';
import {exerciseSheet} from './sheet.js';
import {Room,newCode,codeOK,inviteURL,ticket} from './room.js';
import {button,mini,esc,icon,art} from './icons.js';
import {inviteQR} from './invite.js';
import * as audio from './audio.js';
import {CrossingUI} from './crossing-ui.js';
import {effects} from './crossing.js';
import {FlagUI} from './flags-ui.js';
import {driver,kind,pieces,team,teams} from './flags.js';

const $=id=>document.getElementById(id);
const modal=$('modal'),body=document.body;
const hostActor={name:'Director',host:true,id:'director'};
const num=n=>n.toLocaleString('en-SG');
function load(key,def){try{return JSON.parse(localStorage.getItem('sims.'+key))??def}catch{return def}}
function save(key,data){try{localStorage.setItem('sims.'+key,JSON.stringify(data));return true}catch{return false}}
function lastCity(){
  const fresh=starter(trainingTown);
  try{
    const city=readCity(load('draft',null));
    if(city.theme||load('plannerSeen',false))return city;
    // Keep a pre-planner autosave accessible even if all named slots are full.
    if(!save('previous',city)||!save('draft',fresh))return city;
  }catch{}
  return fresh;
}
function previousCity(){try{return readCity(load('previous',null))}catch{return null}}
function library(){try{return load('cities',[]).slice(0,16).map(readCity)}catch{return []}}
const brief=['r','h','t','p','m','d','q'],narrow=matchMedia('(max-width:600px)');
const compact=matchMedia('(max-width:960px)'),small=matchMedia('(max-width:350px)');
const buildLayer=new BuildOverlay();
let scene,solo=new Board(lastCity()),state={...solo.snapshot(),people:[hostActor]},net=solo.net;
let room=null,link='',tool='',inject='',focus=-1,selected=null,extra=false,flat=false,noticeTimer;
let sheet='',lastPanel='',lastPins='',setup={mode:'joint',duration:90};
const wide=matchMedia('(min-width:1100px) and (min-height:580px)');
let planOpen=wide.matches,serial=0,draft=null,picking=false,editRev=-1;
let plan=programme(state.city,net),lastPlan='',lastRoute='';
const director=()=>!room||room.host;
const town=()=>state.city.theme==='town';
const editable=()=>director()||!!state.people.find(p=>p.id===room?.id)?.planner;
const nameOf=k=>titleOf(state.city,k);
const assignment=()=>state.people.find(p=>p.id===room?.id)?.crew||'';
const now=()=>room?room.now():Date.now();
const ms=()=>state.game?elapsed(state.game,now()):0;
const boardUI={
  get state(){return state},get scene(){return scene},get online(){return !!room},
  get host(){return director()},get editor(){return editable()},get id(){return room?.id||hostActor.id},
  get sheet(){return modal.open?sheet:''},time:ms,show:display,hide:()=>modal.close(),
  say:toast,warn:warning,send,room:openRoom
};
const flags=new FlagUI(boardUI),crossing=new CrossingUI(boardUI);
const boardGame=()=>crossing.active?crossing:flags.active?flags:null;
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
  clearTimeout(showHelp.timer);
  if(boardGame())return promptLine();
  if(scene?.walk){
    const task=plan.rows[serial-1];
    if(task&&!g)return promptLine('<b>'+siteLabel(task)+'</b> · '+job(task));
    return promptLine(matchMedia('(pointer:coarse)').matches?'Drag to look · Use pad to walk':'Drag to look · Move with the pad or WASD');
  }
  if(picking)return promptLine('<b>'+tasks[draft.task].name+'</b> · Tap a marked site '+button('stopPick','Cancel','','link'));
  if(inject)return promptLine('<b>'+crews[inject].job+'</b> · Tap a highlighted site '+button('cancel','Cancel','','link'));
  if(g)return promptLine();
  if(!editable())return promptLine((assignment()?'<b>'+crews[assignment()].name+'</b> · ':'')+'Waiting for the director to start.');
  if(focus!==-1||extra)return promptLine();
  if(tool){
    const tips={r:'Drag a road across water to build a bridge',x:'Tap or drag to clear tiles','.':'Paint land where you want to build','~':'Paint water to carve a channel',f:'Tap or drag to plant woodland'};
    if(preparing(tool))return promptLine(buildHint(state.city,tool,buildLayer.free.size));
    if(town()){
      tips.r='Drag to lay roads · Cross water to make a bridge';
      tips.b=state.city.cells.includes('~')?'<b>Bridge</b> · Tap water to span it or drag to draw':
        'Drag a bridge or carve a canal with <b>'+(narrow.matches?'More → ':'')+'Water</b>';
      tips['~']='<b>Water</b> · Drag to carve a canal';
    }
    return promptLine(tips[tool]||'Tap land to place <b>'+nameOf(tool)+'</b> · Tap tool again to finish');
  }
  promptLine((scene?.overhead?'Drag to pan':'Drag to rotate')+' · '+(matchMedia('(pointer:coarse)').matches?'Pinch':'Scroll')+' to zoom');
  showHelp.timer=setTimeout(()=>{if(!tool&&!state.game&&!scene?.walk&&director())promptLine()},7800);
}
function makeTools() {
  const item=k=>`<button data-kind="${k}" ${town()?'data-town':''} aria-label="${nameOf(k)}" aria-pressed="false" title="${nameOf(k)}"><span class="model">${icon(art[k])}</span>${nameOf(k)}</button>`;
  const tools=town()?townTools:palette.filter(k=>!townSite(k));
  const main=town()?(narrow.matches?['r','b','a','u'].slice(0,small.matches?3:4):
    townTools.slice(0,compact.matches?6:9)):brief.slice(0,narrow.matches?4:7);
  $('palette').innerHTML=main.map(item).join('')+'<span class="sep"></span>'+(town()?defenceButton():'')+
    `<button data-do="extra" id="more" aria-label="More tools" aria-expanded="false"><span class="model">${icon('more')}</span>More</button>`+item('x');
  $('extra').innerHTML=tools.filter(k=>k!=='x'&&!main.includes(k)).map(item).join('');
  if(!town())$('defenceTools').replaceChildren();
  $('palette').style.setProperty('--count',main.length+(town()?3:2));
  if(scene?.renderer){buildThumbnails(scene.renderer);scene.resize()}
}
function toggleExtra(value) {
  extra=value;body.classList.toggle('extra',value);$('extra').hidden=!value;
  $('more').setAttribute('aria-expanded',String(value));showHelp();
}
function selectTool(k) {
  if(scene.walk)scene.street(false);
  picking=false;
  if(k)serial=0;
  focus=-1;$('info').hidden=true;inject='';tool=k;
  for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===k));
  const defending=preparing(k);
  body.classList.toggle('preparing',defending);
  body.classList.toggle('waterworks',k==='b'||k==='~');
  $('palette').hidden=defending;$('defenceTools').hidden=!defending;
  const inMore=k&&$('extra').querySelector('[aria-pressed=true]');
  $('more').setAttribute('aria-pressed',String(!!inMore));
  $('more').innerHTML=inMore?inMore.innerHTML:'<span class="model">'+icon('more')+'</span>More';
  if(inMore&&town()&&narrow.matches){
    const short={d:'Depot',s:'Shops',j:'Rail',f:'Trees'};
    $('more').lastChild.textContent=short[k]||nameOf(k);
  }
  $('more').setAttribute('aria-label',inMore?nameOf(k)+' selected. More tools':'More tools');
  scene.setTool(k);renderPins();toggleExtra(false);renderPlan();
}
function send(a) {
  if(room)return room.act(a);
  let changed=false;
  try {
    const t=now();
    changed=solo.tick(t);
    changed=solo.act(a,hostActor,t)||changed;
  }catch(e){toast(e.message,true)}
  if(changed)sync({...solo.snapshot(),people:[hostActor]});
}
function place(indices) {
  if(extra){toggleExtra(false);return}
  const i=indices.at(-1),g=state.game,cells=state.city.cells;
  if(boardGame())return boardGame().order(i);
  if(picking){
    if(!targetOk(cells,net,i,tasks[draft.task].crew))return toast('Choose a marked site with a road to '+nameOf(tasks[draft.task].crew)+'.',true);
    if(draft.i!==i)draft.level=1;
    draft.i=i;return stopPick();
  }
  if(inject) {
    if(!targetOk(cells,net,i,inject))return toast('Choose a site with a road to '+nameOf(inject)+'.',true);
    if(g.calls.some(c=>pending(c)&&c.i===i))return toast('There is already a call here.',true);
    const crew=inject;cancelEvent();send({type:'inject',crew,i});return;
  }
  if(g) {
    const c=g.calls.find(c=>pending(c)&&c.i===i);
    if(c)selectCall(c.id);return;
  }
  if(!tool||!editable())return inspect(i);
  if(preparing(tool)){
    const kind=tool.slice(8);
    send({type:'defence',kind,i,rev:state.rev});
    audio.cue(kind==='remove'?'clear':'build');
    return;
  }
  const changed=indices.filter(k=>placed(cells[k],tool)!==cells[k]);
  if(!changed.length){
    if(tool==='b')toast('Choose water, a road or open land for a bridge.');
    else if(sea(cells[i])&&tool!=='r'&&tool!=='~'&&tool!=='x')toast('Add meadow before building on water.');
    return;
  }
  send({type:'paint',kind:tool,indices:tool==='b'?indices:changed});
  audio.cue(tool==='x'||tool==='~'?'clear':'build');
}
function inspect(i){
  if(!valid(i)||state.game||picking)return;
  serial=0;renderPlan();
  const c=state.city.cells[i];focus=i;toggleExtra(false);promptLine();
  const piece=state.city.defences?.find(p=>p.i===i);
  const detail=piece?'Crossing · '+effects[piece.kind].name:venue(c)?(net.routes.has(i)?[...new Set(net.routes.get(i).map(v=>crews[v.crew].name))].join(' · '):'No road to a response crew'):
    facility(c)?crews[c].name+(net.links.has(i)?' · Connected':' · No route to a site'):
    closedRoad(c)?'Closed to vehicles':road(c)?(town()&&walkway(state.city,i)>=0?'Covered walkway':'Carries response vehicles'):c==='~'?'Lay a road to build a bridge':c==='.'?'Open plot':c==='p'?'Community green':'City landmark';
  $('info').hidden=false;
  const configurable=town()&&editable()&&(venue(c)||facility(c)||paved(c));
  $('info').innerHTML=`<span><b>${nameOf(c)} · ${address(i)}</b><small>${adjustable(c)?block(state.city,i).floors+' storeys · ':''}${detail}</small></span>`+
    (configurable&&piece?mini('defendCity',piece.kind,'Move '+effects[piece.kind].name,'data-effect="'+piece.kind+'"'):'')+
    (configurable?mini('building','settings','Configure '+(paved(c)?nameOf(c).toLowerCase():'block')):'')+
    (configurable&&venue(c)&&state.city.plan.length<maxSerials?mini('here','plus','Add serial here'):'')+
    (flat?'':mini('visit','street','View from nearby street'))+mini('cancel','close','Close details');
  scene.highlight([i]);renderPins();
}

// Marker anchors are projections of the same grid as the visible buildings.
let markers=[];
const moving=new Map();
function travel(id,[x,y]){
  const node=moving.get(id);
  if(node)node.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
}
function gridLabels(){
  const axis=$('axis');
  axis.hidden=!scene.overhead||scene.walk;
  if(axis.hidden)return;
  if(!axis.childElementCount){
    for(let j=0;j<W+H;j++){
      const el=document.createElement('span');
      el.textContent=j<W?String.fromCharCode(65+j):String(j-W+1);axis.append(el);
    }
  }
  const [x,y]=scene.project(0),pitch=scene.unit;
  const left=clamp(x-pitch*.5-12,11,scene.w-11),top=clamp(y-pitch*.5-12,12,scene.h-12);
  for(let j=0;j<W+H;j++){
    const el=axis.children[j],u=j<W?x+pitch*j:left,v=j<W?top:y+pitch*(j-W);
    const skip=pitch<16&&j%2;
    el.hidden=!!skip||u<5||u>scene.w-5||v<5||v>scene.h-5;
    if(!el.hidden)el.style.transform=`translate3d(${Math.round(u)}px,${Math.round(v)}px,0)`;
  }
}
function position(){
  if(!scene?.cam)return;
  gridLabels();buildLayer.project(scene);
  $('bearing').style.transform='rotate('+scene.az+'rad)';
  const w=scene.w,h=scene.h;
  const accepted=[];
  for(const entry of markers) {
    const {i,node,call,site,station}=entry;
    const height=town()&&!flat?roofHeight(state.city,i)+(site?-.055:.012):site ? .145 : call ? .42 : ({q:1.04,d:.59,m:.88})[state.city.cells[i]]||.48;
    let [x,y]=scene.project(i,height);
    const hide=x<5||x>w-5||y<12||y>h+20||scene.walk;
    if(hide){node.hidden=true;continue}
    if(call||station){
      let j=0;
      while(accepted.some(([a,b])=>Math.hypot(x-a,y-b)<38)&&j++<6)y-=38;
      accepted.push([x,y]);
    }
    node.hidden=false;node.style.transform=`translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
  }
}
function renderPins() {
  const g=state.game;
  buildLayer.sync(state.city,tool,town()&&!g&&!inject&&!picking&&focus<0,director());
  const need=picking?tasks[draft.task].crew:inject;
  const list=need?net.targets.filter(i=>targetOk(state.city.cells,net,i,need)&&!g?.calls.some(c=>c.i===i&&pending(c))&&!g?.program?.slice(g.next).some(s=>s.i===i)).map(i=>({i,site:true,crew:need})):
    g?g.calls.filter(pending).map(c=>({i:c.i,call:c,crew:c.crew})):
    town()&&plan.rows.length?plan.rows.map(s=>({i:s.i,station:s,crew:s.crew})):
    net.sources.slice(0,14).map(i=>({i,crew:state.city.cells[i]}));
  const id=JSON.stringify([list.map(e=>[e.i,e.crew,e.call?.id,e.call?.status,e.station?.task,e.station?.problem]),need,tool,town()]);
  if(id!==lastPins){
    lastPins=id;markers=[];moving.clear();$('pins').replaceChildren();
    if(!tool)for(const item of list){
      const {i,call,crew,site,station}=item, node=document.createElement('button');
      if(site){
        node.className='target';node.dataset.do='site';node.dataset.id=i;
        node.setAttribute('aria-label',(picking?tasks[draft.task].name:crews[crew].job)+' at '+address(i));node.textContent='+';
        $('pins').append(node);markers.push({...item,node});continue;
      }
      const text=station?'Serial '+station.n+' · '+describe(station):call?describe(call):nameOf(crew)+' · '+address(i);
      node.title=text;node.setAttribute('aria-label',text);
      node.className='pin'+(call?' call '+call.status:station?' station':'');
      node.style.setProperty('--accent',station?.problem?'#ffb070':crews[crew].colour);
      node.dataset.do=call?'call':station?'serial':'inspect';node.dataset.id=call?.id||station?.n||i;
      node.innerHTML=station?(station.problem?'!':station.n):call?callNumber(call):icon(crews[crew].icon);
      $('pins').append(node);markers.push({...item,node});
      if(call?.trip){
        const unit=document.createElement('span');
        unit.className='travelling';unit.style.setProperty('--accent',crews[crew].colour);
        unit.innerHTML=icon(call.trip.air?'air':'truck');moving.set(call.id,unit);$('pins').append(unit);
      }
    }
  }
  for(const {node,call,station} of markers)node.classList.toggle('selected',!!(call&&call.id===selected||station&&station.n===serial));
  position();
}
function callNumber(c){return c.serial||(state.game?.program&&c.manual?'+':c.id)}
function soundIcon(){
  for(const b of document.querySelectorAll('[data-do=sound]')){
    b.innerHTML=icon(audio.enabled()?'audio':'mute')+(b.id?'':'Sound '+(audio.enabled()?'on':'off'));
    b.title=audio.enabled()?'Mute sound':'Enable sound';b.setAttribute('aria-pressed',String(audio.enabled()));
  }
}
function header(){
  const g=state.game,host=director(),on=!!room,live=link==='live';
  body.classList.toggle('building',editable()&&!g);
  body.classList.toggle('town',town());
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
  $('run').querySelector('span').textContent=town()&&narrow.matches?'Run':'Run exercise';
  $('run').setAttribute('aria-label','Run exercise');
  $('planButton').hidden=!town()||!!g;
  $('versus').hidden=!town()||!!g;
  $('grid').hidden=!town()||flat;
  $('serialCount').textContent=plan.issue?'!':plan.rows.length;
  $('serialCount').classList.toggle('warn',!!plan.issue);
  $('city').disabled=false;
  $('undo').disabled=!state.canUndo;$('redo').disabled=!state.canRedo;
  $('connected').textContent=net.routes.size+' / '+net.targets.length;
  $('population').textContent=num(net.population);
}
function sync(next) {
  if(!room && next.game)next={...next,game:structuredClone(next.game)};
  const previousCrew=assignment(),hadEdits=editable();
  const prev=state,old=prev.game,newGame=next.game;
  const switched=next.city.theme!==prev.city.theme;
  const changed=next.city.cells!==prev.city.cells||next.city.mods!==prev.city.mods||switched;
  const preparedChange=JSON.stringify(prev.city.defences)!==JSON.stringify(next.city.defences);
  const planChanged=changed||JSON.stringify(prev.city.plan)!==JSON.stringify(next.city.plan);
  const savedChange=planChanged||preparedChange||prev.city.name!==next.city.name||
    String(prev.city.course)!==String(next.city.course)||String(prev.city.crossing)!==String(next.city.crossing);
  const transition=old?.phase!==newGame?.phase;
  state=next;
  if(assignment()!==previousCrew){
    selected=null;
    toast(assignment()?'Your team · '+crews[assignment()].name:'You can dispatch all crews');
    if(!newGame)showHelp();
  }
  if(prev.city.cells!==next.city.cells)net=network(next.city.cells);
  if(planChanged)plan=programme(next.city,net);
  if(director() && savedChange){
    if(!save('draft',next.city))toast('Device storage is full. Export a copy from the city menu.',true);
    else save('plannerSeen',true);
  }
  if(switched){
    serial=0;planOpen=wide.matches;makeTools();selectTool('');
    setup={mode:town()?'plan':'joint',duration:90};
  }
  if(!director()&&hadEdits!==editable()&&!newGame){
    selectTool('');toast(editable()?'The director made you a co-planner.':'Your role is now player.');
  }
  if((picking||modal.open&&['serial','building'].includes(sheet))&&(newGame||!editable()||editRev!==state.rev)){
    if(picking){picking=false;selectTool('')}
    if(['serial','building'].includes(sheet))modal.close();
    if(!newGame)toast('The shared plan changed. Check the latest layout.',true);
  }
  if(room&&director()&&!transition&&prev.people.some(p=>p.id==='director')&&!(sheet==='room'&&modal.open)){
    const arrived=next.people.find(p=>!p.host&&!prev.people.some(a=>a.id===p.id));
    const gone=prev.people.find(p=>!p.host&&!next.people.some(a=>a.id===p.id));
    if(arrived)toast(arrived.name+' joined · '+(next.people.length-1)+'/5 players');
    else if(gone)toast(gone.name+' left the table.');
  }
  if(changed||preparedChange||prev.city.name!==next.city.name||!scene.cells)scene.setCity(next.city);
  if(switched)viewButtons();
  if(serial>plan.rows.length)serial=0;
  if(transition){
    if(!old || !newGame || old.phase==='ended'){
      if(newGame&&sheet!=='room')modal.close();
      serial=0;selected=null;focus=-1;selectTool('');$('director').classList.remove('compact');
    }
    if(newGame?.phase==='ended'){cancelEvent();audio.cue('end');summary()}
    if(newGame?.phase==='paused')toast('Exercise paused');
    if(newGame?.phase==='live'&&old?.phase==='paused')toast('Exercise resumed');
    if(newGame?.phase!=='ended'&&sheet==='summary')modal.close();
    scene.dirty=true;
  }
  if(newGame && old && !transition&&!boardGame()){
    if(newGame.calls.some((c,i)=>c.status==='arrived'&&old.calls[i]?.status!=='arrived'))audio.cue('open');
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
  // The exercises share one HUD. Clear the previous controls first.
  const games=old?.mode==='crossing'?[crossing,flags]:[flags,crossing];
  for(const game of games)game.onChange(old,prev,savedChange);
  header();panel(true);renderPlan();renderPins();
  if(transition||savedChange&&preparing(tool))showHelp();
  if(sheet==='room'&&modal.open)roster();
  if((changed||preparedChange)&&focus>=0&&!newGame)inspect(focus);
  const briefingChanged=savedChange||JSON.stringify(prev.people)!==JSON.stringify(next.people);
  if(briefingChanged&&modal.open&&sheet==='brief')showBrief();
  if(briefingChanged&&modal.open&&sheet==='setup')setupScreen();
}
function display(which,title,contents){
  sheet=which;
  modal.dataset.sheet=which;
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
  const previous=previousCity();
  display('cities',state.city.name,`
  ${editor?`<div class="row">${nameField()}${button('rename','Rename','','outline','style="align-self:end;flex:none"')}</div>
  <div class="row">${button('save','Save city','save')}${button('load','My cities','city')}</div>
  <div class="row">${button('export','Export','export')}${button('import','Import','import')}</div>
  <p>Edits save here automatically. Save a named copy to keep different layouts on this device.</p>
  ${previous?button('previous','Previous city · '+esc(previous.name),'undo','slot'):''}
  ${[['Training towns',[4,7,5,6]],['Other cities',[0,1,2,3]]].map(([title,ids])=>`<hr><h3>${title}</h3><div class="stack">${ids.map(i=>button('preset',`<span>${presets[i][0]}<small>${presets[i][1]}</small></span>${icon('right')}`,['city','tree','water','table','city','grid','flag','bridge'][i],'slot','data-id="'+i+'"')).join('')}</div>`).join('')}`:'<p>Only the director can switch cities between exercises.</p>'}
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
  display('library','My cities',`<div class="stack">${cities.length?cities.map((c,i)=>`<div class="row">${button('saved',`<span>${esc(c.name)}<small>${c.plan?c.plan.length+' exercise serials':num(network(c.cells).population)+' residents'}</small></span>`,'city','slot','data-id="'+i+'"')}${mini('delete','close','Remove saved city','data-id="'+i+'"')}</div>`).join(''):'<p>Save a city from the city menu to keep a copy here.</p>'}</div>${button('cities','City menu')}`);
}
function useCity(city){
  if(!city)return;
  confirmBox('Open '+city.name+'?','This replaces the layout on the table. Undo will bring the current city back. Saved copies stay on this device.','Open city',()=>{
    serial=0;planOpen=wide.matches;selectTool('');send({type:'load',city});
    if(flat&&city.theme==='town')scene.gridView();
    else{scene.overhead=false;scene.home();scene.setTool('')}
    viewButtons();
  });
}
function report(){
  const c=state.city.cells;
  display('report','City report',`<h3>${esc(state.city.name)}</h3><div class="result"><span><small>${town()?'Serials':'Residents'}</small><b>${town()?plan.rows.length:num(net.population)}</b></span><span><small>Connected sites</small><b>${net.routes.size} / ${net.targets.length}</b></span></div>
  <div class="stack">${Object.entries(crews).map(([k,a])=>{
    const reachable=[...net.routes.values()].filter(l=>l.some(v=>v.crew===k)).length;
    return `<div class="row"><i style="color:${a.colour}">${icon(a.icon)}</i><b>${a.name}</b><div class="spacer"></div>${[...c].filter(t=>t===k).length} ${nameOf(k)}<small> · ${reachable} sites</small></div>`;
  }).join('')}</div><p class="note">${town()?plan.issue||'All serials have a route and a feasible arrival time.':readiness(state.city,net)}</p>
  ${town()?'<p>'+[...c].filter(k=>k==='b'||k==='B').length+' bridge tiles · '+(state.city.defences?.length||0)+' / 3 Crossing defences</p>':''}
  <p>Exercise sites need a road to a crew building. Diagonal contact does not connect a road.</p>
  ${net.targets.some(i=>!net.routes.has(i))?button('find','Show disconnected site','pin'):''}
  ${button('dismiss','Return to map','','primary')}`);
}
function help(){
  if(boardGame())return boardGame().explain();
  display('help','How to play',`
    ${town()?`<h3>Design the training town</h3>
    <p>Tap a tool and place blocks. Connect them by road to EXCON for engineers, an aid post for medics or a motor pool for logistics. Find those under More. Tap the tool again to put it away.</p>
    <p>Drag Water to carve a canal. Tap Bridge and then the water to span it, or drag a road across. Clear a bridge to leave water. Paint Meadow to restore land.</p>
    <p>Select a block to change its height or entrance. Select a street and tap settings to close it for the exercise, preview changes to travel times or add a covered walkway between opposite blocks.</p>
    <h3>Crossing</h3><p>One runner visits two checkpoints and the exit while the defender places temporary tiles. Choose a role or invite a friend.</p>
    <p>In Defence, tap a street dot to place Gate, Freeze or Slow. Tap a new dot to move it. Each piece works once per round and gives the runner two extra seconds. Press Play to choose sides. Open Selat Quay for a prepared example.</p>
    <h3>Flag control</h3><p>Set two starts and three flags on connected streets. Choose a side to play against AI or invite other players. Move a section, tank and drone around your town.</p>
    <h3>Plan the exercise</h3><p>Open Exercise plan. Each serial is one scheduled task. Use Add serial to select the activity, site and report deadline. Choose Same time to practise coordinating two teams.</p>
    <h3>Rehearse together</h3><p>Invite up to five players. Let a player help edit by switching on Plan in the team list. Each base has one vehicle. Dispatch it, wait for arrival, then report before the deadline. Late reports tie up vehicles.</p>
    <h3>Explore</h3><p>Drag to rotate, pinch or scroll to zoom. In Grid, drag to pan. In Street, drag to look and walk with the pad or WASD. The exercise town and all timings are fictional.</p>`:`
    <h3>Build your city</h3><p>Choose a tool and tap land. Drag to paint roads, forests or water. Roads become bridges over water. Select the tool again to put it away.</p>
    <h3>Explore the table</h3><p>Drag to rotate, pinch or scroll to zoom. Slide two fingers or right-drag to pan. In Street view, drag to look and move with the pad or WASD.</p>
    <h3>Direct a relief exercise</h3><p>Invite up to five players before starting. Place an HQ, hospital or depot on a road leading to homes, towers or a port. Choose waves or add calls yourself.</p>
    <h3>Work together</h3><p>Pick a numbered call and dispatch a crew before time runs out. Each facility sends one vehicle at a time. Returning crews need time, too. Your team has two shared airlifts for tight deadlines.</p>
    <p class="note">Earn 100 points per response plus speed and streak bonuses. An airlift costs 25 points. A missed call breaks the streak.</p>`}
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
  flags.returnToSetup=false;crossing.returnToSetup=false;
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
    if(crossing.active){
      const role=state.game.seats.indexOf(p.id);
      return '<div class="row">'+icon(role===0?'runner':role===1?'shield':'follow')+'<b>'+esc(p.name)+'</b><small>'+
        (role===0?'Runner':role===1?'Defender':'Observer')+'</small></div>';
    }
    if(flags.active){
      const a=state.game.units.filter(u=>driver(state.game.seats,u.id)===p.id);
      return '<div class="row">'+icon(a.length?teams[team(a[0].id)].icon:'follow')+'<b>'+esc(p.name)+'</b><small>'+
        (a.length?teams[team(a[0].id)].call+' · '+(a.length===3?'All units':a.map(u=>pieces[kind(u.id)].name).join(' + ')):'Observer')+'</small></div>';
    }
    if((flags.returnToSetup||crossing.returnToSetup)&&!state.game){
      return '<div class="row">'+icon(p.host?'flag':'people')+'<b>'+esc(p.name)+'</b><small>'+(p.host?'Director':'Player')+'</small></div>';
    }
    const select=director()&&!p.host;
    const role=p.host?'Director':p.crew?crews[p.crew].name:'All crews';
    const control=select?`<select aria-label="Crew for ${esc(p.name)}" data-seat="${p.id}"><option value="">All crews</option>${Object.entries(crews).map(([k,c])=>`<option value="${k}" ${p.crew===k?'selected':''}>${c.name}</option>`).join('')}</select>`:
      `<small>${p.id===room.id?'You · ':''}${role}</small>`;
    const permit=select&&!state.game?button('permit','Plan','', 'permit',`aria-pressed="${p.planner}" aria-label="Let ${esc(p.name)} plan" data-id="${p.id}"`):'';
    const confirmed=town()&&!state.game&&p.reviewed?'<small class="confirmed">✓ Briefed</small>':'';
    return `<div class="row">${icon(p.host?'flag':'people')}<b>${esc(p.name)}${p.planner&&!select?'<small> · Planner</small>':''}${confirmed}</b>${permit}${control}</div>`;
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
    <p>${crossing.active?'One runner and one defender play. Pause to change roles.':
      crossing.returnToSetup?'Choose a runner and a defender after your friend joins. Everyone else can watch.':
      flags.active?'Unassigned units go to a teammate. The director can pause to change teams.':
      flags.returnToSetup?'Return to Flag control to choose teams. Keep this tab open while hosting.':
      director()?'Assign roles in Crossing or Flag control. Crew assignments apply to drills. Enable Plan to share editing. Keep this tab open.':'The director starts the exercise and can give you planning access.'}</p>
    <div class="row">${button('leave',director()?'Close room':'Leave room','','danger')}${crossing.returnToSetup&&!state.game?button('crossing','Choose roles','','primary'):flags.returnToSetup&&!state.game?button('versus','Choose teams','','primary'):button('dismiss',boardGame()?'Back to round':'Back to city')}</div>`);
  const qr=inviteQR(inviteURL(room.code));qr.setAttribute('aria-label','Scan to join this exercise');
  $('qr').insertAdjacentHTML('afterend',`<div class="stack"><b class="roomCode">${room.code}</b><p>Scan or enter this code in Join room.</p></div>`);
  $('qr').replaceWith(qr);roster();
}

function viewButtons(){
  $('grid').setAttribute('aria-pressed',String(!!scene.overhead&&!scene.walk));
  $('table').setAttribute('aria-pressed',String(!scene.walk&&!scene.overhead));
  $('street').setAttribute('aria-pressed',String(scene.walk));
}
function renderPlan(){
  const visible=town()&&!state.game&&!scene.walk&&!picking&&planOpen;
  body.classList.toggle('picking',picking);
  const p=$('planner');
  $('planButton').setAttribute('aria-expanded',String(visible));
  p.hidden=!visible;body.classList.toggle('planning',visible);
  const route=visible&&!tool?plan.rows[serial-1]:null;
  const key=route?.best&&!route.problem?[route.n,route.crew,...route.best.route].join(':'):'';
  if(key!==lastRoute){scene.route(key?route.best.route:null,key?crews[route.crew].colour:null);lastRoute=key}
  if(!visible)return;
  const id=[state.rev,serial,editable(),director(),state.city.name,plan.duration,plan.issue,JSON.stringify(state.city.plan),net.routes.size,net.targets.length].join('/');
  if(id===lastPlan)return;
  lastPlan=id;
  const scroll=p.querySelector('.serialList')?.scrollTop||0;
  p.innerHTML=planPanel(state.city,plan,serial,editable(),director(),net.routes.size,net.targets.length,!flat);
  const list=p.querySelector('.serialList');
  list.scrollTop=scroll;
  const picked=p.querySelector('.chosen');
  if(picked) {
    if(picked.offsetTop<list.scrollTop)list.scrollTop=picked.offsetTop;
    if(picked.offsetTop+picked.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=picked.offsetTop+picked.offsetHeight-list.clientHeight;
  }
}
function selectSerial(n,centre=false){
  const row=plan.rows[n-1];
  if(!row||state.game)return;
  planOpen=true;serial=serial===n&&!centre?0:n;
  selectTool('');
  if(centre)scene.centre(row.i);
  if(!wide.matches)promptLine();
}
function showBrief(){
  const player=director()?null:state.people.find(p=>p.id===room.id);
  const top=modal.open&&sheet==='brief'?modal.querySelector('.content').scrollTop:0;
  display('brief','Exercise briefing',briefing(state,plan,player));
  modal.querySelector('.content').scrollTop=top;
}
function download(data,name){
  const url=URL.createObjectURL(data),a=document.createElement('a');
  a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function newSerial(index=state.city.plan.length,i=-1){
  if(!editable()||!town()||state.game)return;
  if(index>=maxSerials)return toast('This plan already has ten serials.',true);
  const s=state.city.plan[index],crew=net.routes.get(i)?.[0]?.crew;
  const preferred=({y:'muster',j:'transport',c:'aid',v:'inspect',u:'comms',s:'relay'})[state.city.cells[i]];
  const task=preferred&&net.routes.get(i)?.some(v=>v.crew===tasks[preferred].crew)?preferred:
    Object.keys(tasks).find(k=>tasks[k].crew===crew||(!crew&&net.available.has(tasks[k].crew)))||'muster';
  editRev=state.rev;
  draft={index,...(s||{task,i,gap:index?15:0,window:30,level:1})};
  showDraft();
}
function proposed(){
  const {index,...data}=draft,entries=state.city.plan.slice();
  entries[index]=data;return entries;
}
function showDraft(){
  const crew=tasks[draft.task].crew;
  const choices=net.targets.filter(i=>targetOk(state.city.cells,net,i,crew));
  let problem='';
  if(!choices.length)problem='Connect a '+nameOf(crew)+' by road to at least one exercise site.';
  if(valid(draft.i)){
    if(!choices.includes(draft.i))choices.push(draft.i);
    problem=programme({...state.city,plan:proposed()},net).rows[draft.index].problem;
  }
  display('serial',draft.index<state.city.plan.length?'Edit serial':'Add serial',serialForm(state.city,draft,choices,problem));
}
function saveEntries(entries,n,rev=state.rev){
  if(!editable()||state.game)return;
  modal.close();serial=n;planOpen=true;selectTool('');
  send({type:'plan',plan:entries,rev});
}
function moveEntry(n,step) {
  if(!editable()||n<1||n>plan.rows.length||n+step<1||n+step>plan.rows.length)return;
  const entries=state.city.plan.slice(),a=n-1,b=n-1+step;
  // Keep each slot's start time when swapping the activities within it.
  const before=entries[a],after=entries[b];
  entries[a]={...after,gap:before.gap};entries[b]={...before,gap:after.gap};
  saveEntries(entries,n+step);
}
function pickSite(){
  modal.close();selectTool('');picking=true;scene.setTool('event');
  renderPlan();renderPins();showHelp();
}
function stopPick(){
  selectTool('');showDraft();
}
function setupScreen(){
  if(town()&&!state.game&&sheet!=='setup')setup.mode='plan';
  if(!town()&&setup.mode==='plan')setup.mode='joint';
  const planned=setup.mode==='plan',ready=planned?!plan.issue:net.routes.size>0;
  const detail=planned?(plan.issue||`${plan.rows.length} serials · ${clock(plan.duration)}. Dispatch the section, then confirm the task when it arrives.`):
    town()?(ready?'Crews will use connected training sites.':'Connect an exercise site to EXCON, an aid post or a motor pool.'):readiness(state.city,net);
  display('setup','Run exercise',`
    <div class="between"><span class="tag">${town()?'Military exercise':'Military relief exercise'}</span><small>${room?state.people.length-1+' / 5 players':'Solo rehearsal'}</small></div>
    ${town()?button('crossing','<span>Crossing<small>One runner, one defender. Reach the exit before time runs out.</small></span>'+icon('right'),'runner','slot versusChoice')+
      button('versus','<span>Flag control<small>Play a team game with six units and three flags.</small></span>'+icon('right'),'flag','slot'):''}
    <div class="stack" id="modes">${Object.entries(modes).filter(([k])=>town()||k!=='plan').map(([k,m])=>button('mode',`<span>${m.name}<small>${m.detail}</small></span>${icon('check')}`,({plan:'plan',joint:'people',surge:'time',custom:'flag'})[k],'choice',`data-mode="${k}" aria-pressed="${k===setup.mode}"`)).join('')}</div>
    ${planned?'':`<div class="label">Time limit<div class="seg">${durations.map(t=>button('duration',clock(t*1000),'','',`data-id="${t}" aria-pressed="${setup.duration===t}"`)).join('')}</div></div>`}
    <div class="note ${ready?'':'warn'}">${detail}</div>
    ${planned&&room&&!state.game?reviews(state.people):''}
    ${!room?'<p>Rehearse solo or invite the team before you start.</p>':''}
    <div class="row">${!room?button('room','Invite','invite'):''}${ready?button('start',planned?'Start plan':'Start drill','play','primary'):button('dismiss','Keep building','hammer','primary')}</div>`);
}
function chooseEvent(){
  if(!director()||!state.game)return;
  display('event','Add a call',`<p>Pick an extra task, then tap a connected site. Extra calls complete on arrival.</p>
    <div class="stack">${Object.entries(crews).map(([key,c])=>button('crew',`<span>${c.job}<small>${net.available.has(key)?c.name+' · '+nameOf(key):'Connect a '+nameOf(key)+' first'}</small></span>${icon('right')}`,c.icon,'slot',`data-crew="${key}" ${net.available.has(key)?'':'disabled'}`)).join('')}</div>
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
  if(boardGame())return boardGame().summary();
  const total=g.calls.length,done=served(g);
  const jobs=new Map();
  for(const c of g.calls)if(c.trip){
    const job=jobs.get(c.trip.name)||{count:0,points:0};
    if(c.status==='done'){job.count++;job.points+=c.points}
    jobs.set(c.trip.name,job);
  }
  display('summary','Exercise debrief',`<div class="between"><b>${modes[g.mode].name}</b><small>${esc(g.reason)} · ${clock(g.ms)}</small></div>
    <div class="result"><span><small>${g.program?'Serials reported':'Calls resolved'}</small><b>${g.program?g.calls.filter(c=>c.report).length:done} / ${g.program?.length||total}</b></span><span><small>Team points</small><b>${num(score(g))}</b></span></div>
    ${g.program?afterAction(g):`<p>${total===0?'No calls issued. Use Add call to create your own incidents.':done===total?'All calls resolved. The team made every deadline.':(total-done)+' calls missed. Try a shorter road or a second crew building.'}</p>`}
    <div class="members">${[...jobs].sort((a,b)=>b[1].points-a[1].points).map(([name,j])=>`<div class="row"><b>${esc(name)}</b><small>${j.count} resolved</small>${j.points} pts</div>`).join('')}</div>
    ${director()?`<div class="row">${button('edit','Edit city','hammer')}${button('again','Run again','play','primary')}</div>`:'<p>Waiting for the director to set up the next exercise.</p>'}`);
}
function panel(force=false) {
  const g=state.game,p=$('director');
  if(boardGame()){p.hidden=true;boardGame().panel(ms());return}
  p.hidden=!g;
  if(!g){lastPanel='';p.replaceChildren();return}
  const calls=g.calls.filter(pending);
  const team=assignment();
  const actionable=c=>(!c.trip||c.status==='arrived')&&(!team||team===c.crew);
  if(!calls.some(c=>c.id===selected&&actionable(c))) {
    const next=calls.find(actionable)?.id||calls.find(c=>c.id===selected)?.id||calls[0]?.id||null;
    if(selected!==next){selected=next;renderPins()}
  }
  const active=calls.find(c=>c.id===selected),t=ms(),end=g.phase==='ended',paused=g.phase==='paused';
  const k=[g.phase,g.next,selected,g.calls.map(c=>c.status).join('.'),director(),g.mode].join('-');
  if(k!==lastPanel||force) {
    lastPanel=k;
    const who=director()?'Director':team?crews[team].name:'Player';
    p.innerHTML=`<div class="between headline"><div><span class="tag">${who} · ${paused?'Paused':end?'Complete':g.program?'Serial '+g.next+' / '+g.program.length:g.mode==='custom'?'Live':'Wave '+Math.min(3,1+Math.floor(3*t/g.duration))+' / 3'}</span>
      <h3>${paused?'Paused':end?'Complete':team?crews[team].name:modes[g.mode].name}</h3></div>
      <b id="timer" class="${paused?'frozen':''}"></b>${mini('compact','down','Expand or collapse controls','id="compact"')}</div>
      <div class="meter"><i id="remaining"></i></div>
      <div id="tally"><span><small>${g.program?'Reported':'Resolved'}</small><b>${g.program?g.calls.filter(c=>c.report).length:served(g)}/${g.program?.length||g.calls.length}</b></span><span><small>Points</small><b>${num(score(g))}</b></span><span><small>${g.program?'Missed':'Airlifts'}</small><b>${g.program?g.calls.filter(c=>c.status==='missed').length:g.air}</b></span></div>
      <h3 class="sectionTitle">${end?'Results':g.program?'Active tasks':'Live calls'}</h3>
      ${end?button('debrief','View debrief','flag','primary'):''}
      <div id="calls">${calls.map(c=>{
        const crew=crews[c.crew];
        return button('call',`<span class="num">${callNumber(c)}</span><span>${job(c)}<small>${siteLabel(c)} · ${c.status==='arrived'?'Awaiting report':c.trip?esc(c.trip.name)+' en route':crew.name}</small></span><time id="due${c.id}"></time>`,'','callTab',`aria-pressed="${c.id===selected}" data-id="${c.id}" style="--accent:${c.trip?'var(--mint)':crew.colour}"`)
      }).join('')}</div>
      <div id="dispatch"></div>
      ${g.program&&!end&&g.program[g.next]?`<div class="nextTask">Up next · ${clock(g.program[g.next].at)}<b>${describe(g.program[g.next])}</b></div>`:''}
      <div id="feed"><div class="tag">Exercise log</div>${g.calls.slice().reverse().slice(0,6).map(c=>`<div><b>${describe(c)}</b> · <span class="${c.status==='done'?'good':c.status==='missed'?'bad':''}">${c.status==='done'?esc(c.report?.name||c.trip.name)+' +'+c.points:c.status==='missed'?'Missed':c.status==='arrived'?'Arrived':c.trip?esc(c.trip.name)+' sent':'New call'}</span></div>`).join('')||'Waiting for the first call.'}</div>
      ${!director()?'':end?`<div class="row" id="admin">${button('edit','Edit city')}${button('again','Run again','','primary')}</div>`:`<div class="row" id="admin">${button('event','Add call','plus','outline')}${mini(paused?'resume':'pause',paused?'play':'pause',paused?'Resume':'Pause')}${mini('end','end','End exercise')}</div>`}`;
    const b=p.querySelector('.callTab[aria-pressed=true]');
    if(b&&b.parentNode.scrollWidth>b.parentNode.clientWidth)b.parentNode.scrollLeft=b.offsetLeft-b.parentNode.offsetLeft;
  }
  $('timer').textContent=clock(g.duration-t);
  $('remaining').style.width=(100-100*t/g.duration)+'%';
  for(const c of calls)$('due'+c.id).textContent=clock((c.status==='sent'?c.trip.arrive+accessTime(c):c.due)-t);
  dispatch(g,active,t);
}

function dispatch(g,c,t) {
  if(g.phase==='ended')return;
  let html='';
  if(c&&c.status!=='sent'&&g.phase==='live'&&assignment()&&assignment()!==c.crew){
    html=`<div class="waiting"><b>${crews[c.crew].name} needed</b>Waiting for a call for your crew.</div>`;
  }else if(c?.status==='arrived'&&g.phase==='live'){
    html=button('checkIn',tasks[c.task].report,'check','primary','data-id="'+c.id+'"');
  }else if(!c||c.trip||g.phase==='paused') {
    const next=g.schedule[g.next];
    const title=g.phase==='paused'?'Clock paused':c?.trip?(c.level>1&&t>=c.trip.arrive?'Going up to level '+c.level:'Crew en route'):next!=null?(g.program?'Next serial in ':'Next call in ')+clock(next-t):'Ready for a call';
    const detail=g.phase==='paused'?(director()?'Add calls or resume when ready.':'Waiting for the director to resume.'):
      c?.trip?esc(c.trip.name)+' sent '+crews[c.crew].name.toLowerCase()+' to '+address(c.i)+(c.task?'. Report on arrival.':''):
      g.program?.[g.next]?describe(g.program[g.next]):next!=null?'Prepare to dispatch the next crew.':director()?'Choose Add call, then tap a site.':'The director will place a call on the map.';
    html=`<div class="waiting"><b>${title}</b>${detail}</div>`;
  }else{
    const o=options(g,net,c,t);
    const go=(air,error,time)=>button('dispatch',`<span>${icon(air?'air':'truck')}${air?'Airlift':'Dispatch'}</span><small>${error||Math.ceil(time/1000)+'s · '+(air?'−25 pts':crews[c.crew].name)}</small>`,'',air?'outline':'primary',`data-id="${c.id}" data-air="${air}" ${error?'disabled':''}`);
    html=`<div class="row">${go(false,o.roadError,o.roadTime+accessTime(c))}${g.program?'':go(true,o.airError,o.airTime)}</div>`;
  }
  if($('dispatch').dataset.last!==html){$('dispatch').innerHTML=html;$('dispatch').dataset.last=html}
}
function action(b){
  const {do:cmd,id,crew,air,mode}=b.dataset;
  if(cmd==='versus'||cmd==='crossing'||cmd==='dismiss'&&sheet==='room'){
    flags.returnToSetup=false;crossing.returnToSetup=false;
  }
  if(crossing.button(cmd,+id)||flags.button(cmd,+id))return;
  switch(cmd) {
    case 'cities': cities();break;
    case 'defendCity':
      if(!town()||state.game||!editable())break;
      modal.close();if(!wide.matches)planOpen=false;
      selectTool('defence:'+(b.dataset.effect||firstPiece(state.city)));break;
    case 'prepare':
      if(town()&&!state.game&&editable())selectTool('defence:'+b.dataset.effect);
      break;
    case 'build':selectTool('');break;
    case 'previous':useCity(previousCity());break;
    case 'plan':{
      if(!town()||state.game)break;
      planOpen=!planOpen;serial=0;selectTool('');
      if(planOpen&&!wide.matches)promptLine();
      break;
    }
    case 'brief':showBrief();break;
    case 'serial':selectSerial(+id);break;
    case 'walkSite':{
      const site=plan.rows[+id-1];if(!site||flat)break;
      serial=site.n;selectTool('');scene.street(true,site.i);break;
    }
    case 'locate':selectSerial(+id,true);break;
    case 'earlier':case 'later':moveEntry(+id,cmd==='earlier'?-1:1);break;
    case 'addSerial':newSerial();break;
    case 'changeSerial':newSerial(+id-1);break;
    case 'here':newSerial(state.city.plan.length,focus);break;
    case 'pickSite':pickSite();break;
    case 'stopPick':stopPick();break;
    case 'keepSerial':if(valid(draft.i))saveEntries(proposed(),draft.index+1,editRev);break;
    case 'deleteSerial':saveEntries(state.city.plan.filter((_,n)=>n!==draft.index),0,editRev);break;
    case 'building':
      editRev=state.rev;display('building',nameOf(state.city.cells[focus]),buildingForm(state.city,focus));break;
    case 'keepBlock':{
      const turn=+$('turn').value,floors=Number($('floors')?.value||0);
      modal.close();send({type:'customise',rev:editRev,i:focus,turn,floors});break;
    }
    case 'keepStreet':{
      const closed=$('access').value==='1',span=Number($('span')?.value||0);
      modal.close();send({type:'street',rev:editRev,i:focus,closed,span});break;
    }
    case 'permit':send({type:'permit',id,planner:b.getAttribute('aria-pressed')!=='true'});break;
    case 'ackBrief':send({type:'review',rev:state.rev,crew:assignment()});break;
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
      download(new Blob([JSON.stringify(city)],{type:'application/json'}),city.name+'.sims.json');break;
    }
    case 'sheet':{
      const {city,game}=state,review=sheet==='summary'&&game?.program;
      const picture=exerciseSheet(city,plan,review?game:null);
      picture.toBlob(blob=>{
        if(blob)download(blob,city.name+(review?' - review':' - plan')+'.png');
        else warning('Could not create sheet. Please try again.');
        picture.width=picture.height=1;
      });break;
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
    case 'reset':if(scene.overhead)scene.gridView();else scene.home();break;
    case 'north':scene.orbit.clear();scene.az=0;scene.dirty=true;break;
    case 'street':case 'visit':{
      if(boardGame()){boardGame().follow();break}
      const plot=focus;if(inject)cancelEvent();selectTool('');scene.street(true,plot);break;
    }
    case 'grid':
      scene.gridView();viewButtons();showHelp();break;
    case 'table':{
      const restore=scene.walk&&!scene.overhead;
      if(scene.walk)scene.street(false);
      if(!restore){scene.overhead=false;scene.home();scene.setTool(scene.tool)}
      viewButtons();showHelp();break;
    }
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
    case 'setup':setup.mode=town()?'plan':'joint';setupScreen();break;
    case 'mode':case 'duration':{
      if(cmd==='mode'){setup.mode=mode;setupScreen();break}else setup.duration=+id;
      for(const el of b.parentNode.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el===b));
      break;
    }
    case 'start':case 'again':{
      if(cmd==='again')setup={mode:state.game.mode,duration:state.game.duration/1000};
      modal.close();selectTool('');send({type:'start',...setup});break;
    }
    case 'edit':case 'pause':case 'resume':modal.close();send({type:cmd});break;
    case 'end':if(boardGame())confirmBox('Stop this round?','Everyone will see the results. A stopped round has no winner.','Stop round',()=>send({type:'end'}));
      else confirmBox('End this exercise?','Open calls will count as missed. Everyone will see the debrief.','End drill',()=>send({type:'end'}));break;
    case 'event':chooseEvent();break;
    case 'crew':setEvent(crew);break;
    case 'site':if(inject||picking)place([+id]);break;
    case 'call':selectCall(+id);break;
    case 'dispatch':send({type:'dispatch',id:+id,air:air==='true'});break;
    case 'checkIn':send({type:'report',id:+id});break;
    case 'debrief':summary();break;
    case 'compact':$('director').classList.toggle('compact');break;
  }
}

function boot() {
  modal.addEventListener('change',e=>{
    if(crossing.change(e.target)||flags.change(e.target))return;
    if(sheet==='building'&&e.target.id==='access')$('impact').textContent=streetImpact(state.city,focus,e.target.value==='1');
    if(e.target.dataset.seat)send({type:'assign',id:e.target.dataset.seat,crew:e.target.value});
    if(sheet==='serial'){
      draft.task=$('activity').value;draft.gap=Number($('gap')?.value||0);
      draft.window=Number($('reportWindow').value);
      draft.level=draft.i===Number($('lot').value)?Number($('level')?.value||1):1;draft.i=Number($('lot').value);
      const field=e.target.id;showDraft();$(field)?.focus({preventScroll:true});
    }
  });
  for(const node of document.querySelectorAll('[data-icon]'))node.outerHTML=icon(node.dataset.icon);
  makeTools();header();soundIcon();
  scene=new Scene($('map'),{
    act:place,outside:()=>{if(!state.game&&!picking)selectTool('')},
    ok:i=>preparing(tool)?buildLayer.valid(tool,i):picking||inject?targetOk(state.city.cells,net,i,picking?tasks[draft.task].crew:inject):placed(state.city.cells[i],tool)!==state.city.cells[i],
    inset:()=>body.classList.contains('building')&&!scene?.walk?$('tools').offsetHeight+21:0,
    position,travel,units:(t,moved)=>boardGame()?.draw(t,moved),drive:(u,v,yaw)=>boardGame()?.drive(u,v,yaw),
    mode:on=>{
      body.classList.toggle('walk',on);$('stick').hidden=!on||!!boardGame();
      boardGame()?.view();
      viewButtons();showHelp();renderPlan();
    },
    flat:()=>{flat=true;$('view').hidden=true;toast('3D unavailable. Using a flat map.')},
    lost:value=>{$('loading').hidden=!value;$('loading').querySelector('b').textContent='Restoring 3D…';$('loading').querySelector('button').hidden=false}
  });
  wide.addEventListener('change',()=>{
    // A docked plan becomes a modal sheet on compact screens. Leave
    // the tools available if the user was building when the tablet turned.
    if(!wide.matches&&planOpen&&(!serial||tool)){
      planOpen=false;renderPlan();scene.resize();
    }
  });
  for(const query of [narrow,compact,small])query.addEventListener('change',()=>{
    makeTools();header();scene.resize();
    if(!scene.walk&&!inject&&!picking)selectTool(tool);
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
      if(!state.game&&editable())selectTool(tool===b.dataset.kind?'':b.dataset.kind);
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
    if(boardGame()?.keyboard(e)){e.preventDefault();return}
    if(e.key==='Escape'){
      if(scene.walk)scene.street(false);else if(inject)cancelEvent();else if(picking)stopPick();else selectTool('');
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
    }else{
      const url=new URL(location.href),play=url.searchParams.get('play');
      if(url.searchParams.get('town')==='quay'){
        url.searchParams.delete('town');history.replaceState(null,'',url);
        useCity(starter(7));return;
      }
      if(['crossing','flags','control'].includes(play)){
        if(!town())cities();
        else if(play==='control')flags.open(true);
        else crossing.open(true);
      }
    }
  });
}
try{boot()}catch(e){
  console.error(e);$('loading').hidden=false;$('loading').querySelector('b').textContent='The city could not open.';
  const retry=$('loading').querySelector('button');retry.hidden=false;retry.onclick=()=>location.reload();
}
