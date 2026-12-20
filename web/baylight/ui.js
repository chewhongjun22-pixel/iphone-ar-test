import {drawCard,squad} from './art.js';
import {cards,hands} from './game.js';
import {tools} from './festival.js';

export const el=id=>document.getElementById(id);
export function show(id,on){
  const node=el(id),hidden=!on;
  if(node.hidden!==hidden)node.hidden=hidden;
}
export function txt(element,value){
  const node=typeof element==='string'?el(element):element;
  if(node.textContent!==String(value))node.textContent=value;
}
export function tag(name,text,cls){
  const e=document.createElement(name);
  if(cls)e.className=cls;
  if(text!=null)e.textContent=text;
  return e;
}
const paths={
  more:'M5 12h.2m6.7 0h.2m6.7 0h.2M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  back:'M20 12H4m7 7-7-7 7-7',
  arrow:'M6 18 18 6M7 6h11v11',
  people:'M3 20v-2a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v2M9 10a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7M16 4a3 3 0 0 1 0 6m2 4q4 1 4 6',
  expand:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
  shrink:'M9 4v5H4m11-5v5h5m0 6h-5v5M4 15h5v5',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3v.2',
  sound:'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6m3-9q6 6 0 12',
  mute:'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  dart:'M12 2 3 21l9-5 9 5zM12 16v-5',
  shield:'M12 2 3 6v5q0 6 9 11 9-5 9-11V6zM8 12l3 3 5-6',
  invite:'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2m6-10a4 4 0 1 0 0-8 4 4 0 1 0 0 8M15 11h7m-3.5-3.5v7',
  swap:'M3 7h17l-4-4M21 17H4l4 4',play:'M6 3v18l14-9z',pause:'M8 4v16m8-16v16',
  skip:'M4 4v16l12-8zM20 4v16',
  close:'M5 5l14 14M19 5 5 19',
  table:'M2 9l10-6 10 6-10 6zM2 13l10 6 10-6M2 17l10 6 10-6',
  walk:'M16 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M5 12l2-4 5-1 4 4 4 1M12 7l-2 7 5 3 1 5M10 14l-2 5-4 3',
  home:'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  pencil:'M4 15 16 3l5 5-12 12-6 1 1-6M13 6l5 5M4 15l5 5',
  undo:'M9 5l-6 6 6 6M3 11h11q7 0 7 8',
  pin:'M19 9c0 5-7 12-7 12S5 14 5 9a7 7 0 1 1 14 0M14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  copy:'M9 9h12v12H9zM5 15H3V3h12v2'
};
export function icon(node,name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');
  for(const [k,v] of Object.entries({d:paths[name],stroke:'currentColor','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round',fill:'none'}))path.setAttribute(k,v);
  svg.append(path);
  node.querySelector('svg')?.remove();
  node.prepend(svg);
  return node;
}
export const teamBadge=team=>icon(tag('i',null,team?'def':'atk'),team?'shield':'dart');
export function label(id,title,name){
  const node=el(id);
  if(node.dataset.label===title)return;
  node.dataset.label=title;node.textContent=title;
  if(name)icon(node,name);
}
export function pressed(id,on){el(id).setAttribute('aria-pressed',String(on))}
let timer;
export function notice(text){
  clearTimeout(timer);txt('notice',text);show('notice',!!text);
  timer=setTimeout(()=>show('notice',false),2200);
}

