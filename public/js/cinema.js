// Paths in the same space as the simulator. Each cut has a moving eye,
// moving subject and lens. No images, recorded frames or extra renderer.
export const chapters=[
  ['DL-01',6.4,[-144,131,96,-870,126,-130,53],[-55,108,43,-675,89,-36,48]],
  ['Marina Bay',6.8,[-675,92,-276,108,107,-10,54],[-506,66,-145,93,111,-85,50]],
  ['Helix Bridge',5.8,[7,43,-387,121,19,-359,52],[95,29,-405,130,23,-273,55]],
  ['Singapore Flyer',5.6,[74,104,-610,314,87,-551,51],[168,137,-693,333,98,-548,47]],
  ['Gardens by the Bay',6.3,[338,95,96,494,27,205,50],[432,48,102,487,23,216,53]],
  ['SkyPark',6.4,[308,263,218,144,197,21,43],[253,254,55,123,194,-59,51]],
  ['ArtScience Museum',5.8,[-244,75,-253,-53,30,-245,43],[-164,58,-369,-33,37,-214,49]],
  ['Esplanade',5.4,[-292,94,-461,-404,31,-654,44],[-466,69,-425,-427,39,-633,46]],
  ['Merlion Park',5.3,[-464,32,-372,-565,12,-317,37],[-454,29,-274,-567,14,-321,35]],
  ['Raffles Place',6.5,[-57,122,-599,-697,119,-33,24.5],[-237,106,-358,-755,102,36,32.4]],
  ['Fullerton Bay',6.8,[-398,85,249,-659,23,56,34],[-500,49,126,-654,16,54,31]],
  ['Last light',8.2,[702,377,211,15,129,20,49],[645,298,16,-74,152,-196,48]]
];
export const duration=chapters.reduce((sum,x)=>sum+x[1],0);
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=(v,low,high)=>Math.max(low,Math.min(high,v));

// Shared links open the two new waterfront views. The Watch button always
// starts at the first shot, including when returning to the hangar.
export function tourStart(view){
  const title=view==='skyline'?'Raffles Place':view==='fullerton'?'Fullerton Bay':null;
  return Math.max(0,chapters.findIndex(([label])=>label===title));
}

export function chapterTime(index) {
  let seconds=0;
  for(let i=0;i<index;i++)seconds+=chapters[i][1];
  return seconds;
}

function shot(camera,pose,aspect){
  camera.aspect=aspect;
  camera.fov=pose[6];
  camera.position.set(pose[0],pose[1],pose[2]);
  camera.lookAt(pose[3],pose[4],pose[5]);
  camera.updateProjectionMatrix();
}
function airframe(camera,drone,x,y,size,turn,pitch,bank,t,dt){
  // x and y are expressed in fractions of the viewport. Match the projected
  // rotor span on a phone, on a wide display and beside the C3 pane.
  const h=2*Math.tan(camera.fov*Math.PI/360);
  const depth=12/(size*h);
  drone.pos.set(x*camera.aspect*h*depth,y*h*depth,-depth).applyQuaternion(camera.quaternion).add(camera.position);
  drone.heading=Math.atan2(drone.pos.x-camera.position.x,drone.pos.z-camera.position.z)-turn;
  drone.tilt.pitch=pitch;drone.tilt.roll=bank;
  drone.vel.set(0,0,0);drone.mesh.visible=true;
  drone.mix={throttle:.49,pitch:.12,roll:.1,yaw:.04};
  drone.orient(dt,t);
}

