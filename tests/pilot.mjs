// Run the shipping pilot UI, city, collision grid, drone and cameras. The
// browser surfaces below never open a socket, request a camera or draw pixels.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {setTimeout as delay} from 'node:timers';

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
    async compileAsync(visible,c,world){
      assert.equal(frames,0);
      assert.equal($('launch').disabled,true);
      assert.ok(visible.children.includes(world.getObjectByName('buildings')));
      assert.ok(!visible.children.includes(world.getObjectByName('D')));
      assert.ok(visible.children.every(mesh=>mesh.parent!==visible));
    }
    setClearAlpha(){}
    render(s,c){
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
  }
  await new Promise(resolve=>setImmediate(resolve));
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
  function step(n=1,ms=1000/60){
    const expected=frames+n;
    while(n--){
      assert.equal(queue.length,1,'one animation loop across launches');
      queue.shift()(now+=ms);
    }
    assert.equal(frames,expected);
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
    choices.find(el=>el.dataset.mission==='explore').click();step();
    const start=drone.position.clone();
    assert.equal($('launch').querySelector('span').textContent,'Explore map');
    assert.ok(document.body.classList.contains('mapPreview'));
    step(8,50);
    assert.ok(start.distanceTo(drone.position)>20,'the hangar shows the moving aircraft');
  }
  launch('explore');
  assert.equal($('hud').classList.contains('exploring'),standalone);
  if(standalone){
    assert.equal($('exploreDock').hidden,false);
    assert.ok(scene.getObjectByName('Floating bay').visible);
    assert.equal($('plot').hasAttribute('hidden'),true);
    assert.equal($('table').getAttribute('aria-pressed'),'true');
    assert.equal($('pauseGuide').getAttribute('aria-label'),'Pause guided flight');
    $('pauseGuide').click();
    const held=drone.position.clone();
    step(10,70);
    assert.ok(held.distanceTo(drone.position)<.001);
    assert.equal($('pauseGuide').getAttribute('aria-label'),'Resume guided flight');
    const fleet=[drone,...[2,3,4].map(i=>scene.getObjectByName('Bay '+i))];
    const places=fleet.map(m=>m.position.clone());
    assert.equal(new Set(places.map(p=>p.toArray().join())).size,4);
    $('rideGuide').click();step();
    assert.equal(drone.visible,false);
    assert.equal(camera.fov,62);
    assert.ok(camera.position.distanceTo(held)<5.01);
    const forward=camera.quaternion.clone();
    $('sky').onpointerdown({pointerId:7,clientX:130,clientY:240});
    $('sky').onpointermove({pointerId:7,clientX:220,clientY:250});
    $('sky').onpointerup({pointerId:7,clientX:220,clientY:250});step();
    assert.ok(camera.quaternion.angleTo(forward)>.1);
    $('centerGuide').click();step();
    assert.ok(camera.quaternion.angleTo(forward)<.001);
    $('rideGuide').click();step();
    assert.ok(fleet.every((m,i)=>m.visible&&m.position.distanceTo(places[i])<.001));
    $('pauseGuide').click();step(5,60);
    assert.ok(fleet.every((m,i)=>m.position.distanceTo(places[i])>1));
    assert.ok(held.distanceTo(drone.position)>10);
    $('pauseGuide').click();
    const at=drone.position.clone();
    $('table').click();step();
    assert.ok(at.distanceTo(drone.position)<.001,'3D starts at the paused map position');
    assert.equal($('exploreDock').hidden,true);
    assert.equal(scene.getObjectByName('Explore traffic').visible,false);
    assert.ok(!scene.getObjectByName('Floating bay').visible);
    assert.equal(Number($('score').textContent),0);
  }
  assert.equal(allocations,1);
  assert.deepEqual(viewport,[0,0,390,844]);
  globalThis.innerHeight=710;step();
  assert.deepEqual(viewport,[0,0,390,710]);
  globalThis.innerWidth=844;globalThis.innerHeight=390;step();
  assert.deepEqual(viewport,[0,0,844,390]);
  globalThis.innerWidth=390;globalThis.innerHeight=844;step();
  assert.equal(allocations,1,'toolbar and rotation keep the live drawing buffer');
  if(standalone){
    assert.equal($('scanPin').hidden,false);
    assert.equal($('guide').hidden,true);
    assert.equal($('face').getAttribute('aria-describedby'),'objective action');
    assert.equal($('hud').classList.contains('exploring'),true,'taking control keeps the skyline clear');
    const zone=scene.getObjectByName('Mission ring');
    assert.equal(zone.scale.x,64);
    assert.equal(zone.rotation.x,-Math.PI/2);
    const before=frames;
    const objective=$('objective').textContent;
    let prevent=false;
    $('sky').onwebglcontextlost({preventDefault(){prevent=true}});
    assert.equal(prevent,true);
    assert.equal($('restoreScene').open,true);
    assert.equal($('restartScene').hidden,true);
    for(let i=0;i<3;i++)queue.shift()(now+=50);
    assert.equal(frames,before,'no rendering into a lost context');
    viewport=undefined;
    $('sky').onwebglcontextrestored();
    step();
    assert.equal($('restoreScene').open,false);
    assert.equal($('objective').textContent,objective);
    assert.deepEqual(viewport,[0,0,390,844]);
    assert.equal(allocations,1,'restoring the viewport does not resize the canvas');
  }
  assert.equal($('identity').textContent,standalone?'Pilot':'Kite 27');
  assert.match($('objective').textContent,/ArtScience/);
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
  const home=camera.position.clone();
  sky.onpointerdown({pointerId:5,clientX:150,clientY:200});
  sky.onpointermove({pointerId:5,clientX:280,clientY:220});
  sky.onpointerup({pointerId:5});
  step();
  assert.ok(home.distanceTo(camera.position)>100);
  if(standalone){
    const {frame,tablePilot}=drone.userData;
    assert.equal(tablePilot.value,true);
    assert.equal(frame.position.length(),0,'roofs and pilot share the same depth buffer');
    assert.equal(drone.userData.halo.visible,false,'no separate halo in front of the city');
    assert.equal($('stickAxis').textContent,'Move');
    assert.equal($('faceLabel').textContent,'Line up');
    assert.doesNotMatch(html,/<g id="plotPilot"><circle/,'no badge covers the aircraft');
    const rotated=camera.position.clone();
    $('centerTable').click();step();
    assert.ok(home.distanceTo(camera.position)<.01);
    assert.ok(hover.distanceTo(drone.position)<.01);
    sky.onpointerdown({pointerId:6,clientX:150,clientY:200});
    sky.onpointermove({pointerId:6,clientX:280,clientY:220});
    sky.onpointerup({pointerId:6});step();
    const pick=id=>$('modeChoices').childNodes.find(b=>b.id==='play-'+id);
    const games=['tour','explore','race'];
    assert.deepEqual(choices.map(c=>c.dataset.mission),games);
    assert.deepEqual($('modeChoices').childNodes.map(b=>b.id),games.map(id=>'play-'+id));
    $('hudToggle').click();
    for(const [id,title] of [['tour',/Marina Bay/],['race',/Bay straight/],['explore',/ArtScience/]]){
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
      assert.equal($('face').hasAttribute('aria-describedby'),id==='explore');
      if(id==='explore')assert.equal($('exploreDock').hidden,false);
      else if(id==='race'){
        assert.equal($('raceTrack').hidden,false);
        assert.equal($('followTable').getAttribute('aria-pressed'),'true');
        assert.match($('action').textContent,/right stick/);
        $('flightMenu').click();step();
        assert.equal($('flightPanel').open,true);
        key('Escape');key('KeyT');step(30);
        assert.equal($('tableTools').hidden,false);
        $('resumePanel').click();
        assert.equal($('flightPanel').open,false);
      }else if(id==='tour'){
        assert.ok($('hud').classList.contains('touring'));
        assert.equal(drone.visible,false);
        const overview=camera.position.clone();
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
      assert.equal($('round').textContent,id==='race'?'1 vs 1':'');
      assert.equal(choices.find(c=>c.dataset.mission===id).getAttribute('aria-pressed'),'true');
    }
    assert.equal(mediaRequests,0);
    const stopped=drone.position.clone();
    key('KeyM');step(20);
    assert.ok(stopped.distanceTo(drone.position)<.001,'the picker pauses the guide');
    assert.equal(pick('explore').getAttribute('aria-pressed'),'true');
    $('resumeFlight').click();
    $('hudToggle').click();
    $('pauseGuide').click();
    $('pilotGuide').click();step();
    assert.equal($('exploreDock').hidden,true);
    assert.equal(Number($('score').textContent),0);
    assert.match($('objective').textContent,/Scan/);
    assert.ok(stopped.distanceTo(drone.position)<.001);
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
    $('exit').click();landed();launch('explore');
    $('table').click();step();
  }

  const down=pointerId=>({pointerId,clientX:50,clientY:14,preventDefault(){}});
  const start=drone.position.clone();
  $('left').onpointerdown(down(1));
  $('right').onpointerdown(down(2));
  step(30);
  assert.ok(drone.position.y>start.y+5);
  assert.ok(drone.position.z<start.z-10);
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
  $('exit').click();landed();
  if(standalone){
    launch('tour');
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
    const start=rival.position.clone();
    step(42,100);
    assert.equal($('round').textContent,'1 vs 1');
    assert.equal(start.distanceTo(rival.position),0);
    $('right').onpointerdown(down(5));step(10,100);
    $('flightMenu').click();step(30,100);
    assert.ok($('flightPanel').open);
    assert.equal($('right').style['--travel'],0);
    const counter=$('round').textContent;
    assert.match(counter,/Start in/);
    $('resumePanel').click();step(1,100);
    assert.equal($('round').textContent,counter);
    $('right').onpointerdown(down(6));
    for(let gate=1;gate<=7;gate++){
      for(let i=0;i<110&&Number($('score').textContent)<gate*100;i++)step(1,100);
      assert.equal(Number($('score').textContent),gate*100);
      if(gate===1){
        const position=drone.position.clone(),other=rival.position.clone();
        $('switchMode').click();step(30,100);
        assert.equal(drone.position.distanceTo(position),0);
        assert.equal(rival.position.distanceTo(other),0);
        $('modeChoices').childNodes.find(b=>b.id==='play-race').click();step();
        assert.equal(Number($('score').textContent),100,'the current mode resumes the race');
        $('right').onpointerdown(down(6));
      }
      if(gate<7)$('face').click();
    }
    assert.equal($('complete').open,true);
    assert.equal($('result').textContent,'You won!');
    assert.equal($('nextRace').hidden,true);
    assert.equal($('again').querySelector('span').textContent,'Rematch');
    assert.equal($('splits').hidden,true);
    $('again').click();step();
    assert.equal(rival.parent,null);
    assert.equal(Number($('score').textContent),0);
    assert.equal($('round').textContent,'1 vs 1');
    assert.ok(start.distanceTo(scene.getObjectByName('Kite').position)<.01);
    $('right').onpointerdown(down(7));step(1,100);$('right').onpointerup(down(7));
    step(650,100);
    assert.equal($('result').textContent,'Kite wins');
    $('change').click();landed();
    assert.equal(scene.getObjectByName('Kite'),undefined);
    assert.equal($('raceTrack').hidden,true);
    assert.equal($('rivalBadge').hidden,true);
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