const params=new URLSearchParams(location.search);
let audio,enabled=params.has('sound')?params.get('sound')==='1':matchMedia('(pointer: coarse)').matches;
export function chime(key){
  if(!enabled||!audio||audio.state!=='running'||document.hidden)return;
  const notes={
    lock:[690],bonus:[554,740,988],boost:[370,554,831],frost:[988,740,554],select:[540],launch:[330,494],defend:[659,523],start:[392,523,784],count:[392],
    hit:[330,220],catch:[740],flip:[440,554,659],wave:[523,698],win:[392,523,659,784,1046],end:[494,392,330]
  }[key];
  if(!notes)return;
  const start=audio.currentTime,short=key==='select'||key==='catch'||key==='lock';
  notes.forEach((hz,j)=>{
    const t=start+j*.094,o=audio.createOscillator(),env=audio.createGain();
    o.type=key==='launch'||key==='hit'?'triangle':'sine';
    o.frequency.value=hz;
    env.gain.setValueAtTime(.0001,t);
    env.gain.exponentialRampToValueAtTime(key==='lock'?.013:short?.027:.075,t+.012);
    env.gain.exponentialRampToValueAtTime(.0001,t+(short?.115:.37));
    o.connect(env);env.connect(audio.destination);o.start(t);o.stop(t+.39);
  });
}
function unlock(){
  if(!enabled)return;
  try{
    audio??=new AudioContext();
    if(audio.state!=='running')audio.resume().catch(()=>{});
  }catch{enabled=false;updateSound()}
}
function updateSound(){
  pressed('sound',enabled);icon(el('sound'),enabled?'sound':'mute');
  el('sound').title=enabled?'Mute sound':'Enable sound';
}
// Active phone rounds use a single row over the map. Reuse the actual
// room, sound and help controls so keyboard and touch stay in sync.
export function roundTools(){
  const small=matchMedia('(max-width:840px) and (orientation:portrait),(max-height:650px) and (orientation:landscape)');
  const button=el('more'),tools=el('roundTools');
  let playing=false;
  function expand(open){
    button.setAttribute('aria-expanded',String(open));
    tools.hidden=!button.hidden&&!open;
  }
  function layout(){
    const compact=playing&&small.matches;
    document.body.classList.toggle('compactPlay',compact);
    button.hidden=!compact;
    expand(false);
  }
  button.onclick=()=>expand(tools.hidden);
  const outside=e=>{
    if(!button.hidden&&!tools.hidden&&!button.contains(e.target)&&!tools.contains(e.target))expand(false);
  };
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!button.hidden&&!tools.hidden){
      expand(false);button.focus({preventScroll:true});
    }
  });
  tools.addEventListener('click',e=>{
    if(!button.hidden&&e.target.closest('#room,#help')){
      expand(false);button.focus({preventScroll:true});
    }
  },true);
  small.addEventListener('change',layout);
  return active=>{
    if(playing===active)return;
    playing=active;layout();
  };
}
export function initUI(){
  for(const node of document.querySelectorAll('[data-icon]'))icon(node,node.dataset.icon);
  for(const button of document.querySelectorAll('.close'))button.onclick=()=>button.closest('dialog').close();
  el('help').onclick=()=>{
    const dialog=el('rules');
    for(const section of dialog.querySelectorAll('details'))section.open=false;
    dialog.showModal();dialog.scrollTop=0;
  };
  el('cardGuide').ontoggle=()=>{
    if(el('cardGuide').open)showRules(document.body.dataset.map==='marina');
  };
  el('got').onclick=()=>el('rules').close();
  document.querySelectorAll('#roles canvas').forEach(squad);
  for(const _ of hands[0]){
    const button=tag('button',null,'card');
    button.append(tag('canvas'),tag('b'),tag('span'),tag('em'),tag('i'));
    el('hand').append(button);
  }
  updateSound();
  document.addEventListener('pointerdown',unlock);
  document.addEventListener('keydown',unlock);
  el('sound').onclick=()=>{
    enabled=!enabled;unlock();updateSound();
    if(enabled)chime('select');
  };
}

export function showRules(festival){
  const guide=el('guide');
  // The live hand draws during the countdown. The separate ten-card
  // reference only needs its canvases when someone opens it.
  if(!el('cardGuide').open||guide.dataset.map===String(festival))return;
  guide.dataset.map=String(festival);
  guide.replaceChildren();
  hands.flat().forEach((i,order)=>{
    const card=cards[i];
    if(order%hands[0].length===0){
      const goal=festival?(i?'Keepers · Protect the stage':'Storm · Dim the stage'):
        i?'Defence · Keep two beacons blue':'Attack · Turn two beacons amber';
      guide.append(tag('h3',goal,i?'def':'atk'));
    }
    const row=tag('div'),img=tag('canvas'),p=tag('p');
    drawCard(img,i);p.append(tag('b',card.name+' · '+(card.power?'Team bonus':card.cost+' charge')+'. '),festival&&tools[i]?tools[i].info:card.info);
    row.append(img,p);guide.append(row);
  });
}
