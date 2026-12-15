import {loadReach,distance,clamp,toRad} from './reach.js';
import {STEP,HEALTH,names} from './game.js';
import {warm,cool} from './art.js';
import {cameraRig} from './camera.js';
import {landscape,device} from './landscape.js';
import {maps} from './maps.js';
import {relief} from './relief.js';
import {overlay} from './overlay.js';
import {gestures,decode} from './gestures.js';
import {el,show,pressed,txt} from './ui.js';

const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const pack=pose=>[Math.round(pose.x*1000),Math.round(pose.z*1000),
  Math.round(pose.heading/toRad),Math.round(pose.pitch/toRad)];

// Gameplay stays on the shared 100ms clock. Static views redraw only when
// something changes. Camera input and interpolated light paths use RAF.
export function arena(container,pick,share){
  const canvas=el('motion'),pad=el('walkPad');
  const lens=el('lens'),inset=el('inset');
  const large=matchMedia('(min-width:1081px) and (min-height:700px)');
  const wide=matchMedia('(min-width:880px) and (min-height:540px)');
  const source=el('source'),front=el('sea');
  const watching=document.body.classList.contains('watch');
  let detail,lensHUD,lastLens='',lensActor,pinned='',choices='';
  const flags=[...container.querySelectorAll('.beacon')];
  let state,land,rig,hud,scene,input,width,height,changed=true;
  let renderer,mapId='',aborted;
  const buffer=document.createElement('canvas');
  let coached=false,spot,stroke=[],drawing=false,personal=[],following='',lastView='',sentAt=-Infinity;
  let frame=0,last=-Infinity,arrived=0,lastLamp='',prompt,dirty=true;
  const request=()=>{if(!frame&&!document.hidden)frame=requestAnimationFrame(tick)};
  function refresh(){dirty=changed=true;request()}
  function hint(message,timeout=4200){
    clearTimeout(prompt);txt('tip',message);show('tip',!!message);
    if(message&&timeout)prompt=setTimeout(()=>show('tip',false),timeout);
  }
  function closeSpot(){spot=null;show('spot',false);dirty=true;request()}
  function stopFollowing(){
    following='';el('roster').dataset.following='';show('unfollow',false);
    for(const button of document.querySelectorAll('.follow'))button.setAttribute('aria-pressed','false');
    request();
  }
  function touch(){closeSpot();stopFollowing();if(!drawing)hint('')}
  function tool(on){
    drawing=on;pressed('draw',on);container.classList.toggle('drawing',on);
    closeSpot();stroke=[];
    if(on)hint(state.room?.write?'Draw a line or tap to mark for everyone':'Draw a line or tap to mark',0);
    else hint('');
  }
  function mark(line){
    if(state.room?.write)share('mark',{line});
    else personal=line;
    tool(false);dirty=true;request();
  }
  function view(on,point){
    tool(false);stopFollowing();input.clear();
    if(point)rig.place(point,state.focus);
    rig.toggle(on,state.focus);
    pressed('table',!on);pressed('fieldView',on);
    container.classList.toggle('ground',on);
    document.body.classList.toggle('inside',on);
    show('walkPad',on);show('draw',!on);
    if(on&&!coached){hint('Drag to look · Steer with the round map',3000);coached=true}
    if(!on&&lastView&&state.room?.publish){share('view',{view:null});lastView=''}
    refresh();
  }
  function follow(id){
    if(!rig||!state.room?.players.some(p=>p.id===id&&p.view))return;
    if(following===id){stopFollowing();return}
    view(true);following=id;el('roster').dataset.following=id;hint('');
    const p=state.room.players.find(p=>p.id===id);
    txt('unfollow','Following '+p.name+'  ×');show('unfollow',true);
    el('unfollow').setAttribute('aria-label','Stop following '+p.name);
    rig.follow(p.view,1);rig.followKey='';
    for(const b of document.querySelectorAll('.follow'))b.setAttribute('aria-pressed',String(b.dataset.id===id));
    refresh();
  }
  function choose(i){
    touch();pick(i);
    if(rig?.ground)rig.visit(i);
    if(rig)refresh();
  }
  function tap(x,y){
    const i=hud.near(x,y);
    if(i!==null)return choose(i);
    if(rig.ground)return;
    const point=rig.hit(x,y);
    if(!point)return;
    spot=point;
    const box=el('spot');
    show('spot',true);
    el('enterHere').disabled=land.openWater?!land.openWater(...point):land.height(...point)<.0004||Math.hypot(...point)>.963;
    if(el('enterHere').disabled)hint(land.marina?'Step in on the open water between the lanterns.':'Step in on land, inside the table rim.');
    const half=box.offsetWidth/2+4;
    box.style.left=clamp(x,half,width-half)+'px';
    box.style.top=(y<90?Math.min(y+50,height-83):y-49)+'px';
    dirty=true;request();
  }
  function measure(){
    if(!rig||!scene)return;
    const w=container.clientWidth,h=container.clientHeight;
    if(!w||!h)return;
    width=w;height=h;closeSpot();
    rig.resize(w,h);scene.resize(w,h);hud.resize(w,h);
    // Layout can change after RAF (iPhone safe areas / Safari controls).
    // Position the targets in the same resize cycle as their canvas.
    changed=dirty=true;
    if(frame)cancelAnimationFrame(frame);
    tick(performance.now());
  }
  // On C3 the smaller window always shows the opposite perspective. Host and
  // viewers can pick different feeds without affecting a player's own camera.
  function selectSource(players,focus){
    const active=players.filter(p=>p.online&&p.view);
    if(!active.some(p=>p.id===pinned)&&pinned!=='beacon')pinned='';
    const current=pinned==='beacon'?null:active.find(p=>p.id===pinned)||active[0];
    const key=JSON.stringify([focus,...active.map(p=>[p.id,p.name])]);
    if(key!==choices){
      choices=key;
      source.replaceChildren(new Option(names[focus]+' · Beacon','beacon'),
        ...active.map(p=>new Option(p.name,p.id)));
    }
    const id=current?.id||'beacon';
    if(source.value!==id)source.value=id;
    show('source',active.length);
    return current;
  }
  function picture(now,time,annotations){
    const {room,g,phase,focus}=state;
    const projected=document.body.classList.contains('projector');
    const active=(projected?wide.matches&&watching:large.matches)&&
      (watching||!rig.ground&&!rig.transition)&&['setup','playing','lobby','countdown'].includes(phase);
    show('feedView',active);
    if(!active)return;
    const table=rig.ground;
    const player=watching&&!table?selectSource(room?.players||[],focus):null;
    if(table)show('source',false);
    if(!detail){
      detail=cameraRig(land);
      lensHUD=overlay(el('insetOverlay'),land);
    }
    // The inset shares the main WebGL buffer, so always fit both dimensions.
    const ratio=projected?4/3:16/9;
    const limit=container.dataset.render==='gl'?960:560;
    const w=Math.floor(Math.min(projected?limit:512,front.width,front.height*ratio));
    const h=Math.floor(w/ratio);
    if(inset.width!==w||inset.height!==h||!lastLens){
      inset.width=w;inset.height=h;
      detail.resize(w,h);lensHUD.resize(w,h);
    }
    const key=[table,w,h,focus,lastLamp,player?.id,player?.name,player?.view].join('/');
    if(key!==lastLens){
      lastLens=key;lensActor=player?.id;
      detail.toggle(!table,focus,true);
      if(!table){
        if(player)detail.follow(player.view,1);else detail.visit(focus);
      }
      detail.update(now,1);
      scene.render(detail,g,inset);
      const vista=land.vista?names[focus]+' · '+land.vista[focus]:names[focus];
      const name=table?maps[mapId].name:player?.name||vista;
      txt('lensKind',table?'Shared table':'First person');
      txt('lensTitle',name);
      lens.setAttribute('aria-label',table?'Return to table':player?'Follow '+name+' in first person':'Step into '+name);
    }
    const visible=annotations.players.filter(p=>p.id!==lensActor);
    if(table){
      const who=room?.players.find(p=>p.id===following);
      visible.unshift({view:pack(rig.walk),name:who?.name||'You',team:who?.team??1});
    }
    lensHUD.render(detail,state,time,{...annotations,spot:null,players:visible,camera:table?rig.walk:null});
    if(!table){
      annotations.camera=detail.walk;
      if(player)annotations.players=[player,...visible];
    }
  }
  function tick(now){
    frame=0;
    if(!state||!scene||!width||document.hidden)return;
    const dt=clamp((now-last)/1000,0,.06);
    const live=state.phase==='playing'&&!state.paused;
    if(!changed&&!dirty&&live&&now-last<(reduce.matches?89:29)){request();return}
    last=now;
    const {room,g}=state;
    const players=room?.players||[],marks=room?.marks||[];
    const who=following&&players.find(p=>p.id===following&&p.online&&p.view);
    if(following&&!who)stopFollowing();
    let tracking=false;
    if(who){
      const key=who.view.join('/');
      if(key!==rig.followKey||rig.tracking){
        rig.followKey=key;tracking=rig.tracking=rig.follow(who.view,dt);changed=true;
      }
    }
    const moving=!who&&input.step(dt);
    const update=changed||rig.transition||moving;
    if(update){
      rig.frameGame(!watching&&(state.phase==='countdown'||state.phase==='playing'));
      rig.update(now,dt);
      if(land.marina){
        // Edge arrows and floor labels trade places at the horizon.
        // Fade over that change instead of jumping across the skyline.
        if(rig.transition){
          const strength=clamp((Math.abs(rig.blend-.69)-.04)*6.5,0,1);
          container.style.setProperty('--markers',strength.toFixed(2));
        }else if(container.style.getPropertyValue('--markers'))container.style.removeProperty('--markers');
      }
      scene.render(rig,g);
      changed=false;
    }
    if(rig.ground&&room?.publish&&!rig.transition){
      const v=pack(rig.walk),key=v.join('/');
      if(key!==lastView){
        if(now-sentAt>=216){
          share('view',{view:v});sentAt=now;lastView=key;
        }else request();
      }
    }
    const lines=marks.map(m=>{
      const p=players.find(u=>u.id===m.id);
      return {points:decode(m.line),color:p?(p.team?cool:warm):'#e8ffff',name:p?.name||'C3'};
    });
    if(personal.length)lines.push({points:decode(personal),color:'#ffffff'});
    if(stroke.length)lines.push({points:stroke,color:'#ffffff'});
    const mine=room?.write?marks.some(m=>m.id===room.id):!!personal.length;
    show('clearMark',mine&&!rig.ground);
    const time=g.tick+(live&&!reduce.matches?clamp((now-arrived)/STEP,0,1):0);
    if(!el('loading').hidden){
      show('loading',false);show('navView',true);container.classList.add('presented');
    }
    const annotations={marks:lines,players:players.filter(p=>p.online&&p.id!==room.id&&p.id!==following),
      stick:input.stick,spot};
    picture(now,time,annotations);hud.render(rig,state,time,annotations);
    dirty=false;
    if(rig.transition||moving||live||tracking)request();
  }
  function fallback(){
    if(!land||!rig)return;
    scene?.dispose?.();
    lastLens='';scene=relief(front,land);container.dataset.render='relief';measure();
  }
  // One WebGL context across map changes. Copy finished frames into a 2D
  // presentation canvas so resizing in WebKit cannot detach the scene.
  function getDevice(){
    if(renderer!==undefined)return renderer;
    try{
      const ctx=buffer.getContext('webgl2',{alpha:true,antialias:true});
      renderer=ctx?device(buffer,ctx):null;
    }catch{renderer=null}
    return renderer;
  }
  // Let the browser paint the playable navigator before asking the GPU to
  // build the city. Keep handling room updates throughout shader compilation.
  const afterPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  buffer.addEventListener('webglcontextlost',()=>{
    renderer=null;fallback();
  },{once:true});
  new ResizeObserver(measure).observe(container);
  async function load(id){
    aborted?.abort();aborted=new AbortController();
    const {signal}=aborted;
    mapId=id;
    personal=[];lastView='';sentAt=-Infinity;pinned='';lastLens='';choices='';
    lensActor=detail=lensHUD=null;
    stopFollowing();tool(false);input?.dispose();scene?.dispose?.();
    land=scene=rig=input=hud=null;
    container.style.removeProperty('--markers');
    container.classList.remove('presented','ground');
    document.body.classList.remove('inside');
    pressed('table',true);pressed('fieldView',false);
    for(const key of ['navView','feedView','walkPad','clearMark'])show(key,false);
    show('draw',true);show('mapCredit',id==='marina');
    container.dataset.map=id;container.dataset.render='loading';
    const loading=el('loading');
    show('retryMap',false);show('loading',true);
    txt(loading.querySelector('b'),maps[id].name);
    txt(loading.querySelector('span'),id==='marina'?'Preparing the skyline…':'Preparing terrain…');
    try{
      const marina=id==='marina';
      const next=marina?await import('./marina.js').then(m=>m.loadMarina()):await loadReach();
      if(signal.aborted)return;
      land=next;
      rig=cameraRig(land);
      hud=overlay(canvas,land,flags,pad);
      input=gestures(canvas,pad,rig,{
        tap,changed:refresh,drawing:()=>drawing,touch,submit:mark,
        preview:line=>{stroke=line;dirty=true;request()}
      });
      if(marina||!getDevice())fallback();
      if(state?.phase==='setup'||state?.phase==='lobby')hint(maps[id].action,4800);
      let model;
      try{
        if(marina){
          await afterPaint();
          if(signal.aborted||!getDevice())return;
          const [module,data]=await Promise.all([
            import('./skyline.js'),
            fetch(new URL('../data/marina.json',import.meta.url),{signal}).then(r=>{
              if(!r.ok)throw Error('City unavailable');return r.json();
            })
          ]);
          if(signal.aborted||!renderer)return;
          next.createScene=module.skyline;next.data=data;
        }
        if(!renderer)return;
        model=landscape(renderer,next,front);
        if(model.prepare){
          await model.prepare(signal);
          if(signal.aborted||!renderer){model.dispose();return}
        }
        scene=model;lastLens='';container.dataset.render='gl';measure();
      }catch(error){
        if(model&&scene!==model)model.dispose();
        if(signal.aborted)return;
        console.warn('Using the lighter renderer',error);
        if(!scene||scene===model)fallback();
      }
    }catch(error){
      if(signal.aborted)return;
      console.warn('Terrain could not load',error);
      txt(loading.querySelector('span'),'Map unavailable. Check your connection.');
      show('retryMap',true);
    }
  }
  function controls(){
    el('retryMap').onclick=()=>load(mapId);
    source.onchange=()=>{pinned=source.value;dirty=true;request()};
    lens.onclick=()=>{
      if(lensActor)return follow(lensActor);
      if(!rig.ground)rig.visit(state.focus);
      view(!rig.ground);
    };
    wide.addEventListener('change',refresh);
    large.addEventListener('change',refresh);
    el('fieldView').onclick=()=>{if(!rig.ground)view(true)};
    el('table').onclick=()=>rig.ground?view(false):el('resetView').click();
    el('draw').onclick=()=>tool(!drawing);
    el('clearMark').onclick=()=>mark([]);
    el('resetView').onclick=()=>{touch();tool(false);rig.reset(state.focus);refresh()};
    el('unfollow').onclick=stopFollowing;
    el('placePin').onclick=()=>{if(spot)mark(spot.map(v=>Math.round(v*999)))};
    el('enterHere').onclick=()=>{
      if(!spot)return;
      const p=spot,dist=land.sites.map(site=>distance(site,p));
      pick(dist.indexOf(Math.min(...dist)));view(true,p);
    };
    flags.forEach((flag,i)=>flag.onclick=()=>choose(i));
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastView='';measure()}});
    document.addEventListener('keydown',e=>{
      if(document.querySelector('dialog[open]')||e.target.matches('input,select'))return;
      if(e.key==='Escape'){tool(false);stopFollowing();closeSpot()}
    });
  }
  controls();
  function draw(g,phase,focus,side,paused=false,room){
    if(g.tick!==state?.g.tick||phase!==state?.phase||state?.lastTick!==g.tick)arrived=performance.now();
    if(room?.key!==state?.room?.key){
      personal=[];stopFollowing();lastView='';pinned='';
      if(rig)tool(false);
    }
    if(phase!==state?.phase)changed=true;
    if(phase!==state?.phase&&phase==='countdown')hint('');
    if(rig?.ground&&focus!==state?.focus&&!following){rig.visit(focus);changed=true}
    if(room?.publish&&lastView&&!room.players.find(p=>p.id===room.id)?.view&&performance.now()-sentAt>900)lastView='';
    state={g,phase,focus,side,paused,room,lastTick:g.tick};
    if(room.map!==mapId&&phase!=='connecting')load(room.map);
    const key=g.lanes.map(b=>Number(!!b.hp)).join('');
    if(key!==lastLamp){changed=true;lastLamp=key}
    flags.forEach((flag,i)=>{
      const hp=g.lanes[i].hp,active=focus===i;
      const key=[hp,active].join('/');
      if(flag.dataset.key===key)return;
      flag.dataset.key=key;
      flag.setAttribute('aria-pressed',String(active));
      flag.setAttribute('aria-label',names[i]+', '+(hp?hp+' of '+HEALTH+' lights':'flipped'));
      flag.classList.toggle('claimed',!hp);
      flag.querySelector('span').textContent=names[i];
      flag.querySelector('i').style.setProperty('--health',(hp?hp/HEALTH:1)*100+'%');
    });
    dirty=true;request();
  }
  draw.follow=follow;
  draw.refresh=refresh;
  draw.reconnected=()=>{lastView='';sentAt=-Infinity;request()};
  return draw;
}
