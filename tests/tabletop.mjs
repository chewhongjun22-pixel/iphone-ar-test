import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { Tabletop,framePilot,plotFlight,tableTravel,tableBearing,behindRoof } from '../public/js/tabletop.js';
import { mapStops } from '../public/js/cinema.js';
import { festival } from '../web/baylight/marina.js';
import { Flight } from '../public/js/flight.js';
import { Sprint } from '../public/js/sprint.js';
import { Group,PerspectiveCamera,Sprite,Vector3,Vector4,Scene } from '../public/vendor/three.module.js';

const camera=()=>new PerspectiveCamera(48,1,1,24000);
const bounds={width:3116.2,depth:2764.4,cx:0,cz:0};
const level={pitch:0,yaw:0,roll:0};
const pilot={x:-245,y:125,z:80};
const almost=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);

test('tabletop keeps all map corners in frame across device sizes and rotations',()=>{
  const board=new Tabletop({});
  const cam=camera();
  for(const [w,h] of [[320,568],[390,844],[844,390],[640,768],[1440,900],[2560,1080]]){
    for(let turn=0;turn<12;turn++){
      board.azimuth=Math.PI*turn/6;
      board.pose(cam,bounds,pilot,w,h,level);
      for(const x of [-1558.1,1558.1])for(const z of [-1382.2,1382.2]){
        const corner=new Vector3(x,0,z).project(cam);
        assert.ok(Math.abs(corner.x)<.91 && Math.abs(corner.y)<.87 && Math.abs(corner.z)<1);
      }
      const origin=new Vector3().project(cam);
      almost(origin.x,0);
      almost(origin.y,w<h?-.07:0);
    }
  }
});

test('the standalone tabletop opens on the bay and can still fit the entire map',()=>{
  const board=new Tabletop({}),cam=camera();
  for(const [w,h] of [[320,568],[390,844],[844,390],[1366,768]]){
    board.home(true);
    const close=board.pose(cam,bounds,pilot,w,h,level);
    for(const point of [pilot,{x:-29,y:40,z:-233},{x:144,y:210,z:94}]){
      const p=new Vector3().copy(point).project(cam);
      assert.ok(Math.abs(p.x)<.85&&Math.abs(p.y)<.85);
    }
    board.zoomBy(1/board.zoom);
    const full=board.pose(cam,bounds,pilot,w,h,level);
    assert.ok(full>2*close);
    almost(board.pivot.length(),0);
    for(const x of [-1558.1,1558.1])for(const z of [-1382.2,1382.2]){
      const p=new Vector3(x,0,z).project(cam);
      assert.ok(Math.abs(p.x)<.91 && Math.abs(p.y)<.87 && Math.abs(p.z)<1);
    }
  }
});

test('two pointers zoom without yaw and a recenter ends all gestures',()=>{
  const canvas={setPointerCapture(){}};
  const board=new Tabletop(canvas);
  const point=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY});
  canvas.onpointerdown(point(1,0,40));
  assert.equal(board.pointers.size,0);
  board.active=true;
  const initial=board.azimuth;
  canvas.onpointerdown(point(1,40,10));
  canvas.onpointerdown(point(2,100,10));
  canvas.onpointermove(point(2,160,10));
  almost(board.zoom,2);
  almost(board.azimuth,initial);
  canvas.onpointercancel(point(1,40,10));
  canvas.onpointermove(point(2,190,100));
  board.pose(camera(),bounds,pilot,390,744,level,1/60);
  assert.ok(board.azimuth<initial);
  board.home();
  assert.equal(board.pointers.size,0);
  assert.equal(board.drag.active,false);
  almost(board.zoom,1);
  almost(board.azimuth,initial);
});

