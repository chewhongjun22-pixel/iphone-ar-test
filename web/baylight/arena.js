import {loadReach,reachDetail,distance,clamp,toRad} from './reach.js';
import {STEP,maxLights,laneName,cards,fraction} from './game.js';
import {isShow} from './festival.js';
import {warm,cool,artReady,loadPieces} from './art.js';
import {cameraRig,nextRide,viewInterval} from './camera.js';
import {landscape,device} from './landscape.js';
import {maps} from './maps.js';
import {relief} from './relief.js';
import {overlay} from './overlay.js';
import {gestures,decode} from './gestures.js';
import {el,show,pressed,txt} from './ui.js';

const reduce=matchMedia('(prefers-reduced-motion: reduce)');
function pack(pose){
  const value=[Math.round(pose.x*1000),Math.round(pose.z*1000),Math.round(pose.heading/toRad),Math.round(pose.pitch/toRad)];
  if(pose.ride){
    value.push(pose.ride);
    const turn=Math.round(pose.turn/toRad),lift=Math.round(pose.lift/toRad);
    if(turn||lift)value.push(turn,lift);
  }
  return value;
}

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
  let state,land,rig,hud,scene,input,width,height,aim,changed=true;
  let renderer,mapId='',aborted,settle,movingUntil=0,finishFirstMap;
  draw.firstMap=new Promise(resolve=>{finishFirstMap=resolve});
  const buffer=document.createElement('canvas');
  let coached=false,spot,stroke=[],drawing=false,personal=[],following='',lastView='',sentAt=-Infinity;
  let rider=0,featured=0,lastShot=0;
  let frame=0,last=-Infinity,arrived=0,lastLamp='',prompt,dirty=true;
  const request=()=>{if(!frame&&!document.hidden)frame=requestAnimationFrame(tick)};
  function refresh(){dirty=changed=true;request()}
  function moveCamera(){
    movingUntil=performance.now()+95;
    refresh();
  }
  artReady.then(()=>{dirty=true;request()});
  function hint(message,timeout=4200){
    clearTimeout(prompt);txt('tip',message);show('tip',!!message);
    if(message&&timeout)prompt=setTimeout(()=>show('tip',false),timeout);
  }
  function closeSpot(){spot=null;show('spot',false);dirty=true;request()}
  function stopFollowing(){
    if(following&&rig?.walk?.ride){rig.ride(null);rig.visit(state.focus);refresh()}
    following='';el('roster').dataset.following='';show('unfollow',false);
    for(const button of document.querySelectorAll('.follow'))button.setAttribute('aria-pressed','false');
    request();
  }
  function touch(){if(rider)return;closeSpot();stopFollowing();if(!drawing)hint('')}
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
    rider=0;container.classList.remove('riding');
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
    rig.follow(p.view,true);rig.followKey='';
    for(const b of document.querySelectorAll('.follow'))b.setAttribute('aria-pressed',String(b.dataset.id===id));
    refresh();
  }
  function choose(i){
    if(rider)view(false);
    touch();pick(i);
    if(rig?.ground){input.clear();rig.visit(i);refresh()}
  }
  function rideUnit(unit){
    pick(unit.lane);view(true);hint('');rider=unit.id;
    container.classList.add('riding');
    show('walkPad',false);
    txt('unfollow','Riding '+cards[unit.card].name+'  ×');show('unfollow',true);
    el('unfollow').setAttribute('aria-label','Stop riding and return to table');
  }
  function tap(x,y,unit){
    if(aim?.choosing){
      if(!rig.ground&&!rig.transition)draw.place(hud.dockAt(x,y));
      return;
    }
    if(rider){view(false);return}
    if(unit){
      const current=state.phase==='playing'&&state.g.drones.find(d=>d.id===unit.id);
      if(current)return rideUnit(current);
      return;
    }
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
    const auto=state.phase==='playing'&&!reduce.matches;
    const unit=auto&&!pinned&&!current&&nextRide(state.g,focus,featured);
    featured=unit?.id||0;
    const key=JSON.stringify([mapId,focus,auto,...active.map(p=>[p.id,p.name])]);
    if(key!==choices){
      choices=key;
      source.replaceChildren(new Option('Auto',''),new Option(laneName(state.g,focus)+' · View','beacon'),
        ...active.map(p=>new Option(p.name,p.id)));
    }
    if(!pinned){
      const label=current?.name||(unit?cards[unit.card].name+' · '+laneName(state.g,unit.lane):laneName(state.g,focus));
      txt(source.options[0],'Auto · '+label);
    }else txt(source.options[0],'Auto');
    if(source.value!==pinned)source.value=pinned;
    show('source',active.length||auto);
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
    if(table){show('source',false);featured=0}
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
    const subject=player?.view?.[4]||featured;
    const ride=subject&&g.drones.find(d=>d.id===subject);
    const key=[table,w,h,focus,phase,lastLamp,player?.id,player?.name,player?.view,subject,ride?Math.floor(time*3):''].join('/');
    const cut=!lastLens||player?.id!==lensActor||!detail.ground||!!detail.mount;
    // The small live feed follows the same path as the full camera, but
    // needs at most 30 draws per second. Stop at the last received pose.
    if(key!==lastLens||detail.tracking&&now-lastShot>=30){
      lastLens=key;lensActor=player?.id;
      detail.tracking=false;
      if(!ride||!detail.ground||detail.mount?.id!==ride.id)detail.toggle(!table,focus,true);
      if(!table){
        if(ride)detail.ride(ride,fraction(g,ride,time),player?.view,(now-lastShot)/1000);
        else if(player)detail.tracking=detail.follow(player.view,cut,now);
        else detail.visit(focus);
      }
      detail.frameGame(land.marina&&(phase==='playing'||phase==='countdown'));
      lastShot=now;detail.update(now,1);
      scene.render(detail,g,inset);
      const vista=laneName(g,focus)+(land.vista?' · '+land.vista[focus]:'');
      const name=table?maps[mapId].name:player?.name||(ride?cards[ride.card].name+' · '+laneName(g,ride.lane):vista);
      txt('lensKind',table?'Shared table':featured?'Ride along':'First person');
      txt('lensTitle',name);
      lens.setAttribute('aria-label',table?'Return to table':player?'Follow '+name+' in first person':featured?'Ride '+name:'Step into '+name);
    }
    if(detail.tracking)request();
    const visible=annotations.players.filter(p=>p.id!==lensActor);
    if(table){
      const who=room?.players.find(p=>p.id===following);
      const {x,z,heading}=rig.walk;
      visible.unshift({view:[x*1000,z*1000,heading/toRad],name:who?.name||'You',team:who?.team??1});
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
    // Only throttle passive overlays. A millisecond gate on active control
    // skips uneven numbers of frames at 90/120/144 Hz. Reduced motion still
    // skips automatic flights, but turning and walking stay responsive.
    const steering=rig.transition||input.steering||rider||following&&(rig.tracking||rig.mount);
    const interval=reduce.matches?89:29;
    if(!steering&&!changed&&!dirty&&(live||detail?.tracking)&&now-last<interval){request();return}
    last=now;
    const {room,g}=state;
    const players=room?.players||[],marks=room?.marks||[];
    const who=following&&players.find(p=>p.id===following&&p.online&&p.view);
    if(following&&!who)stopFollowing();
    let tracking=false;
    const keyId=rider||who?.view?.[4];
    const time=g.tick+(live&&(!reduce.matches||keyId)?clamp((now-arrived)/STEP,0,1):0);
    const unit=keyId&&state.phase==='playing'&&g.drones.find(d=>d.id===keyId&&d.start<=time);
    if(rider&&!unit)view(false);
    const moving=!who&&input.step(now);
    if(unit){
      rig.ride(unit,fraction(g,unit,time),who?.view,input.busy||moving?0:dt);changed=true;
    }else if(who){
      rig.ride(null);
      const key=who.view.join('/');
      if(key!==rig.followKey||rig.tracking){
        rig.followKey=key;tracking=rig.tracking=rig.follow(who.view,false,now);changed=true;
      }
    }
    const update=changed||rig.transition||moving;
    if(update){
      rig.frameGame((!watching||land.marina)&&(state.phase==='countdown'||state.phase==='playing'));
      rig.update(now,dt);
      if(land.marina){
        // Edge arrows and floor labels trade places at the horizon.
        // Fade over that change instead of jumping across the skyline.
        if(rig.transition){
          const strength=clamp((Math.abs(rig.blend-.69)-.04)*6.5,0,1);
          container.style.setProperty('--markers',strength.toFixed(2));
        }else if(container.style.getPropertyValue('--markers'))container.style.removeProperty('--markers');
      }
      const animate=!!(rig.transition||moving||tracking||unit||now<movingUntil);
      const scaled=scene.render(rig,g,null,animate);
      clearTimeout(settle);
      if(scaled)settle=setTimeout(refresh,140);
      changed=false;
    }
    if(rig.ground&&room?.publish&&!rig.transition){
      const v=pack(rig.walk),key=v.join('/');
      if(key!==lastView){
        if(now-sentAt>=viewInterval){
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
    if(!el('loading').hidden){
      show('loading',false);show('navView',true);container.classList.add('presented');
      el('practice').disabled=el('ready').disabled=false;
    }
    const annotations={marks:lines,players:players.filter(p=>p.online&&p.id!==room.id&&p.id!==following),
      stick:input.stick,spot};
    picture(now,time,annotations);hud.render(rig,state,time,annotations,aim);
    dirty=false;
    if(rig.transition||moving||live||tracking)request();
  }
  // Browsers without stream decompression can still construct the same
  // district locally. The normal path uses one model for both cameras.
  async function districtView(next,signal){
    const [module,data]=await Promise.all([
      import('./skyline.js'),
      fetch(new URL('../data/marina.json',import.meta.url),{signal}).then(r=>{
        if(!r.ok)throw Error('City unavailable');return r.json();
      })
    ]);
    await pauseBuild(signal);
    const district=await module.prepareDistrict(data,()=>pauseBuild(signal));
    await pauseBuild(signal);
    return landscape(renderer,{...next,createScene:module.skyline,district,data},front);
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
      // A phone may reject a multisampled buffer under memory pressure.
      // Try the same 3D view without MSAA before keeping the relief map.
      const ctx=buffer.getContext('webgl2',{alpha:true,antialias:true})||
        buffer.getContext('webgl2',{alpha:true,antialias:false});
      renderer=ctx?device(buffer,ctx):null;
    }catch{renderer=null}
    return renderer;
  }
  // Let the browser paint the playable navigator before asking the GPU to
  // build the city. Keep handling room updates throughout shader compilation.
  const afterPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  // Make room for touch, the room clock and paints while geometry is built.
  // During a gesture let the existing map respond before starting a new layer.
  async function pauseBuild(signal){
    do{
      if(globalThis.scheduler?.yield)await scheduler.yield();
      else await new Promise(resolve=>setTimeout(resolve,0));
      if(signal.aborted||!renderer)throw Error('Map changed');
      if(!document.hidden&&!input?.busy&&!rig?.transition&&(!aim||aim.choosing))return;
      await afterPaint();
    }while(!signal.aborted);
    throw Error('Map changed');
  }
  buffer.addEventListener('webglcontextlost',()=>{
    renderer=null;fallback();
  },{once:true});
  new ResizeObserver(measure).observe(container);
  async function load(id){
    aborted?.abort();aborted=new AbortController();
    const {signal}=aborted;
    clearTimeout(settle);movingUntil=0;
    mapId=id;rider=featured=0;container.classList.remove('riding');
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
    // Never spend the countdown on a blank field, even after a map change.
    el('practice').disabled=el('ready').disabled=true;
    show('retryMap',false);show('loading',true);
    txt(loading.querySelector('b'),maps[id].name);
    txt(loading.querySelector('span'),id==='marina'?'Preparing the skyline…':'Preparing terrain…');
    try{
      const marina=id==='marina'?await import('./marina.js'):null;
      if(signal.aborted)return;
      const next=marina?await marina.loadMarina():await loadReach(true);
      if(signal.aborted)return;
      land=next;
      rig=cameraRig(land);
      hud=overlay(canvas,land,flags,pad);
      input=gestures(canvas,pad,rig,{
        tap,choose,unitAt:hud.unitAt,changed:moveCamera,drawing:()=>drawing,touch,submit:mark,
        preview:line=>{stroke=line;dirty=true;request()}
      });
      fallback();
      if(state?.phase==='setup'||state?.phase==='lobby')hint(maps[id].action,4800);
      let model;
      try{
        // Give the small map first use of the network. Once it can accept
        // taps, overlap fetching the city with WebGL context creation.
        const pending=marina&&renderer!==null&&typeof WebGL2RenderingContext==='function'&&
          typeof DecompressionStream==='function'&&marina.tableData(signal).catch(error=>{
            if(!signal.aborted)console.warn('Using the full skyline',error);
            return null;
          });
        await afterPaint();
        if(signal.aborted||!getDevice())return;
        if(marina){
          const table=await pending;
          if(signal.aborted||!renderer)return;
          if(table){
            await pauseBuild(signal);
            model=landscape(renderer,{...next,...table},front);
          }else model=await districtView(next,signal);
        }else{
          const detail=await reachDetail();
          await pauseBuild(signal);
          model=landscape(renderer,{...next,...detail},front);
        }
        if(model.prepare){
          await model.prepare(signal,rig.camera,pauseBuild);
          if(signal.aborted||!renderer){model.dispose();return}
        }
        // Only the compatibility renderer has a second set of water shaders.
        await pauseBuild(signal);
        const needsWater=model.warmWater&&(watching||large.matches||rig.ground);
        if(needsWater){
          await model.warmWater(signal);
          await pauseBuild(signal);
        }
        scene=model;lastLens='';container.dataset.render='gl';measure();
        if(model.warmWater&&!needsWater){
          await afterPaint();
          if(!signal.aborted&&scene===model&&renderer)await model.warmWater(signal);
        }
      }catch(error){
        if(model&&scene!==model)model.dispose();
        if(signal.aborted||!renderer)return;
        console.warn('Using the lighter renderer',error);
        if(!scene||scene===model)fallback();
      }
    }catch(error){
      if(signal.aborted)return;
      console.warn('Terrain could not load',error);
      txt(loading.querySelector('span'),'Map unavailable. Check your connection.');
      show('retryMap',true);
    }finally{
      if(!signal.aborted)finishFirstMap();
    }
  }
  function controls(){
    el('retryMap').onclick=()=>load(mapId);
    source.onchange=()=>{pinned=source.value;dirty=true;request()};
    lens.onclick=()=>{
      if(lensActor)return follow(lensActor);
      const unit=featured&&state.g.drones.find(d=>d.id===featured);
      if(unit)return rideUnit(unit);
      if(!rig.ground)rig.visit(state.focus);
      view(!rig.ground);
    };
    wide.addEventListener('change',refresh);
    large.addEventListener('change',refresh);
    el('fieldView').onclick=()=>{if(!rig.ground)view(true)};
    el('table').onclick=()=>rig.ground?view(false):el('resetView').click();
    el('draw').onclick=()=>tool(!drawing);
    el('clearMark').onclick=()=>mark([]);
    el('resetView').onclick=()=>{if(rider)view(false);else{input.clear();touch();tool(false);rig.reset(state.focus);refresh()}};
    el('unfollow').onclick=()=>rider?view(false):stopFollowing();
    el('placePin').onclick=()=>{if(spot)mark(spot.map(v=>Math.round(v*999)))};
    el('enterHere').onclick=()=>{
      if(!spot)return;
      const p=spot,dist=land.sites.map(site=>distance(site,p));
      pick(dist.indexOf(Math.min(...dist)));view(true,p);
    };
    flags.forEach((flag,i)=>flag.onclick=e=>{if(e.detail===0)choose(i)});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){lastView='';measure()}});
    document.addEventListener('keydown',e=>{
      if(document.querySelector('dialog[open]')||e.target.matches('input,select'))return;
      if(e.key==='Escape'){if(rider)view(false);else{tool(false);stopFollowing();closeSpot()}}
    });
  }
  controls();
  function draw(g,phase,focus,side,paused=false,room){
    if(g.tick!==state?.g.tick||phase!==state?.phase||state?.lastTick!==g.tick)arrived=performance.now();
    if(room?.key!==state?.room?.key){
      if(rig&&phase==='setup'&&state){
        // Returning to the menu ends the ride, walk and custom zoom.
        // A view chosen in setup still carries into the new match.
        if(rig.ground||rig.transition)view(false);
        rig.toggle(false,focus,true);
        rig.reset(focus);
        container.style.removeProperty('--markers');
      }else if(rider&&rig)view(false);
      personal=[];stopFollowing();lastView='';pinned='';featured=0;
      if(rig)tool(false);
    }
    if(phase!==state?.phase){
      changed=true;
      if(phase==='playing'||phase==='countdown')loadPieces().then(()=>{dirty=true;request()});
    }
    if(phase!==state?.phase&&phase==='countdown')hint('');
    if(rig?.ground&&room.map===mapId&&focus!==state?.focus&&!following){rig.visit(focus);changed=true}
    if(room?.publish&&lastView&&!room.players.find(p=>p.id===room.id)?.view&&performance.now()-sentAt>900)lastView='';
    state={g,phase,focus,side,paused,room,lastTick:g.tick};
    if(room.map!==mapId&&phase!=='connecting')load(room.map);
    const key=isShow(g)?'stage/'+g.lanes[0].hp:g.lanes.map(b=>Number(!!b.hp)).join('');
    if(key!==lastLamp){changed=true;lastLamp=key}
    flags.forEach((flag,i)=>{
      flag.hidden=!g.lanes[i];
      if(flag.hidden)return;
      const hp=g.lanes[i].hp,active=focus===i;
      const key=[mapId,hp,active].join('/');
      if(flag.dataset.key===key)return;
      flag.dataset.key=key;
      flag.setAttribute('aria-pressed',String(active));
      flag.setAttribute('aria-label',laneName(g,i)+', '+(hp?hp+' of '+maxLights(g)+' lights':isShow(g)?'dark':'flipped'));
      flag.classList.toggle('claimed',!hp);
      flag.querySelector('span').textContent=laneName(g,i)+(isShow(g)?' · '+hp:'');
      flag.querySelector('i').style.setProperty('--health',(hp?hp/maxLights(g):isShow(g)?0:1)*100+'%');
    });
    dirty=true;request();
  }
  // Keep cards tappable throughout entry and exit. A held card can also
  // start moving before a camera transition ends.
  draw.busy=()=>!!input?.busy;
  draw.target=(x,y,card,previous)=>{
    if(!hud||!rig||draw.busy())return;
    const hit=document.elementFromPoint(x,y);
    if(!hit||!container.contains(hit)||hit.closest('#navView,#walkPad,#mapCredit,#spot,#unfollow'))return;
    if(document.body.classList.contains('compactPlay')&&y<container.getBoundingClientRect().top+52)return;
    if(isShow(state.g)&&cards[card].team){
      if(rider||rig.ground||rig.transition)return;
      const rect=canvas.getBoundingClientRect();
      const pad=hud.dockAt(x-rect.left,y-rect.top,previous);
      return pad===undefined?undefined:{lane:0,pad};
    }
    if(rider)return {lane:state.focus};
    // While the view is travelling, only a labelled beacon is unambiguous.
    if(rig.transition){
      const lane=flags.indexOf(hit.closest('.beacon'));
      return lane<0?undefined:{lane};
    }
    const rect=canvas.getBoundingClientRect();
    return hud.target(x-rect.left,y-rect.top,card,rig.ground,previous);
  };
  draw.preview=value=>{
    if(value&&!aim){
      // Hold the target still while a card is being placed.
      if(!rig?.ground)input?.clear();
      if(drawing)tool(false);else touch();
    }
    aim=value;
    flags.forEach((flag,i)=>{
      const hover=aim?.lane===i&&!(isShow(state.g)&&aim.team);
      flag.classList.toggle('dropTarget',hover&&aim.valid);
      flag.classList.toggle('dropBlocked',hover&&!aim.valid);
    });
    dirty=true;request();
  };
  draw.follow=follow;
  draw.refresh=refresh;
  draw.reconnected=()=>{lastView='';sentAt=-Infinity;request()};
  return draw;
}
