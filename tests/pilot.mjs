// Run the shipping pilot UI, city, collision grid, drone and cameras. The
// browser surfaces below never open a socket, request a camera or draw pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {setTimeout as delay} from 'node:timers';
import {raceGates} from '../public/js/race.js';

function controls(html){
  const ctx=new Proxy({}, {get:(o,k)=>o[k]??(()=>ctx)});
  function element(tag,attrs=''){
    const children=new Map(),classes=new Set();
    const values=new Map([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([,k,v])=>[k,v]));
    if(/\bhidden\b/.test(attrs))values.set('hidden','');
    return {
      tagName:tag.toUpperCase(),style:{setProperty(k,v){this[k]=v}},dataset:{},textContent:'',
      hidden:/\bhidden\b/.test(attrs),disabled:/\bdisabled\b/.test(attrs),
      classList:{add:s=>classes.add(s),remove:s=>classes.delete(s),contains:s=>classes.has(s),
        toggle(s,on=!classes.has(s)){if(on)classes.add(s);else classes.delete(s);return on}},
      querySelector(sel){if(!children.has(sel))children.set(sel,element(sel));return children.get(sel)},
      cloneNode(){return element(tag,attrs)},
      get firstElementChild(){return this.querySelector('div')},
      setAttribute:(k,v)=>values.set(k,String(v)),getAttribute:k=>values.get(k),
      toggleAttribute(k,on=!values.has(k)){if(on)values.set(k,'');else values.delete(k);return on},
      removeAttribute:k=>values.delete(k),hasAttribute:k=>values.has(k),
      getContext:()=>ctx,getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),
      setPointerCapture(){},releasePointerCapture(){},blur(){},remove(){},
      childNodes:[],append(...els){this.childNodes.push(...els)},replaceChildren(...els){this.childNodes=els},
      addEventListener(evt,cb){this['on'+evt]=cb},
      click(){assert.ok(!this.disabled);this.onclick({preventDefault(){},target:this})},
      showModal(){this.open=true},close(){this.open=false}
    };
  }
  // Only provide IDs and mission choices that really exist in the pilot HTML.
  const ids=new Map(),missions=[];
  for(const [,tag,attrs] of html.matchAll(/<(\w+)\b([^>]*)>/g)){
    const id=attrs.match(/\bid="([^"]+)"/)?.[1],mission=attrs.match(/data-mission="([^"]+)"/)?.[1];
    if(!id&&!mission)continue;
    const el=element(tag,attrs);
    if(id){el.id=id;ids.set(id,el)}
    if(mission){el.dataset.mission=mission;missions.push(el)}
  }
  return {body:element('body'),hidden:false,createElement:element,getElementById:id=>ids.get(id),
    querySelector:sel=>sel[0]==='#'?ids.get(sel.slice(1)):element(sel),
    querySelectorAll:sel=>sel==='[data-mission]'?missions:[],addEventListener(){},removeEventListener(){},dispatchEvent(){}};
}