test('tabletop aircraft keep their city depth and respond to zoom, bank and phone tilt',()=>{
  const board=new Tabletop({}),cam=camera(),mesh=new Group(),frame=new Group();
  cam.near=24;
  mesh.add(frame);
  mesh.position.copy(pilot);
  mesh.rotation.set(-.32,1.1,.26,'YXZ');
  frame.userData.radius=9.1;
  mesh.userData={frame,tablePilot:{value:false},beacons:{visible:true},halo:new Sprite()};
  for(const [w,h] of [[320,480],[440,795],[568,320],[1366,768]]){
    for(const follow of [false,true])for(const zoom of [.7,1,2.35,4,8]){
      board.home(true);
      board.follow=follow;
      board.zoom=zoom;
      board.pose(cam,bounds,pilot,w,h,{pitch:.04,yaw:-.08,roll:.24});
      const expected=mesh.position.clone().project(cam);
      for(const practice of [false,true]){
        const r=framePilot(cam,mesh,w,h,practice);
        const centre=frame.getWorldPosition(new Vector3());
        const offset=centre.clone().add(new Vector3(frame.userData.radius*frame.scale.x,0,0).applyQuaternion(cam.quaternion));
        const visible=centre.project(cam);
        almost(visible.x,expected.x);almost(visible.y,expected.y);
        almost(visible.z,expected.z);
        assert.equal(frame.position.length(),0);
        almost((offset.project(cam).x-visible.x)*w/2,r);
        assert.ok(r>=7&&r<=Math.min(w,h)*.082);
        assert.equal(mesh.userData.beacons.visible,false);
        assert.deepEqual(mesh.position.toArray(),[pilot.x,pilot.y,pilot.z]);
      }
    }
  }
});

test('the Air Tag aircraft are distinct at the submitted 237 m separation',()=>{
  const b=new Tabletop({}),cam=camera(),mesh=new Group(),frame=new Group();
  mesh.add(frame);frame.userData.radius=9.14;
  mesh.userData={frame,tablePilot:{value:false}};
  cam.near=24;
  const g=new Flight('tag',{},{around:()=>({floor:0,ceiling:Infinity})});
  g.practiceTime=11.45;g.tag(0);
  g.p={x:g.bot.x-Math.sqrt(236.65**2-(146-g.bot.y)**2-(101-g.bot.z)**2),y:146,z:101};
  assert.equal(Math.ceil(g.range),237);
  const pixels=pos=>{
    const v=mesh.position.copy(pos);
    const r=framePilot(cam,mesh,440,795,pos===g.bot);
    const coords=v.clone().project(cam);
    return {x:coords.x*220,y:coords.y*397.5,r};
  };
  b.home(true);b.zoom=2.35;b.elevation=.68;
  b.pose(cam,bounds,g.p,440,795,level);
  const me=pixels(g.p),other=pixels(g.bot);
  assert.ok(me.r>10&&me.r<18&&other.r>8&&other.r<me.r);
  assert.ok(Math.hypot(me.x-other.x,me.y-other.y)>me.r+other.r+13);
  b.zoom=1;b.pose(cam,bounds,g.p,440,795,level);
  const far=pixels(g.p);
  b.zoom=7;b.pose(cam,bounds,g.p,440,795,level);
  const near=pixels(g.p);
  assert.ok(far.r<me.r&&near.r>me.r*1.32);
});

test('steering, range arrow and projected movement agree through rotation, zoom and phone roll',()=>{
  const b=new Tabletop({}),cam=camera();
  const project=(v,w,h)=>{
    const p=new Vector3().copy(v).project(cam);
    return [p.x*w/2,p.y*h/2];
  };
  const p={x:-240,y:135,z:90};
  for(const [w,h] of [[440,795],[844,390],[320,480]]){
    for(const pitch of [.38,.82,1.32])for(const angle of [-3,-1.88,0,.51,1.63,3.09]){
      b.home(true);b.azimuth=angle;b.elevation=pitch;
      b.pose(cam,bounds,p,w,h,{yaw:.06,pitch:-.04,roll:.45});
      const [x,y]=project(p,w,h);
      for(const [right,up] of [[1,0],[0,-.45],[.6,.8],[-.33,.54],[-1,0],[0,1],[0,0]]){
        const d=tableTravel(cam,p,right,up);
        almost(Math.hypot(d.x,d.z),Math.hypot(right,up));
        if(!right&&!up)continue;
        const aim={x:p.x+d.x*75,y:p.y,z:p.z+d.z*75};
        const [sx,sy]=project(aim,w,h);
        almost((sx-x)*up-(sy-y)*right,0);
        assert.ok((sx-x)*right+(sy-y)*up>0);
        aim.y+=180;
        const guide=tableBearing(cam,p,aim);
        almost(Math.sin(guide),right/Math.hypot(right,up));
        almost(Math.cos(guide),up/Math.hypot(right,up));
      }
    }
  }
});