export function lobbyPose(camera,drone,width,height,t,dt,{reduced=false,yaw=0,opening}={}){
  const aspect=width/height,compact=height>=width&&(width<=680||!!opening);
  const short=height<=540&&!compact;
  const drift=reduced?0:Math.sin(t*.113),lift=reduced?0:Math.sin(t*.79);
  const track=reduced?0:Math.sin(t*.165);
  // Look across the water from the Esplanade side. Leave the entire
  // cantilever and the museum in frame below the turntable on a phone.
  let x=compact?-.045:short?.25:clamp(.164+(.16*(1.6-aspect)),.13,.24);
  let y=short?.15:.205,size=short?Math.min(.373,aspect*.207):Math.min(.414,aspect*.259);
  let position=[-524+drift*28,154+lift*2,-429+track*17,130,short?207:178,
    (short?-261:-211)-90*clamp(aspect-1.6,0,.86)+drift*11,short?52:48];
  if(compact){
    const {top=56,bottom=height*.58}=opening??{};
    const space=Math.max(138,bottom-top);
    const focal=clamp(Math.min(width*1.49,space*1.72),height*.49,height*1.055);
    const fov=Math.atan(height*.5/focal)*360/Math.PI;
    // Place the museum just above the title, and reserve the band between
    // the SkyPark roofline and the buttons for the rotating aircraft.
    const waterline=bottom-clamp((space-190)*.22,8,68);
    const down=Math.atan2(131,570)-Math.atan2(waterline-height*.5,focal);
    const roof=height*.5+Math.tan(Math.atan2(-80,820)-down)*focal;
    position=[-575+drift*20,131+lift*2,-427+track*24,84,131-Math.tan(down)*764,-40,fov];
    y=.5-(top+roof+9)*.5/height;
    size=clamp((roof-top-18)/(height*.67),.114,Math.min(.277,aspect*.47));
    if(roof-top<62){
      // On a short phone with both browser toolbars open, show the drone
      // beside the towers instead of trying to stack both in the same gap.
      position[5]=-129;
      x=-.279;
      y=.5-(top+space*.38)/height;
      size=Math.min(.246*aspect,space*.58/height);
    }
  }
  shot(camera,position,aspect);camera.userData.closeup=true;
  airframe(camera,drone,x,y+lift*.008,size,.645+drift*.115+yaw,
    (compact?.32:.36)+lift*.022,.048+track*.044,t,dt);
}

export function tourPose(camera,drone,width,height,elapsed,dt){
  const t=((elapsed%duration)+duration)%duration;
  let index=0,local=t;
  while(index<chapters.length-1&&local>=chapters[index][1]-1e-6){
    local=Math.max(0,local-chapters[index][1]);index++;
  }
  const [name,span,a,b]=chapters[index];
  const u=local/span, eased=u+.034*Math.sin((u-.5)*Math.PI*2);
  const pose=a.map((v,i)=>mix(v,b[i],eased));
  const aspect=width/height;
  pose[1]+=Math.sin(u*Math.PI)*2;
  pose[6]+=clamp((1.28-aspect)*31,0,27);
  // Leave a strip of water for the transport controls on landscape
  // phones. Ease in through rotation so ultrawide crops keep the crowns.
  if(name==='Raffles Place'){
    const wide=clamp((aspect-1.48)/.62,0,1);
    pose[4]-=14*wide;
    pose[6]+=1.6*wide;
  }
  shot(camera,pose,aspect);
  camera.userData.closeup=index===0;
  drone.mesh.visible=false;
  if(index===0){
    airframe(camera,drone,.101*Math.cos(u*Math.PI),.035+.026*Math.sin(u*4.5),
      Math.min(aspect*.56,.582+.151*Math.sin(u*Math.PI)),.988-.627*u,.352+.023*Math.cos(u*6),
      .038+.062*Math.sin(u*5),t,dt);
  }else if(index===1||index===chapters.length-1){
    const last=index===chapters.length-1;
    const size=last?mix(.39,.102,u):mix(.074,.191,u);
    airframe(camera,drone,(last?-.183:.23)*Math.sin(u*2+.4),-.103-.052*Math.cos(3*u),
      Math.min(size,aspect*.33),Math.PI+(last?.33:-.29)*Math.sin(u*Math.PI),.069,.123*Math.cos(u*5),t,dt);
  }
  return {index,name,u,elapsed:t};
}
