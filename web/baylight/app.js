import {linkGames,Session,stored,validCode,newCode,copy,shareInvite} from '../js/session.js';
import {inviteQR} from '../skyport/invite.js';
import {deployment} from './deploy.js';
import {PROTOCOL,STEP,LAST,names,hands,state,denied,dispatch,step,cpu,replay,teamName} from './game.js';
import {isShow,firstLane,dockName,brief,gusts,showWaves} from './festival.js';
import {arena} from './arena.js';
import {maps,isMap,defaultMap} from './maps.js';
import {initialMap} from './boot.js';
import {initUI,showRules,roundTools,el,txt,show,icon,label,pressed,chime,notice} from './ui.js';
import {hand,teamList,overview,lobby,scoreboard,feed,showHighlights,outcome,compare,stamp,describeEvent} from './display.js';

const compactRoster=matchMedia('(max-width:840px) and (orientation:portrait),(max-height:650px)');
const touch=matchMedia('(pointer: coarse)');
const watch=location.pathname.startsWith('/c3/');
const params=new URLSearchParams(location.search);
const native=params.get('app')==='ios';
const initialCode=(params.get('room')||'').toUpperCase();
let map=initialMap;
function mapLink(path,code){
  const url=new URL(path,document.baseURI);
  if(code)url.searchParams.set('room',code);
  if(map!==defaultMap||!code)url.searchParams.set('map',map);
  return url.href;
}
const pilotURL=code=>mapLink('baylight.html',code);
const boardURL=code=>mapLink('/c3/baylight',code);
const lesson=[
  'Send units to turn two beacons amber.',
  'Build towers to keep two beacons blue.'
];
const sections=['intro','waiting','controls','watching','result','playback','participants','checks','feed','stopDemo','recover'];
let game=state(map),phase='setup',snapshot,session,me,solo=false,team=0,focus=firstLane(map),seq=0,pending=false;
let code=validCode(initialCode)?initialCode:'',simTimer,practiceVisibility,requested,alarm,focusTimer;
let practicePaused=false;
let observed=0,lastStart=0,lastCount=0,lastView='',panelPhase='',recap;
let strip,record;
initUI();
const fitControls=roundTools();
document.body.classList.toggle('watch',watch);
if(watch)document.title='Baylight · Skyport C3';
show('brand',watch);show('modes',watch);show('screen',watch);show('back',!watch);show('title',!watch);

