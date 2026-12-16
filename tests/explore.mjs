import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ExploreRoute,ExploreRide} from '../public/js/explore.js';
import {Flight} from '../public/js/flight.js';
import {Tabletop} from '../public/js/tabletop.js';
import {PerspectiveCamera,Vector3} from '../public/vendor/three.module.js';

const missions=JSON.parse(readFileSync(new URL('../public/data/missions.json',import.meta.url)));
const field={around:()=>({floor:0,ceiling:Infinity})};
const neutral={forward:0,strafe:0,lift:0,yaw:0};

test('Explore loops smoothly through the five actual landmarks at different frame rates',()=>{
  const tour=new ExploreRoute(missions.explore);
  assert.equal(tour.progress,0);
  const origin=tour.p.clone(),heading=tour.yaw;
  const visited=new Set();
  const previous=origin.clone();
  for(let i=0;i<6000;i++){
    tour.advance(tour.duration/6000);
    const {x,y,z}=tour.p;
    assert.ok(Math.abs(x)<1520&&Math.abs(z)<1350&&y>10&&y<380);
    assert.ok(tour.speed>5&&tour.speed<110&&Math.abs(tour.roll)<=.35);
    assert.ok(tour.progress>=0&&tour.progress<=1&&tour.remaining>=0);
    assert.ok(tour.p.distanceTo(previous)<2,'no jump when changing stops or wrapping');
    previous.copy(tour.p);
    visited.add(tour.goal.name);
  }
  assert.deepEqual([...visited],missions.explore.map(p=>p.name));
  assert.ok(origin.distanceTo(tour.p)<1e-5&&Math.abs(tour.yaw-heading)<1e-5);
  for(const fps of [20,30,60]){
    const other=new ExploreRoute(missions.explore);
    for(let i=0;i<fps*12;i++)other.advance(1/fps);
    assert.ok(tour.at(12,new Vector3()).distanceTo(other.p)<1e-6);
  }
});

test('a pilot can take over at every stop, score all scans and leave the mission order intact',()=>{
  const original=structuredClone(missions);
  for(let i=0;i<missions.explore.length;i++){
    const tour=new ExploreRoute(missions.explore);
    tour.advance(tour.visits[i].time);
    assert.equal(tour.goal,missions.explore[i]);
    assert.ok(tour.speed<30,'ease off at landmarks');
    const game=new Flight('explore',missions,field,{scanZone:true});
    tour.handoff(game,false);
    assert.ok(game.speed>0&&game.speed<=48.001);
    tour.handoff(game,true);
    assert.equal(game.goal,tour.goal);
    assert.equal(game.speed,0);
    assert.equal(game.score,0);
    assert.equal(game.elapsed,0);
    assert.ok(tour.p.distanceTo(game.p)<1e-6);
    for(let j=0;j<5;j++){
      assert.equal(game.goal,missions.explore[(i+j)%5]);
      if(j)Object.assign(game.p,{x:game.goal.x,y:game.goal.y,z:game.goal.z});
      for(let k=0;k<10;k++)game.step(.1,neutral);
      assert.equal(game.score,100*(j+1));
    }
    assert.ok(game.complete);
  }
  assert.deepEqual(missions,original);
});

test('first person pulls landmarks with the finger at both normal and close zoom',()=>{
  const view=new ExploreRide(0),camera=new PerspectiveCamera(),eye=new Vector3();
  const track={at:(t,out)=>out.set(0,0,-10*t)};
  const pose=()=>view.pose(camera,track,0,eye,1,{pitch:0,yaw:0,roll:0});
  for(const zoom of [1,2.5]){
    view.center();view.zoomBy(zoom);pose();
    const landmark=new Vector3(0,0,.4).unproject(camera);
    view.drag(25,18);pose();
    landmark.project(camera);
    assert.ok(landmark.x>0&&landmark.y<0);
    assert.ok(Math.abs(landmark.x-.16)<.01,'pinching should preserve drag sensitivity');
  }
});

test('the floating city fits the opening above the controls as the map rotates',()=>{
  const board=new Tabletop({}),camera=new PerspectiveCamera(45,1,24,24000);
  const bounds={width:3116.2,depth:2764.4,cx:0,cz:0};
  const level={yaw:0,pitch:0,roll:0};
  for(const [w,h,x,y,width,height] of [
    [320,480,160,222,302,198],[440,795,220,205,397,345],
    [844,390,422,210,785,203],[1280,780,902,370,686,545]
  ]){
    board.home(true);
    board.zoom=1;
    board.elevation=h>w?.805:.51;
    for(let i=0;i<24;i++){
      board.azimuth=i*Math.PI/12;
      board.pose(camera,bounds,new Vector3(),w,h,level,0,{x,y,width,height});
      for(let j=0;j<8;j++){
        const v=new Vector3((j&1?.5:-.5)*bounds.width,j&2?-117:0,(j&4?.5:-.5)*bounds.depth).project(camera);
        assert.ok(Math.abs((v.x+1)*w*.5-x)<width*.5+2);
        assert.ok(Math.abs((1-v.y)*h*.5-y)<height*.5+2);
        assert.ok(Math.abs(v.z)<=1);
      }
    }
  }
});