test('Line up fits both ends of the longest delivery, with room for the controls',()=>{
  const board=new Tabletop({}),cam=camera();
  const [,,from,to]=JSON.parse(readFileSync('public/data/missions.json')).delivery;
  const heading=Math.atan2(from.x-to.x,from.z-to.z);
  for(const [w,h] of [[320,568],[440,795],[844,390],[1366,768]]){
    for(const instant of [false,true]){
      board.home(true,from,heading+3.4);
      board.zoomBy(2);
      board.aim(from,heading,instant,to,w/h);
      if(instant)assert.equal(board.alignment,null);
      for(let i=0;i<50;i++)board.pose(cam,bounds,from,w,h,level,1/60);
      assert.equal(board.alignment,null);
      const start=new Vector3().copy(from).project(cam);
      const end=new Vector3().copy(to).project(cam);
      almost(start.x,0);almost(end.x,0);
      assert.ok(start.y>-.33&&end.y<.5&&end.y>start.y+.3);
      const range=cam.position.distanceTo(board.pivot);
      board.azimuth+=.83;
      almost(board.pose(cam,bounds,from,w,h,level,1/60),range);
      board.aim(from,heading,false,to,w/h);
      board.zoomBy(.95);
      assert.equal(board.alignment,null);
      board.zoomBy(1/board.zoom);
      board.pose(cam,bounds,from,w,h,level);
      almost(board.pivot.length(),0);
    }
  }
});

test('follow eases small movements but recentres immediately after a restart',()=>{
  const b=new Tabletop({}),cam=camera();
  b.home(true,pilot,0);b.follow=true;b.zoom=1;
  const at=(dx,dt)=>b.pose(cam,bounds,{...pilot,x:pilot.x+dx},390,780,level,dt);
  at(0,.016);almost(b.pivot.x,pilot.x);
  at(15,.016);
  assert.ok(b.pivot.x>pilot.x&&b.pivot.x<pilot.x+4);
  at(20,0);almost(b.pivot.x,pilot.x+20);
  at(430,.016);almost(b.pivot.x,pilot.x+430);
});

test('the pilot locator respects roofs and elevated decks',()=>{
  const cam=camera();cam.position.set(0,240,200);
  const p={x:0,y:40,z:0};
  const field={around:(x,z,y)=>({floor:z<30?0:60,ceiling:Infinity})};
  assert.equal(behindRoof(cam,p,field),false);
  field.around=(x,z,y)=>({floor:z<30?0:90,ceiling:Infinity});
  assert.equal(behindRoof(cam,p,field),true);
  field.around=(x,z,y)=>({floor:0,ceiling:z<30?90:Infinity});
  assert.equal(behindRoof(cam,p,field),false);
  field.around=(x,z,y)=>({floor:0,ceiling:z<55?90:Infinity});
  assert.equal(behindRoof(cam,p,field),true);
});

test('route and waypoint leave room for the rotors, even with the whole map in view',()=>{
  const board=new Tabletop({}),cam=camera();
  const marker=()=>({style:{},setAttribute(k,v){this[k]=v}});
  const me=marker(),destination=marker(),line=marker();
  const game={p:pilot,yaw:.36,goal:{x:-29,y:114,z:-233,radius:64}};
  const draw=()=>{
    board.pose(cam,bounds,pilot,440,795,level);
    plotFlight(cam,game,440,795,me,destination,line,48);
  };
  const position=m=>m.transform.match(/[-\d.]+/g).map(Number);
  draw();
  const [px,py]=position(me),[gx,gy]=position(destination);
  almost(Math.hypot(gx-px,gy-py),68);
  assert.match(destination.transform,/scale/);
  assert.equal(line.d,'');
  board.home(true);draw();
  const [x,y]=position(me);
  const [sx,sy]=line.d.match(/[-\d.]+/g).map(Number);
  assert.ok(Math.hypot(x-sx,y-sy)>48);
  assert.doesNotMatch(destination.transform,/scale/);
  game.bot=game.goal;draw();
  assert.equal(destination.style.display,'none','no opaque dot over the practice aircraft');
  game.bot=null;game.goal={...pilot,x:pilot.x+20,radius:64};draw();
  assert.equal(destination.style.display,'none','a nearby goal cannot cover the pilot');
  assert.equal(line.d,'');
});