el('nickname').value=stored.get('baylight.alias');
const draw=arena(el('field'),choose,send);
const deploy=deployment(draw,play);
draw.place=deploy.place;
const mission=()=>isShow(game)?brief[team]:lesson[team];
const mapChoices=[...document.querySelectorAll('#mapPicker [data-map]')];
// A star means a win on this map, on this side, at this difficulty.
// No room identity or player name is kept in persistent storage.
const levels=[...el('difficulty').querySelectorAll('button')];
const levelKey='skyport.baylight.level';
const starKey=level=>'skyport.baylight.win.'+map+'.'+team+'.'+level;
let difficulty='normal';
const wins=new Set();
try{
  const saved=localStorage.getItem(levelKey);
  if(levels.some(b=>b.dataset.level===saved))difficulty=saved;
}catch{}
function updateLevels(){
  for(const button of levels){
    const {level}=button.dataset,key=starKey(level);
    try{if(localStorage.getItem(key)==='1')wins.add(key)}catch{}
    const won=wins.has(key);
    button.classList.toggle('won',won);
    button.setAttribute('aria-pressed',String(difficulty===level));
    button.setAttribute('aria-label',button.textContent+(won?' · Won as '+teamName(game,team)+' on '+maps[map].name:''));
  }
}
for(const button of levels)button.onclick=()=>{
  difficulty=button.dataset.level;
  try{localStorage.setItem(levelKey,difficulty)}catch{}
  updateLevels();
};
function deviceHints(){
  el('motion').setAttribute('aria-label',maps[map].action+(touch.matches?'. Pinch to zoom.':'. Scroll to zoom.'));
  el('walkPad').setAttribute('aria-label',touch.matches?'Drag to walk.':'Drag to walk or use the arrow keys.');
}
touch.addEventListener('change',deviceHints);
function canChooseMap(){
  return phase==='setup'&&!code||phase==='lobby'&&(session?.host||!snapshot?.hosted&&me&&me.id===snapshot.captain);
}
let previousTitle='',previousWeather;
function mapTitle(){
  const enabled=!!canChooseMap();
  const weather=game.lanes[0].gusts||gusts;
  const key=map+'/'+enabled;
  if(previousTitle===key&&previousWeather===weather)return;
  previousTitle=key;previousWeather=weather;
  const festival=map==='marina';
  if(document.body.dataset.map!==map){
    document.body.dataset.map=map;
    showRules(festival);
    txt('modeTitle',festival?'Last Light':'Choose a side');
    txt('modeTag',festival?'1 route · 72 s':'Tower defence');
    txt('mission',mission());
    txt(el('attack').querySelector('span'),teamName(game,0));
    txt(el('defend').querySelector('span'),teamName(game,1));
    txt(document.querySelector('.points.atk span'),teamName(game,0));
    txt(document.querySelector('.points.def span'),festival?'Stage':'Defence');
    txt(document.querySelector('.points.atk small'),festival?'dimmed':'flipped');
    txt(document.querySelector('.points.def small'),festival?'lit':'held');
    for(const i of [0,1])txt(el('banks').children[i].querySelector('span'),teamName(game,i));
    if(phase==='setup')updateLevels();
  }
  // A rematch can have new weather even if the map has not changed.
  el('elapsed').style.backgroundImage=festival?weather.map(([a,b])=>
    'linear-gradient(to right,transparent '+100*a/LAST+'%,#ffc170 '+100*a/LAST+'% '+100*b/LAST+'%,transparent '+100*b/LAST+'%)').join(','):'';
  el('stage').setAttribute('aria-label',maps[map].name+', shared 3D map');
  deviceHints();
  const button=el('mapTitle');
  button.disabled=!enabled;
  button.title=enabled?'Change map':'Room map';
  button.setAttribute('aria-label',(enabled?'Change map, ':'Room map, ')+maps[map].name);
  txt('mapName',maps[map].name);txt('mapRegion',festival?'Last Light':maps[map].region);
  if(!enabled&&el('mapPicker').open)el('mapPicker').close();
}
el('mapTitle').onclick=()=>{
  if(!canChooseMap())return;
  for(const b of mapChoices)b.setAttribute('aria-pressed',String(b.dataset.map===map));
  show('mapNote',phase==='lobby'&&!!(snapshot?.players.length||snapshot?.marks?.length));
  el('mapPicker').showModal();
};
for(const b of mapChoices)b.onclick=()=>{
  el('mapPicker').close();
  const selected=b.dataset.map;
  if(!canChooseMap()||selected===map)return;
  if(phase==='lobby')send('map',{map:selected});
  else{map=selected;focus=firstLane(map);game=state(map);urlRoom('');render()}
  stored.set('baylight.map',selected);
};
el('roster').addEventListener('click',event=>{
  const button=event.target.closest('.follow');
  if(button)draw.follow(button.dataset.id);
});
function choose(lane){
  if(!game.lanes[lane])return;
  if(focus!==lane)chime('select');
  focus=lane;render();
  clearTimeout(focusTimer);
  if(!recap&&me&&phase==='playing'&&!solo){
    focusTimer=setTimeout(()=>{
      if(phase==='playing'&&session?.connected&&!recap&&me?.focus!==focus)
        session.send({type:'focus',heat:snapshot.heat,lane:focus});
    },200);
  }
}
function chooseTeam(t){
  team=t;
  pressed('attack',!t);pressed('defend',!!t);
  txt('mission',mission());
  if(phase==='setup'){updateLevels();render()}
}
function urlRoom(value){
  code=value;
  const next=new URL(location.href);
  if(code)next.searchParams.set('room',code);else next.searchParams.delete('room');
  if(map!==defaultMap||next.searchParams.has('map'))next.searchParams.set('map',map);
  if(location.href!==next.href)history.replaceState(null,'',next.href);
  txt('code',code);
  show('room',!!code&&(watch||phase!=='setup'));
  el('openBoard').href=el('watchLink').href=boardURL(code);
  if(!code)return;
  const link=pilotURL(code);
  el('url').value=link;
  txt('shareCode',code);txt('quickCode',code);
  document.querySelector('.joinLink').href=link;
  el('roleLink').href=watch?link:boardURL(code);
  txt('roleLink',watch?'Join as a player':'Watch on C3');
  show('change',watch);
  show('roleLink',true);
  for(const name of ['qr','quickQR']){
    const node=el(name);
    try{
      const q=inviteQR(link);q.setAttribute('aria-label','Scan to join Baylight '+code);
      node.replaceChildren(q);
    }catch{node.replaceChildren()}
  }
}
function clearSession(leave=true,seed){
  clearTimeout(focusTimer);clearInterval(simTimer);clearTimeout(requested);clearTimeout(alarm);
  stopReview();practiceVisibility=null;practicePaused=false;
  record?.clear();
  session?.stop(leave);session=null;
  snapshot=me=undefined;panelPhase='';observed=lastCount=lastStart=seq=0;
  pending=solo=false;show('room',false);show('connection',false);
  hidePop();notice('');
  projector(false);focus=firstLane(map);game=state(map,seed);
}
function setup(invite=''){
  clearSession();phase='setup';
  urlRoom(invite);
  chooseTeam(team);
  label('friends',code?'Join '+code:'Play together','people');
  el('friends').classList.toggle('primary',!!code);
  el('practice').classList.toggle('primary',!code);
  if(code)el('roomInput').value=code;
}
function linkState(status){
  strip?.online(status==='live');
  show('connection',!!status&&!solo);
  txt('connection',status==='live'?'Live':status==='connecting'?'Connecting':'Reconnecting…');
  el('connection').classList.toggle('retry',status!=='live');
  if(status==='retry'){pending=false;notice('Reconnecting to your room…')}
  if(status==='live'){notice('');draw.reconnected();if(watch)linkGames('baylight',code)}
}
function join(value,create=false){
  if(!validCode(value))return;
  clearSession(false);
  phase='connecting';urlRoom(value);
  el('nickname').value=el('nickname').value.trim();
  stored.set('baylight.alias',el('nickname').value);
  render();
  session=new Session({mode:'baylight',v:PROTOCOL,team,map,name:el('nickname').value,role:watch?'watch':'pilot',code,create,
    onLink:linkState,
    onState:(s,live)=>{
      if(live!==session)return;
      receive(s,live.id);
    },
    onError:(msg,fatal,other)=>{
      pending=false;clearTimeout(requested);
      if(!fatal){notice(msg);render();return}
      if(watch&&other==='race'){
        location.replace('/c3/?room='+value);return;
      }
      clearSession(false);
      phase='error';txt('error',msg);txt('retry','Reconnect');
      show('openBoard',!watch);show('another',true);
      label('another',watch?'Watch another room':'Back to teams');
      if(!watch&&other==='race'){
        txt('openBoard','Open Race');
        el('openBoard').href=new URL('./?mission=race&room='+value,document.baseURI).href;
      }
      if(!watch&&/name|letter|in use/i.test(msg))txt('retry','Change name');
      if(watch&&create)txt('retry','Create a new room');
      el('retry').onclick=()=>{
        if(watch&&create)return join(newCode(),true);
        if(!watch&&/name|letter|in use/i.test(msg))return openLobby(value);
        join(value);
      };
      render();
    }
  });
}
function send(type,extra={}){
  if(session?.send({type,heat:snapshot?.heat,...extra}))return true;
  notice('Waiting for the room to reconnect.');
  return false;
}
function localMatch(t){
  const seed=crypto.getRandomValues(new Uint16Array(1))[0];
  const selected=focus;
  clearSession(true,seed);focus=selected;solo=true;phase='countdown';urlRoom('');
  team=t;
  const start=performance.now()+3000;
  const first={id:'me',name:'You',online:true,ready:true,team,focus};
  const s={game,map,difficulty,players:[first],heat:1,startAt:start,phase,captain:'me',auto:[team!==0,team!==1],orders:[],demo:false};
  function run(){
    const now=performance.now();
    if(now>=s.startAt){
      s.phase='playing';
      const target=Math.floor((now-s.startAt)/STEP);
      while(game.winner===null&&game.tick<target){
        step(game);cpu(game,s.orders,1-team,seed,s.difficulty);
      }
      if(game.winner!==null){
        s.phase='results';clearInterval(simTimer);
        if(game.winner===team){
          const key=starKey(s.difficulty);
          wins.add(key);
          try{localStorage.setItem(key,'1')}catch{}
        }
      }
    }
    receive(s,'me');
  }
  // A call, the app switcher and reading the rules can overlap. Resume
  // only after all three clear. Multiplayer stays on the room clock.
  let hiddenAt;
  practiceVisibility=()=>{
    if(s.phase==='results')return;
    const hidden=document.hidden||el('rules').open||el('confirm').open;
    if(hidden&&hiddenAt===undefined){
      hiddenAt=performance.now();clearInterval(simTimer);practicePaused=true;render();
    }else if(!hidden&&hiddenAt!==undefined){
      s.startAt+=performance.now()-hiddenAt;
      lastStart=s.startAt;hiddenAt=undefined;practicePaused=false;
      simTimer=setInterval(run,STEP);run();
    }
  };
  simTimer=setInterval(run,STEP);run();practiceVisibility();
}
function host(){
  return solo||session?.host||!!me&&snapshot?.captain===me.id;
}
function play(slot,lane=focus,pad){
  if(!me||phase!=='playing'||recap||pending)return;
  if(!solo&&!session?.connected)return notice('Waiting for a connection.');
  const card=hands[me.team][slot];
  const why=denied(game,me.id,me.team,card,lane,pad);
  if(why){if(why!=='Recharging…')notice(why);return}
  notice('');clearTimeout(focusTimer);
  if(solo){
    dispatch(game,snapshot.orders,me.id,team,card,lane,pad);
    focus=lane;
    me.focus=focus;receive(snapshot,me.id);
  }else if(send('play',{seq:++seq,card,lane,pad})){
    focus=lane;
    pending=true;clearTimeout(requested);
    requested=setTimeout(()=>{pending=false;render()},1600);
    render();
  }
}
function recordRound(s,reset){
  if(!record)return;
  const series=record.record(s);
  strip.update(series,reset);
  if(recap){
    el('scrub').max=s.game.tick;el('scrub').min=series.first/STEP;
    label('exitReplay',series.final?'Results':'Go live','close');
    show('moment',series.final);
  }
}
function receive(s,id){
  if(!solo){
    const selected=isMap(s.map)?s.map:defaultMap;
    if(selected!==map){
      map=selected;focus=firstLane(map);urlRoom(code);
      if(snapshot)notice('Map changed to '+maps[map].name);
    }
  }
  const changed=!snapshot||s.heat!==snapshot.heat||s.startAt!==snapshot.startAt||s.map!==snapshot.map;
  if(recap&&(changed||s.phase!=='results'&&s.phase!=='playing'))stopReview();
  recordRound(s,changed);
  const previous=phase;
  snapshot=s;me=s.players.find(p=>p.id===id);
  if(me)team=me.team;
  phase=s.phase;
  if(recap)return;
  game=s.game;
  if(s.startAt!==lastStart||phase==='lobby'){
    lastStart=s.startAt;observed=lastCount=0;pending=false;
    if(phase==='lobby'&&previous!==phase){hidePop();projector(false);focus=firstLane(map);roster(!compactRoster.matches)}
    else if(me?.focus>=0)focus=me.focus;
  }
  if(phase==='playing'&&previous!=='playing'){
    if(previous==='countdown'){
      pop('Go!',me?mission():isShow(game)?'Last Light':'First light',950);chime('start');
      if(me&&!solo)send('focus',{lane:focus});
    }else{
      hidePop();
      if(me?.focus>=0)focus=me.focus;
      observed=game.serial;
    }
  }
  if(phase==='playing'){
    const changes=game.events.filter(e=>e.id>observed);
    const mine=changes.find(e=>e.key==='play'&&e.actor===me?.id);
    if(mine){
      pending=false;clearTimeout(requested);
      txt('played',mine.text+' · '+(isShow(game)?mine.pad===undefined?'Stage':dockName(mine.pad):names[mine.lane]));
      chime(mine.card===6?'boost':mine.card===7?'frost':mine.card>=8?'bonus':mine.team?'defend':'launch');
    }
    const flip=changes.find(e=>e.key==='flip'),wave=changes.find(e=>e.key==='wave');
    if(flip&&!isShow(game)){
      pop(names[flip.lane]+' flipped',game.score.claimed+' of 2 for Attack',1150);chime('flip');
      if(me&&focus===flip.lane)choose(game.lanes.findIndex(b=>b.hp>0));
    }else if(wave){
      if(isShow(game))pop(game.tick>=LAST?'Final arrivals':showWaves[game.tick<480?1:2],
        game.tick>=LAST?'No more launches':'Charge fills faster',1050);
      else pop(game.tick>=LAST?'Last flight':game.tick<480?'Wave 2':'Wave 3',wave.text,1250);
      chime('wave');
    }else if(!mine){
      if(changes.some(e=>e.key==='hit'))chime('hit');
      else if(changes.some(e=>e.key==='catch'||e.key==='save'))chime('catch');
    }
  }
  observed=game.serial;
  if(phase==='results'&&previous!=='results'){
    hidePop();
    if(previous==='playing')chime(!me||game.winner===team?'win':'end');
    if(document.body.classList.contains('projector'))pop(teamName(game,game.winner)+' win'+(isShow(game)&&game.winner?'':'s'),game.reason);
  }
  if(phase==='countdown'){
    const n=Math.min(3,Math.max(1,Math.ceil((s.startAt-(solo?performance.now():session.now()))/1000)));
    if(n!==lastCount){
      lastCount=n;pop(String(n),me?mission():isShow(game)?'Last Light':'First light · Ready');chime('count');
    }
  }
  if(previous!==phase&&phase!=='lobby'){
    for(const id of ['invite','lobby'])el(id).close();
  }
  render();
}
function hidePop(){
  clearTimeout(alarm);
  const round=el('round');
  if(round.hasAttribute('data-count'))round.removeAttribute('data-count');
  show('announce',false);
}
function pop(title,desc,ms){
  hidePop();
  const box=el('announce');
  const count=phase==='countdown'||title==='Go!';
  box.classList.toggle('count',count);
  if(count)el('round').dataset.count=title;
  txt(box.firstElementChild,title);txt(box.lastElementChild,desc);
  show('announce',true);
  if(ms)alarm=setTimeout(hidePop,ms);
}
function projector(enabled){
  document.body.classList.toggle('projector',enabled);
  draw.refresh();
  pressed('screen',enabled);icon(el('screen'),enabled?'shrink':'expand');
  const title=enabled?'Show controls':watch?'Projector view':'Expand map';
  el('screen').title=title;el('screen').setAttribute('aria-label',title);
  if(phase==='results'&&!recap&&game.winner!==null){
    if(enabled)pop(teamName(game,game.winner)+' win'+(isShow(game)&&game.winner?'':'s'),game.reason);else hidePop();
  }
  show('ticker',enabled&&(phase==='playing'||!!recap));
}
function render(){
  mapTitle();
  const view=recap?'replay':phase;
  const playing=view==='playing',spectating=playing&&watch||!!recap;
  const results=view==='results',waiting=view==='lobby',countdown=view==='countdown';
  const owner=host();
  const projected=document.body.classList.contains('projector');
  const panelKey=[view,owner,!!me,snapshot?.demo,snapshot?.players.length,projected].join('/');
  if(panelPhase!==panelKey){
    panelPhase=panelKey;
    if(!results&&el('dockReview').open)el('dockReview').close();
    const visible={
      intro:view==='setup',waiting,controls:!!me&&(playing||countdown),
      watching:spectating||countdown&&watch,result:results,playback:!!recap,
      participants:waiting&&snapshot?.players.length||watch&&(playing||countdown||results)||!!recap,
      checks:waiting&&snapshot?.players.length,feed:watch&&(playing||results)||!!recap,
      stopDemo:watch&&snapshot?.demo&&owner&&(playing||countdown||results)&&!recap,
      recover:view==='error'||view==='connecting'
    };
    sections.forEach(id=>show(id,visible[id]));
    show('score',!!(results||countdown||playing||recap));
    show('screen',view==='setup'||watch&&(playing||results||countdown||waiting)&&!recap);
    if(!waiting)roster(false);
    show('tabs',watch&&(playing||results||!!recap));
    show('heat',!visible.stopDemo);
    show('ticker',projected&&(playing||!!recap));
    if(view==='connecting'){
      txt(el('recover').querySelector('h2'),'Connecting…');txt('error','Opening room '+code);
      show('retry',false);show('openBoard',false);show('another',true);
      label('another',watch?'Change room':'Back to teams');
    }else if(view==='error'){
      txt(el('recover').querySelector('h2'),'Room unavailable');show('retry',true);
    }
    document.body.dataset.phase=view;
    fitControls(visible.controls);
    if(lastView!==view)el('panel').scrollTop=0;
    lastView=view;
  }
  if(waiting)lobby(snapshot,me,owner);
  if(!el('score').hidden)scoreboard(game,playing,!!recap,results);
  const canPlay=playing&&me&&!pending&&!practicePaused&&(solo||session?.connected);
  if(!el('controls').hidden)hand(game,focus,me,!canPlay);
  deploy.update(canPlay?{game,me}:null);
  if(!el('participants').hidden)teamList(snapshot,game,me?.id,!!recap);
  if(!el('watching').hidden)overview(snapshot,game,focus);
  if(!el('feed').hidden){
    txt('activity',results?'Highlights':'Match log');
    if(results)showHighlights(snapshot,startReview);
    else feed(snapshot,game);
  }
  if(results)outcome(snapshot,owner,solo);
  const showFocus=!isShow(game)&&!recap&&!solo&&playing&&snapshot.players.length>1;
  const flags=document.querySelectorAll('.beacon');
  flags.forEach((button,i)=>{
    const crews=showFocus?snapshot.players.filter(p=>p.online&&p.focus===i&&(watch||p.id!==me?.id&&p.team===me?.team)):[];
    const key=crews.map(p=>p.id).join('/');
    if(button.dataset.focus===key)return;
    button.dataset.focus=key;
    const dots=button.querySelector('em');
    dots.replaceChildren(...crews.map(p=>{
      const dot=document.createElement('b');
      dot.className=p.team?'def':'atk';return dot;
    }));
    button.title=crews.map(p=>p.name+' · '+teamName(game,p.team)).join(', ');
    dots.hidden=!crews.length;
  });
  const shared=!recap&&!solo&&!!snapshot&&phase!=='results';
  draw(game,recap?'playing':phase,focus,me&&!recap||phase==='setup'?team:-1,practicePaused||!!recap&&!recap.running,{
    map,
    key:shared?code+'/'+snapshot.heat:recap?'review':solo?'practice':phase,
    id:me?.id||'watch',write:shared&&(!!me||!!session?.host),publish:shared&&!!me&&session?.connected,
    players:shared?snapshot.players:[],marks:shared?snapshot.marks||[]:[]
  });
}

