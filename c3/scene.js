// Draw the same city and aircraft whether WebGL runs on this page or on a
// dedicated rendering thread. The DOM, room clock and map overlay stay local.
import {createWorld} from '/ar/skyport/world.js';
import {Drone,droneView} from '/ar/skyport/drone.js';
import {raceColors} from '/ar/skyport/race.js';

export async function makeScene(canvas,config){
  const world=await createWorld(canvas,{mapData:config.data,night:config.night,mobile:config.mobile,prewarm:true,
    fixedSurface:config.fixedSurface});
  const {camera,scene}=world;
  const models=new Map();
  let night=config.night,epoch=0,last=0;
  await world.prepareView();
  return {
    restore:world.invalidateSurface,
    draw(view){
      const {w,h,x,y,fov,range,position,rotation,units,t}=view;
      const dt=Math.min(.12,Math.max(.001,t-last));last=t;
      if(view.night!==night){night=view.night;world.setNight(night)}
      camera.position.fromArray(position);
      camera.quaternion.fromArray(rotation);
      camera.fov=fov;
      camera.setViewOffset(w,h,w/2-x,h/2-y,w,h);
      camera.updateMatrixWorld();
      for(const [id,d] of models)if(view.epoch!==epoch||!units.some(u=>u.id===id)){
        d.dispose();models.delete(id);
      }
      epoch=view.epoch;
      droneView.scale=Math.max(.8,Math.min(3,range*.0019));
      for(const p of units){
        let d=models.get(p.id);
        if(!d){
          d=new Drone(scene,{color:parseInt(raceColors[p.seat].slice(1),16),name:p.name});
          d.lockHeading=d.quiet=true;
          models.set(p.id,d);
        }
        if(d.pos.distanceToSquared(p)>900)d.trail.clear();
        d.pos.copy(p);d.vel.set(p.vx,p.vy,p.vz);d.tilt=p;d.heading=p.yaw;
        d.orient(dt,t);d.trail.push(d.pos,dt);
      }
      // Chase-view fog otherwise obscures the city at map scale.
      scene.fog.near=Math.max(670,range-190);
      scene.fog.far=Math.max(3750,range+2490);
      world.render(t);
    }
  };
}