test('the pilot marker stays on the drone in follow mode and hides behind the camera',()=>{
  const board=new Tabletop({});
  const cam=camera();
  const marker=()=>({style:{},setAttribute(k,v){this[k]=v}});
  const me=marker(),destination=marker(),line=marker();
  const game={p:pilot,yaw:.9,goal:new Sprint().route[0]};
  board.follow=true;
  board.pose(cam,bounds,pilot,1100,720,level);
  assert.ok(plotFlight(cam,game,1100,720,me,destination,line));
  const [x,y]=me.transform.match(/[0-9.]+/g).map(Number);
  almost(x,550);almost(y,360);
  assert.match(line.d,/^M.+L/);
  board.pose(cam,bounds,pilot,1100,720,{...level,yaw:Math.PI});
  assert.equal(plotFlight(cam,game,1100,720,me,destination,line),false);
  assert.equal(me.style.display,'none');
  assert.equal(line.d,'');
});

test('Swift and browser agree on every gate, the hit radius and both sets of medal times',()=>{
  const swift=readFileSync(new URL('../ios/Skyport/Flight.swift',import.meta.url),'utf8');
  const gates=[...swift.matchAll(/SprintGate\("([^"]+)",\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\)/g)]
    .map(([,name,x,y,z])=>[name,+x,+y,+z]);
  const race=new Sprint(), gentle=new Sprint({gentle:true});
  assert.deepEqual(gates,race.route.map(p=>[p.name,p.x,p.y,p.z]));
  const radius=Number(swift.match(/struct SprintGate\s*\{\s*static let radius: Float = (\d+)/)?.[1]);
  assert.ok(race.route.every(p=>p.radius===radius));
  for(const medal of ['Gold','Silver','Bronze']){
    assert.ok(swift.includes('gentle ? '+gentle.targets[medal]+' : '+race.targets[medal]+') { return "'+medal+'"'));
  }
});

test('tabletop contact shadow follows the receiving surface and disappears when leaving flight',async t=>{
  const hooks=registerHooks({resolve(name,context,next){
    if(name==='three')return {shortCircuit:true,url:new URL('../public/vendor/three.module.js',import.meta.url).href};
    return next(name,context);
  }});
  t.after(()=>hooks.deregister());
  const {groundEffect}=await import('../public/js/ground-effect.js');
  const scene=new Scene(),wash=new Vector4(),city={wash,field:{around:(x,z,y)=>({floor:y>100?95:0})}};
  const game={p:{x:0,y:110,z:20},yaw:.23,speed:0,v:{x:0,y:0,z:0}};
  const effect=groundEffect(scene,city),shadow=scene.getObjectByName('Ground contact');
  effect.update(game,true,false,4);
  assert.ok(shadow.visible&&shadow.position.y>95&&shadow.position.y<96);
  assert.equal(wash.w,0);
  const small=shadow.scale.x;
  effect.update(game,true,false,6);
  assert.ok(shadow.scale.x>small);
  game.p.y=18;
  effect.update(game,true,false,6);
  assert.ok(shadow.position.y<1&&wash.w>0);
  effect.update(game,true,true,6);
  assert.ok(shadow.visible&&wash.w===0);
  effect.update(game,true,false);
  assert.equal(shadow.visible,false);
  effect.update(null,false,false);
  assert.ok(!shadow.visible&&wash.w===0);
  effect.dispose();
  assert.equal(scene.children.length,0);
});

test('the visible race hoops stay on the simulated crossing planes at every gate',async t=>{
  const hooks=registerHooks({resolve(name,context,next){
    if(name==='three')return {shortCircuit:true,url:new URL('../public/vendor/three.module.js',import.meta.url).href};
    return next(name,context);
  }});
  t.after(()=>hooks.deregister());
  const {RaceCourse}=await import('../public/js/course.js');
  const race=new Sprint(),scene=new Scene(),course=new RaceCourse(scene,false);
  for(let stage=0;stage<race.route.length;stage++){
    course.update({stage,route:race.route},stage);
    const gate=race.route[stage],ring=course.active.root;
    assert.ok(ring.visible);
    assert.equal(course.next.root.visible,stage<race.route.length-1);
    almost(ring.position.distanceTo(gate),0);
    almost(ring.scale.x,gate.radius);
    const normal=new Vector3(0,0,1).applyQuaternion(ring.quaternion);
    almost(normal.x,Math.sin(gate.yaw));
    almost(normal.z,Math.cos(gate.yaw));
  }
  course.update({stage:8,route:race.route},8);
  assert.ok(!course.active.root.visible && course.burst.visible);
  course.update({stage:8,route:race.route},9);
  assert.equal(course.burst.visible,false);
  course.reset();
  assert.ok(scene.children.every(p=>!p.visible));
});

test('Map Tour opens on the Baylight skyline and a turn keeps its scale across screen shapes',()=>{
  const start=mapStops[0].yaw;
  almost(start,-festival.orbit.heading-festival.headingOffset);
  for(const [w,h] of [[320,568],[390,744],[844,390],[1440,900]]){
    const canvas={clientWidth:w,clientHeight:h,setPointerCapture(){}},cam=camera();
    const b=new Tabletop(canvas);
    b.home(true);b.active=true;b.zoom=1;b.azimuth=start;
    b.panel={x:w*.5,y:h/2,width:w*.945,height:Math.max(h-144,160)};
    const frame=()=>b.pose(cam,bounds,b.focus,w,h,level,1/60);
    const range=frame(),elevation=b.elevation;
    for(let i=1;i<=72;i++){
      b.azimuth=start+Math.PI*i/36;
      almost(frame(),range);
      for(const x of [-1558,1558])for(const z of [-1382,1382])for(const y of [0,-18]){
        const p=new Vector3(x,y,z).project(cam);
        assert.ok(Math.abs(p.x)*w<=b.panel.width&&Math.abs(p.y)*h<=b.panel.height);
      }
    }
    b.azimuth=start;
    frame();
    const near=new Vector3(750*Math.sin(start),0,750*Math.cos(start));
    const before=near.clone().project(cam);
    const finger={pointerId:2,clientX:31,clientY:35,pointerType:'touch'};
    canvas.onpointerdown(finger);
    const end={...finger,clientX:131,clientY:95};
    canvas.onpointermove(end);canvas.onpointerup(end);
    frame();
    assert.ok(b.azimuth<start&&b.azimuth>start-.6);
    for(let i=0;i<80;i++)frame();
    almost(b.azimuth-start,-.6);
    almost(b.elevation-elevation,.3);
    assert.equal(b.drag.active,false);
    assert.ok(near.project(cam).x>before.x,'pull right moves the near shore to the right');
    assert.ok(cam.position.y/cam.position.length()>Math.sin(elevation),'pull down raises the camera');
  }
});

test('map stops frame their own subject through pinch and rotation, then restore the overview',()=>{
  const board=new Tabletop({}),cam=camera();
  for(const stop of mapStops.filter(s=>s.frame)){
    for(const [w,h] of [[320,568],[390,844],[844,390],[1366,768]]){
      board.home(true);
      board.focus.set(stop.x,stop.y,stop.z);
      board.panel={width:w*.94,height:h*.72,x:w/2,y:h*.46};
      board.site=stop.frame;
      board.zoom=1;
      board.elevation=stop.frame.elevation;
      board.azimuth=stop.yaw;
      const render=()=>board.pose(cam,bounds,pilot,w,h,level);
      const radius=render();
      const height=2*radius*Math.tan(cam.fov*Math.PI/360);
      assert.ok(height>=stop.frame.height-1e-5 && height*w/h>=stop.frame.width-1e-5);
      assert.ok(Math.abs(height-stop.frame.height)<1e-5||Math.abs(height*w/h-stop.frame.width)<1e-5);
      if(stop.name==='Merlion Park'){
        const statue=[10.91,2.31].map(y=>new Vector3(-562,y,-316.2).project(cam));
        assert.ok((statue[0].y-statue[1].y)*h/2>h*.16);
        assert.ok(statue.every(p=>Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))<1));
      }
      for(const pinch of [2,20,.00001,1.5]){
        board.zoomBy(pinch);
        board.azimuth+=1;
        const distance=render();
        assert.ok(distance>cam.near+6);
        const point=board.focus.clone().project(cam);
        almost(point.x,0);almost(point.y,0);
      }
      board.home(true);
      board.panel={width:w*.94,height:h*.72,x:w/2,y:h*.46};
      board.zoom=1;
      assert.ok(render()>620);
      assert.equal(cam.near,24);
      assert.equal(board.site,null);
    }
  }
});