for(const standalone of [false,true]) test((standalone?'Web':'Event')+' pilot flies the bay, orbits the tabletop and completes a race',async t=>{
  const asset=path=>new URL((standalone?'../web/':'../public/')+path.replace(/^\//,''),import.meta.url);
  const read=path=>readFileSync(asset(path),'utf8');
  const html=read(standalone?'index.html':'fly.html'),document=controls(html),$=document.getElementById;
  const queue=[],handlers={},connections=[],storage=new Map();
  let camera,scene,frames=0,mediaRequests=0,allocations=0,viewport;
  const fence={},gpuCalls=[];
  let contextLost=false,loseDuringDraw=false;
  class Renderer{
    constructor({canvas}){assert.equal(canvas,$('sky'));this.domElement=canvas}
    setDrawingBufferSize(w,h,dpr){
      allocations++;
      this.domElement.width=w*dpr;this.domElement.height=h*dpr;
    }
    setViewport(x,y,w,h){
      assert.ok(w>0&&h>0&&w<=this.domElement.width&&h<=this.domElement.height);
      viewport=[x,y,w,h];
    }
    compile(visible,c,world){
      assert.equal(frames,0);
      assert.equal($('launch').disabled,true);
      assert.ok(visible.children.includes(world.getObjectByName('buildings')));
      assert.ok(!visible.children.includes(world.getObjectByName('D')));
      assert.ok(visible.children.every(mesh=>mesh.parent!==visible));
    }
    getContext(){
      return {
        SYNC_GPU_COMMANDS_COMPLETE:37143,TIMEOUT_EXPIRED:37147,
        isContextLost:()=>contextLost,
        fenceSync(condition,flags){
          assert.equal(condition,this.SYNC_GPU_COMMANDS_COMPLETE);assert.equal(flags,0);
          gpuCalls.push('fence');return fence;
        },
        flush(){gpuCalls.push('flush')},
        clientWaitSync(sync,flags,timeout){
          assert.equal(sync,fence);assert.equal(flags,0);assert.equal(timeout,0);
          gpuCalls.push('poll');return this.TIMEOUT_EXPIRED;
        },
        deleteSync(sync){assert.equal(sync,fence);gpuCalls.push('delete')}
      };
    }
    setClearAlpha(){}
    render(s,c){
      assert.ok(!contextLost,'no shader queries after loss, even before event delivery');
      if(loseDuringDraw){
        loseDuringDraw=false;
        contextLost=true;
        throw new TypeError('Driver returned a null shader log during loss');
      }
      scene=s;camera=c;frames++;
      camera.updateMatrixWorld();
      assert.ok(camera.projectionMatrix.elements.every(Number.isFinite));
      assert.ok(camera.matrixWorld.elements.every(Number.isFinite));
    }
  }
  class Socket{
    static OPEN=1;
    readyState=1;
    constructor(){connections.push(this)}
    send(data){this.message=JSON.parse(data)}
    close(){this.readyState=3}
  }
  const globals={
    document,window:globalThis,__THREE__:undefined,innerWidth:390,innerHeight:844,devicePixelRatio:1,
    location:new URL('https://pilot.invalid/'+(standalone?'ar/':'fly')+'?room=TEST27&quality=low'),isSecureContext:true,
    navigator:{vibrate(){},mediaDevices:{getUserMedia(){mediaRequests++;throw new DOMException('Blocked','NotAllowedError')}}},
    matchMedia:q=>({matches:q.includes('coarse')||q.includes('max-width: 760px')}),WebSocket:Socket,PilotRenderer:Renderer,
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,String(v))},
    fetch:async path=>{assert.match(path,standalone?/^\.\/data\/\w+\.json$/:/^\/data\/\w+\.json$/);return {ok:true,json:async()=>JSON.parse(read(path))}},
    scheduler:{postTask:async cb=>{assert.equal($('launch').disabled,true);cb()}},
    requestAnimationFrame:cb=>queue.push(cb),setTimeout:(cb,ms)=>delay(cb,ms).unref(),
    addEventListener:(type,cb)=>{(handlers[type]??=[]).push(cb)},
    removeEventListener:(type,cb)=>{handlers[type]=handlers[type]?.filter(f=>f!==cb)}
  };
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
    Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  }
  const imports=JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  const wrapped='export * from "'+asset(imports.three).href+'";export const WebGLRenderer=globalThis.PilotRenderer;';
  const hooks=registerHooks({resolve(name,context,next){
    if(name==='three')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(wrapped)};
    if(Object.hasOwn(imports,name))return {shortCircuit:true,url:asset(imports[name]).href};
    return next(name,context);
  }});
  t.after(()=>hooks.deregister());
  await import(standalone?'../web/skyport/fly.js':'../public/js/fly.js');
  if(standalone){
    assert.equal($('launch').disabled,true);
    assert.equal($('missions').inert,false);
    queue.shift()(0);
    queue.shift()(16);
    // Both the map geometry and waterfront yield to touch input before
    // shader preparation. Launch must stay locked through these frames.
    for(const ms of [32,48]){
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal($('launch').disabled,true);
      assert.equal($('fault').hidden,true,$('fault').textContent);
      queue.shift()(ms);
    }
    // Simulate a busy GPU which never reports ready before its first draw.
    // One frame past the budget must release the fence and enable launch.
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(gpuCalls,['fence','flush','poll']);
    assert.equal($('launch').disabled,true);
    queue.shift()(performance.now()+1500);
  }
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(gpuCalls,standalone?['fence','flush','poll','delete']:[]);
  assert.equal($('fault').hidden,true,$('fault').textContent);
  assert.equal($('launch').disabled,false);
  if(standalone){
    assert.equal(document.body.classList.contains('daylight'),true);
    for(const id of ['light','tourTime','hangarTime']){
      assert.equal($(id).getAttribute('aria-label'),'Switch to dusk');
      assert.equal($(id).querySelector('use').getAttribute('href'),'#moon');
    }
  }
  assert.equal(frames,1);
  assert.ok(scene.getObjectByName('buildings'));
  const drone=scene.getObjectByName('D');
  assert.equal(drone?.visible,!standalone);

  let now=performance.now();
  function step(n=1,ms=1000/60,draws=n){
    const expected=frames+draws;
    while(n--){
      assert.equal(queue.length,1,'one animation loop across launches');
      queue.shift()(now+=ms);
    }
    if(draws!==null)assert.equal(frames,expected);
    assert.equal(camera.aspect,innerWidth/innerHeight);
  }
  const key=code=>{for(const evt of ['keydown','keyup'])for(const cb of handlers[evt])cb({code,preventDefault(){}})};
  const choices=document.querySelectorAll('[data-mission]');
  function launch(id,submitter=$('launch')){
    const choice=choices.find(el=>el.dataset.mission===id);
    choice.click();
    assert.equal(choice.getAttribute('aria-pressed'),'true');
    $('flightForm').onsubmit({submitter,preventDefault(){}});
    step();
    assert.equal($('hangar').hidden,true);
    assert.equal($('hud').hidden,false);
  }
  function landed(){
    step();
    assert.equal($('hangar').hidden,false);
    assert.equal($('hud').hidden,true);
    assert.equal($('toast').hidden,true,'flight messages must close on return to the hangar');
    assert.ok(connections.every(c=>c.readyState===3));
  }
  if(!standalone)$('callsign').value='Kite 27';
  else{
    assert.equal($('launch').querySelector('span').textContent,'Start tour');
    assert.equal(choices[0].dataset.mission,'tour');
    assert.equal(choices[0].getAttribute('aria-pressed'),'true');
    assert.ok(html.indexOf('id="launch"')<html.indexOf('id="launchAR"'),'camera always needs a deliberate tap');
    assert.equal($('learn').disabled,false);
    step(120,1000/60,60);
    assert.ok(document.body.classList.contains('mapPreview'));
    assert.ok(scene.getObjectByName('Floating bay').visible);
    assert.equal(drone.visible,false);
    // Check the rendered camera, including the sign of both axes, before
    // the user enters Map Tour. The drone preview has a separate turntable.
    const dial=$('turntable'),start=camera.position.clone();
    const angles=()=>{
      const v=camera.getWorldDirection(camera.position.clone());
      return [Math.atan2(-v.x,-v.z),Math.asin(-v.y)];
    };
    const [homeYaw]=angles();
    for(const cb of handlers.pointermove)cb({target:dial,pointerType:'mouse',clientX:320,clientY:280});
    step(12);
    const [yaw,elevation]=angles();
    assert.ok(yaw<homeYaw,'the mouse preview follows the same direction as the drag');
    dial.onpointerdown({pointerId:3,button:0,clientX:320,clientY:280});
    dial.onpointermove({pointerId:3,clientX:420,clientY:340});
    dial.onpointerup({type:'pointerup',pointerId:3});
    dial.onpointerleave();
    step(80,1000/60,null); // glide at full cadence, then settle to idle
    const [turned,raised]=angles();
    assert.ok(Math.abs(turned-yaw+.6)<1e-5&&Math.abs(raised-elevation-.3)<1e-5);
    dial.onkeydown({code:'Home',preventDefault(){}});step();
    assert.ok(camera.position.distanceTo(start)<.01);
    dial.onkeydown({code:'ArrowRight',preventDefault(){}});step(2);
    assert.ok(angles()[0]<homeYaw);
    choices.find(el=>el.dataset.mission==='race').click();step();
    assert.equal(dial.getAttribute('aria-valuenow'),'0');
    assert.equal($('launch').querySelector('span').textContent,'Fly in 3D');
    assert.equal($('launchAR').disabled,false);
    assert.equal(drone.visible,true);
    assert.ok(!scene.getObjectByName('Floating bay').visible);
  }
  launch(standalone?'race':'explore');
  assert.equal($('table').getAttribute('aria-pressed'),'false');
  assert.equal(allocations,1);
  assert.deepEqual(viewport,[0,0,390,844]);
  globalThis.innerHeight=710;step();
  assert.deepEqual(viewport,[0,0,390,710]);
  globalThis.innerWidth=844;globalThis.innerHeight=390;step();
  assert.deepEqual(viewport,[0,0,844,390]);
  globalThis.innerWidth=390;globalThis.innerHeight=844;step();
  assert.equal(allocations,1,'toolbar and rotation keep the live drawing buffer');
  if(standalone){
    assert.equal($('hud').classList.contains('racing'),true);
    assert.equal($('raceTrack').hidden,false);
    assert.equal(mediaRequests,0);
    const before=frames;
    const objective=$('objective').textContent;
    // Chromium can lose graphics mid-draw, before the loss event
    // interrupts the frame queue. Recovery must not require a reload.
    loseDuringDraw=true;
    queue.shift()(now+=16);
    assert.ok(contextLost);
    queue.shift()(now+=16);
    let prevent=false;
    $('sky').onwebglcontextlost({preventDefault(){prevent=true}});
    assert.equal(prevent,true);
    assert.equal($('restoreScene').open,true);
    assert.equal($('restartScene').hidden,true);
    for(let i=0;i<3;i++)queue.shift()(now+=50);
    assert.equal(frames,before,'no rendering into a lost context');
    viewport=undefined;
    contextLost=false;
    $('sky').onwebglcontextrestored();
    step();
    assert.equal($('restoreScene').open,false);
    assert.equal($('objective').textContent,objective);
    assert.deepEqual(viewport,[0,0,390,844]);
    assert.equal(allocations,1,'restoring the viewport does not resize the canvas');
  }
  assert.equal($('identity').textContent,standalone?'Pilot':'Kite 27');
  assert.match($('objective').textContent,standalone?/Bay straight/:/ArtScience/);
  if(standalone)assert.equal(connections.length,0);
  else{
    const socket=connections.at(-1);
    socket.onopen();
    assert.equal(socket.message.room,'TEST27');
    assert.equal(socket.message.mission,'explore');
  }
  const mode=()=>$('view').querySelector('span').textContent;
  assert.equal(mode(),'Chase');
  $('view').click();step();
  assert.equal(mode(),'Cockpit');
  assert.equal(drone.visible,false);
  key('KeyC');step();
  assert.equal(mode(),'Orbit');
  assert.equal(drone.visible,true);
  $('face').click();$('light').click();step();
  if(standalone){
    assert.equal(document.body.classList.contains('daylight'),false);
    assert.equal($('light').getAttribute('aria-label'),'Switch to daylight');
    $('light').click();step();
  }

  // Rotate the model, recenter, and switch back without moving the aircraft.
  const sky=$('sky'),hover=drone.position.clone();
  $('table').click();step();
  assert.equal($('table').getAttribute('aria-pressed'),'true');
  assert.equal($('tableTools').hidden,false);
  assert.equal($('cameraToggle').getAttribute('aria-pressed'),'false');
  assert.equal($('plot').hasAttribute('hidden'),false);
  assert.match($('plotPilot').getAttribute('transform'),/^translate\(/);
  if(standalone){
    assert.equal($('followTable').getAttribute('aria-pressed'),'true');
    $('centerTable').click();step();
  }
  const home=camera.position.clone();
  sky.onpointerdown({pointerId:5,clientX:150,clientY:200});
  sky.onpointermove({pointerId:5,clientX:280,clientY:220});
  sky.onpointerup({pointerId:5});
  step();
  const firstTurn=home.distanceTo(camera.position);
  assert.ok(firstTurn>0,'the table starts turning on the next frame');
  step(8);
  assert.ok(home.distanceTo(camera.position)>firstTurn,'the turn eases into the requested angle');
  assert.ok(home.distanceTo(camera.position)>100);
  if(standalone){
    const {frame,tablePilot}=drone.userData;
    assert.equal(tablePilot.value,true);
    assert.equal(frame.position.length(),0,'roofs and pilot share the same depth buffer');
    assert.equal(drone.userData.halo.visible,false,'no separate halo in front of the city');
    assert.equal($('stickAxis').textContent,'Move');
    assert.equal($('faceLabel').textContent,'Line up');
    assert.doesNotMatch(html,/<g id="plotPilot"><circle/,'no badge covers the aircraft');
    $('centerTable').click();step();
    assert.ok(home.distanceTo(camera.position)<.01);
    assert.ok(hover.distanceTo(drone.position)<.01);
    sky.onpointerdown({pointerId:6,clientX:150,clientY:200});
    sky.onpointermove({pointerId:6,clientX:280,clientY:220});
    sky.onpointerup({pointerId:6});step();
    const pick=id=>$('modeChoices').childNodes.find(b=>b.id==='play-'+id);
    const games=['tour','race','sprint'];
    assert.deepEqual(choices.map(c=>c.dataset.mission),games);
    assert.deepEqual($('modeChoices').childNodes.map(b=>b.id),games.map(id=>'play-'+id));
    $('hudToggle').click();
    for(const [id,title] of [['tour',/Marina Bay/],['race',/Bay straight/]]){
      $('switchMode').click();
      assert.equal($('modePicker').open,true);
      assert.equal($('modeChoices').childNodes.filter(b=>b.getAttribute('aria-pressed')==='true').length,1);
      key('KeyT');key('Escape');step();
      assert.equal($('hangar').hidden,true);
      assert.equal($('tableTools').hidden,false);
      pick(id).click();step();
      assert.equal($('modePicker').open,false);
      assert.match($(id==='tour'?'mapPlace':'objective').textContent,title);
      assert.equal($('hud').classList.contains('compact'),true);
      assert.equal($('hud').classList.contains('exploring'),id!=='race');
      assert.equal($('face').hasAttribute('aria-describedby'),false);
      if(id==='race'){
        assert.equal($('raceTrack').hidden,false);
        assert.equal($('tableTools').hidden,true);
        assert.equal(mode(),'Chase');
        assert.match($('action').textContent,/right stick/);
        $('flightMenu').click();step();
        assert.equal($('flightPanel').open,true);
        key('Escape');key('KeyT');
        step(30,1000/60,6); // at most one draw every 80 ms while paused
        assert.equal($('tableTools').hidden,true);
        $('resumePanel').click();step();
        assert.equal($('flightPanel').open,false);
      }else if(id==='tour'){
        assert.ok($('hud').classList.contains('touring'));
        assert.equal(drone.visible,false);
        const overview=camera.position.clone();
        step(120,1000/60,60);
        step(80,80);
        assert.equal(overview.distanceTo(camera.position),0);
        $('mapNext').click();step();
        assert.equal($('mapPlace').textContent,'Helix Bridge');
        assert.ok(overview.distanceTo(camera.position)>100);
        $('mapFilm').click();step();
        assert.equal($('locationName').textContent,'Helix Bridge');
        $('endTour').click();step();
        assert.equal($('mapPlace').textContent,'Helix Bridge');
        key('KeyR');step();
        assert.equal($('mapPlace').textContent,'Marina Bay');
      }
      assert.equal($('countdown').hidden,true);
      assert.equal($('round').textContent,id==='race'?'3 pilots':'');
      assert.equal(choices.find(c=>c.dataset.mission===id).getAttribute('aria-pressed'),'true');
    }
    assert.equal(mediaRequests,0);
    const stopped=drone.position.clone();
    key('KeyM');step(20,1000/60,4);
    assert.ok(stopped.distanceTo(drone.position)<.001,'the picker pauses the race');
    assert.equal(pick('race').getAttribute('aria-pressed'),'true');
    $('resumeFlight').click();
    $('hudToggle').click();
    $('table').click();step();
  }else{
    $('centerTable').click();step();
    assert.ok(home.distanceTo(camera.position)<.01);
    assert.ok(hover.distanceTo(drone.position)<.01);
  }
  key('KeyT');step();
  assert.equal($('tableTools').hidden,true);
  assert.ok(!camera.view?.enabled);
  assert.equal(drone.userData.frame.position.length(),0);
  assert.equal(drone.userData.frame.scale.x,1);
  if(standalone)assert.equal($('stickAxis').textContent,'Pitch / Roll');
  assert.equal(drone.userData.tablePilot.value,false);
  if(standalone){
    // Start another normal flight to test automatic compact mode on first input.
    $('exit').click();landed();launch('race');
  }

  const down=pointerId=>({pointerId,clientX:50,clientY:14,preventDefault(){}});
  const start=drone.position.clone();
  $('left').onpointerdown(down(1));
  $('right').onpointerdown(down(2));
  if(standalone)step(31,100); // Race countdown
  step(30);
  assert.ok(drone.position.y>start.y+5);
  assert.ok(Math.hypot(drone.position.x-start.x,drone.position.z-start.z)>10);
  if(standalone){
    assert.equal($('hudToggle').getAttribute('aria-expanded'),'false');
    assert.equal($('hud').classList.contains('compact'),true);
    for(const id of ['left','right']){
      assert.ok($(id).classList.contains('deflected'));
      assert.equal($(id).style['--travel'],1);
      assert.equal($(id).style['--y'],-1);
    }
  }
  $('left').onpointercancel(down(1));
  $('right').onpointerup(down(2));
  step(65);
  assert.equal(Number($('speed').textContent),0);
  if(standalone){
    for(const id of ['left','right']){
      assert.equal($(id).classList.contains('deflected'),false);
      assert.equal($(id).style['--travel'],0);
    }
    key('KeyH');step();
    assert.equal($('hudToggle').getAttribute('aria-expanded'),'true');
    $('right').onpointerdown(down(7));step(2);
    assert.equal($('hud').classList.contains('compact'),false,'explicitly restored details stay visible');
    for(const cb of handlers.blur)cb();
    assert.equal($('right').style['--travel'],0);
    $('hudToggle').click();
    assert.equal($('hud').classList.contains('compact'),true);
  }
  $('exit').click();
  if(standalone){
    assert.ok($('leaveFlight').open);
    $('stay').click();step();
    assert.equal($('hangar').hidden,true);
    key('Escape');
    assert.ok($('leaveFlight').open);
    $('quit').click();
  }
  landed();
  if(standalone){
    launch('tour');
    assert.equal($('launch').querySelector('span').textContent,'Start tour');
    key('ArrowLeft');step();
    assert.equal($('mapPlace').textContent,'Fullerton Bay');
    key('Escape');landed();
  }else{
    launch('delivery');
    assert.equal(mode(),'Chase');
    assert.match($('objective').textContent,/SkyPark/);
    assert.equal(Number($('alt').textContent),125);
    key('Escape');landed();
    launch('tag');step();
    assert.match($('objective').textContent,/practice drone/i);
    $('exit').click();landed();
  }
  const before=connections.length;
  assert.equal(mediaRequests,0,'normal flight and tabletop do not open a camera');
  if(standalone){
    assert.equal(before,0,'the static app must never join the relay');
    assert.equal($('launchAR').disabled,false);
    launch('tour',$('launchAR'));
    assert.equal(mediaRequests,1,'Start AR requests the camera in the submit gesture');
    await new Promise(resolve=>setImmediate(resolve));
    assert.match($('toast').textContent,/Allow camera/);
    assert.equal($('cameraToggle').getAttribute('aria-pressed'),'false');
    assert.equal(document.body.classList.contains('cameraPending'),false);
    assert.equal($('cameraToggle').querySelector('use').getAttribute('href'),'#camera');
    assert.equal($('tableTools').hidden,false);
    $('exit').click();landed();
    launch('race');
    const rival=scene.getObjectByName('Kite');
    const echo=scene.getObjectByName('Echo');
    const start=rival.position.clone(),leftStart=echo.position.clone();
    assert.ok(leftStart.distanceTo(start)>40);
    const colors=['--you','--kite','--echo'].map(id=>$('raceTrack').style[id]);
    assert.ok(colors.every(Boolean));
    assert.equal(new Set(colors).size,3);
    step(42,100);
    assert.equal($('round').textContent,'3 pilots');
    assert.equal(start.distanceTo(rival.position),0);
    assert.equal(leftStart.distanceTo(echo.position),0);
    $('right').onpointerdown(down(5));step(10,100);
    $('flightMenu').click();step(30,100);
    assert.ok($('flightPanel').open);
    assert.equal($('right').style['--travel'],0);
    const counter=$('round').textContent;
    assert.match(counter,/Start in/);
    $('resumePanel').click();step(1,100);
    assert.equal($('round').textContent,counter);
    $('right').onpointerdown(down(6));
    for(let gate=1;gate<=raceGates.length;gate++){
      for(let i=0;i<110&&Number($('score').textContent)<gate*100;i++)step(1,100);
      assert.equal(Number($('score').textContent),gate*100);
      if(gate===1){
        const position=drone.position.clone(),other=rival.position.clone(),outer=echo.position.clone();
        $('switchMode').click();step(30,100);
        assert.equal(drone.position.distanceTo(position),0);
        assert.equal(rival.position.distanceTo(other),0);
        assert.equal(echo.position.distanceTo(outer),0);
        $('modeChoices').childNodes.find(b=>b.id==='play-race').click();step();
        assert.equal(Number($('score').textContent),100,'the current mode resumes the race');
        $('right').onpointerdown(down(6));
      }
      if(gate<raceGates.length)$('face').click();
    }
    assert.equal($('complete').open,true);
    assert.equal($('result').textContent,'You won!');
    assert.equal($('nextRace').hidden,true);
    assert.equal($('again').querySelector('span').textContent,'Rematch');
    assert.equal($('splits').hidden,false);
    assert.equal($('splits').childNodes.length,12);
    assert.match($('lapBest').textContent,/New best/);
    assert.equal($('medalTargets').childNodes.length,3);
    $('again').click();step();
    assert.equal(rival.parent,null);
    assert.equal(echo.parent,null);
    assert.equal(Number($('score').textContent),0);
    assert.equal($('round').textContent,'3 pilots');
    assert.ok(start.distanceTo(scene.getObjectByName('Kite').position)<.01);
    $('right').onpointerdown(down(7));step(1,100);$('right').onpointerup(down(7));
    assert.ok(leftStart.distanceTo(scene.getObjectByName('Echo').position)<.01);
    step(990,100);
    assert.match($('result').textContent,/^(Echo|Kite) wins$/);
    assert.equal($('splits').hidden,true);
    assert.match($('lapBest').textContent,/Personal best/);
    $('change').click();landed();
    assert.equal(scene.getObjectByName('Kite'),undefined);
    assert.equal($('raceTrack').hidden,true);
    assert.equal(scene.getObjectByName('Echo'),undefined);
    assert.equal($('kiteBadge').hidden,true);
    assert.equal($('echoBadge').hidden,true);
    assert.equal(connections.length,before);
    assert.equal(mediaRequests,1);
    return;
  }
  $('startTable').click();
  launch('sprint');
  assert.equal($('tableTools').hidden,false);
  assert.match($('mode').textContent,/Sprint/i);
  assert.equal($('countdown').hidden,false);
  step(48,100);
  assert.match($('countdown').textContent,/Push forward/);
  assert.equal($('round').textContent,'0:00.00');
  $('right').onpointerdown(down(3));
  step(20,100);
  assert.equal(Number($('speed').textContent),0,'hold still during countdown');
  step(84,100);
  $('right').onpointerup(down(3));
  assert.equal($('countdown').hidden,true);
  assert.equal(Number($('score').textContent),100,'held forward through gate one');
  // Fly the other seven gates via the UI. Release to brake, face the next
  // target, then hold forward. Never set the drone's pose or mission state.
  for(let gate=2;gate<=8;gate++){
    step(7,100);
    $('face').click();
    step(21,100);
    $('right').onpointerdown(down(3));
    for(let i=0;i<115 && Number($('score').textContent)<gate*100;i++)step(1,100);
    $('right').onpointerup(down(3));
    assert.equal(Number($('score').textContent),gate*100,'gate '+gate);
  }
  assert.equal($('complete').open,true);
  assert.equal($('splits').childNodes.length,8);
  assert.match($('summary').textContent,/personal best/i);
  $('again').click();step();
  assert.equal($('complete').open,false);
  assert.equal(Number($('score').textContent),0);
  const ghost=scene.getObjectByName('Personal best');
  assert.ok(ghost&&!ghost.visible);
  $('right').onpointerdown(down(4));
  step(1,100);
  $('right').onpointerup(down(4));
  step(45,100);
  assert.equal(ghost.visible,true,'saved ghost moves beyond the stationary pilot');
  assert.equal(connections.length,before,'a solo sprint must stay off the relay');
  $('exit').click();landed();
  assert.equal(ghost.parent,null);
  assert.equal(mediaRequests,0,'a replay does not silently re-request the camera');
});