function stopReview(){
  clearInterval(recap?.timer);recap=null;
  strip?.cursor(null);
}
function scrubTo(t){
  if(!recap)return;
  const tick=Math.max(0,Math.min(Math.round(t),snapshot.game.tick));
  const previous=snapshot.orders?replay(snapshot.orders,tick,null,map,snapshot.game.lanes[0].gusts):record?.at(tick*STEP);
  if(!previous)return;
  game=previous;
  el('scrub').value=game.tick;txt('cursor',stamp(game.tick));
  strip?.cursor(game.tick*STEP);
  if(game.tick===snapshot.game.tick&&recap.running){
    if(phase==='playing'){exitReview();return}
    toggleReview(false);
  }
  render();
}
function toggleReview(on){
  if(!recap)return;
  clearInterval(recap.timer);
  recap.running=on;
  playIcon(on);
  if(on){
    if(game.tick===snapshot.game.tick)scrubTo(Number(el('scrub').min));
    if(!recap||!recap.running)return;
    const at=performance.now(),initial=game.tick;
    recap.timer=setInterval(()=>scrubTo(initial+(performance.now()-at)/STEP),STEP);
  }
  render();
}
function playIcon(running){
  icon(el('play'),running?'pause':'play');
  el('play').setAttribute('aria-label',running?'Pause replay':'Play replay');
}
function inspectTime(tick,lane){
  if(!recap){
    projector(false);hidePop();recap={running:false,initialFocus:focus};
    playIcon(false);
    show('moment',phase==='results');
    el('scrub').min=snapshot.orders?0:(record.times[0]||0)/STEP;
    el('scrub').max=snapshot.game.tick;
    label('exitReplay',phase==='results'?'Results':'Go live','close');
  }else if(recap.running)toggleReview(false);
  if(lane>=0&&game.lanes[lane])focus=lane;
  scrubTo(tick);
}
function startReview(moment){
  if(!snapshot.orders||recap)return;
  inspectTime(moment?moment.t-32:0,moment?.lane);toggleReview(true);
}
el('review').onclick=()=>startReview();
el('compare').onclick=()=>compare(snapshot,startReview);
function exitReview(){
  if(!recap)return;
  focus=recap.initialFocus;
  stopReview();game=snapshot.game;projector(false);render();
}
el('exitReplay').onclick=exitReview;
el('play').onclick=()=>toggleReview(!recap.running);
el('scrub').oninput=e=>{toggleReview(false);scrubTo(Number(e.target.value))};
el('moment').onclick=()=>{scrubTo(snapshot.game.tick-65);toggleReview(true)};
function openLobby(value=''){
  el('roomInput').value=value;
  show('nameLabel',!watch);show('privacy',!watch);
  txt('lobbyTitle',watch?'Watch a room':'Play as '+teamName(game,team));
  txt('join',watch?'Watch room':'Join room');
  lobbyHint();
  el('join').disabled=!validCode(value);
  el('lobby').showModal();
  if(watch||!value&&el('nickname').value)el('roomInput').focus();else{el('nickname').focus();el('nickname').select()}
}
function lobbyHint(){
  const value=el('roomInput').value;
  txt('joinInfo',value&&!validCode(value)?'Enter all six letters or numbers to join a room.':
    watch?'Use a room code from a player or start a new room.':'Up to five players. Each side shares its charge.');
}
el('nickname').oninput=lobbyHint;
el('roomInput').oninput=e=>{
  const field=e.target;
  field.value=field.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
  el('join').disabled=!validCode(field.value);
  lobbyHint();
};
el('lobby').addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.matches('input,select')){
    e.preventDefault();
    if(!el('join').disabled)el('join').click();
    else{
      txt('joinInfo','Enter a six-character code to join, or create a room.');
      el('roomInput').focus();
    }
  }
});
function commit(create){
  if(!watch&&!/[\p{L}\p{N}]/u.test(el('nickname').value)){
    txt('joinInfo','Enter a name with at least one letter or number.');
    el('nickname').focus();return;
  }
  el('lobby').close();
  join(create?newCode():el('roomInput').value,create);
}
function invite(){
  if(!code||phase==='error'||phase==='connecting')return openLobby();
  const share=typeof navigator.share==='function';
  show('sendInvite',share);
  el('sendInvite').classList.toggle('primary',share);
  el('copy').classList.toggle('primary',!share);
  label('copy','Copy link','copy');
  el('invite').showModal();
}
el('sendInvite').onclick=async()=>{
  const status=await shareInvite(el('url').value,'Join Baylight · '+code);
  if(status==='copied')label('copy','Copied','copy');
  else if(status==='failed'){el('url').select();label('copy','Copy manually','copy')}
};
el('copy').onclick=async()=>{
  if(await copy(el('url').value))label('copy','Copied','copy');
  else{el('url').select();label('copy','Copy manually','copy')}
};
el('url').onclick=e=>e.target.select();
el('share').onclick=el('room').onclick=invite;
el('change').onclick=()=>{el('invite').close();openLobby()};
el('another').onclick=()=>watch?openLobby():setup();
el('join').onclick=()=>commit(false);
el('create').onclick=()=>commit(true);
el('attack').onclick=()=>chooseTeam(0);
el('defend').onclick=()=>chooseTeam(1);
el('practice').onclick=()=>localMatch(team);
el('friends').onclick=()=>openLobby(code);
el('switch').onclick=()=>send('team',{team:1-me.team});
el('demo').onclick=()=>send('demo');
el('stopDemo').onclick=()=>send('end-demo');
el('ready').onclick=()=>send('ready',{ready:!me.ready});
el('start').onclick=()=>send('start');
el('again').onclick=()=>{
  if(solo)return localMatch(team);
  const restart=snapshot.demo;
  if(send('rematch')&&restart)send('demo');
};
el('swapAgain').onclick=()=>solo?localMatch(1-team):send(snapshot.demo?'end-demo':'rematch',{swap:true});
function details(teams){
  el('panel').classList.toggle('showTeams',teams);
  pressed('activity',!teams);pressed('teams',teams);
}
function roster(open){
  el('panel').classList.toggle('showLobbyTeams',open);
  el('crewToggle').setAttribute('aria-expanded',String(open));
  if(!open)el('panel').scrollTop=0;
}
compactRoster.addEventListener('change',()=>{if(phase==='lobby')roster(!compactRoster.matches)});
el('crewToggle').onclick=()=>roster(!el('panel').classList.contains('showLobbyTeams'));
el('activity').onclick=()=>details(false);
el('teams').onclick=()=>details(true);
el('screen').onclick=()=>projector(!document.body.classList.contains('projector'));
el('back').onclick=()=>{
  if(phase==='setup'&&document.body.classList.contains('projector'))return projector(false);
  if(phase==='setup'){location.assign('./');return}
  if(phase==='results'||phase==='error'||phase==='connecting'){setup();return}
  txt('leaveTitle',phase==='lobby'?'Leave this room?':'Leave this round?');
  txt('leaving',solo?'This practice round will end.':phase==='lobby'?'You can join again with the room code.':
    'Your team will continue. A CPU takes over if your side is empty.');
  el('confirm').showModal();practiceVisibility?.();
};
el('leave').onclick=()=>{el('confirm').close();setup()};
el('help').addEventListener('click',()=>{
  const active=phase==='countdown'||phase==='playing';
  show('rulesClock',active);
  if(active)txt('rulesClock',solo?'Practice paused':'Your room is still playing');
  practiceVisibility?.();
});
for(const id of ['rules','confirm'])el(id).addEventListener('close',()=>practiceVisibility?.());
document.addEventListener('keydown',e=>{
  if(deploy.active||e.repeat||e.altKey||e.metaKey||e.ctrlKey||document.querySelector('dialog[open]')||e.target.matches('input,select'))return;
  const key=e.key.toLowerCase();
  if(key==='escape'&&document.body.classList.contains('projector'))projector(false);
  const lane=['a','s','d','f'].indexOf(key);
  if(lane!==-1){
    if(isShow(game))deploy.place(lane);
    else if(lane<3)choose(lane);
  }
  const slot=['1','2','3','4','5'].indexOf(key);
  if(slot!==-1)deploy.select(slot,true);
});
document.addEventListener('visibilitychange',()=>{
  if(solo)return practiceVisibility?.();
  if(document.hidden&&me?.ready&&session?.connected&&(phase==='lobby'||phase==='countdown'))
    send('ready',{ready:false});
});
addEventListener('pagehide',()=>session?.stop(false));
addEventListener('pageshow',e=>{
  if(e.persisted&&session?.stopped&&code)join(code);
});
if(watch){
  join(code||newCode(),!code);
  // The viewer's recording is local to C3. The phone never downloads
  // the strip or retains snapshots while someone is playing.
  import('/c3/timeline.js').then(({timeline,BayHistory})=>{
    strip=timeline(el('stage'),{
      seek(ms,event){inspectTime(Math.round(ms/STEP),event?.lane)},
      exit:exitReview
    });
    record=new BayHistory({step:STEP,replay,describe:describeEvent});
    strip.online(!!session?.connected);
    if(snapshot)recordRound(snapshot,true);
  }).catch(error=>{
    record=strip=null;
    console.warn('Timeline unavailable',error);
    notice('Timeline unavailable. Reload to try again.');
  });
}
else if(code&&stored.get('baylight.pilot.'+code))join(code);
else setup(code);
document.body.dataset.ready='true';
if(!watch&&!native&&'serviceWorker' in navigator&&isSecureContext){
  // Installing the complete offline pack in parallel with the first map
  // can starve it on a mobile connection. Still install if a room is slow.
  addEventListener('load',()=>{
    const fallback=new Promise(resolve=>setTimeout(resolve,9000));
    Promise.race([draw.firstMap,fallback])
      .then(()=>navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})).catch(()=>{});
  });
}
