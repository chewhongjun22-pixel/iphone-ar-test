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
  ['Raffles Place',6.5,[-147,59,-108,-818,111,-289,55],[-289,83,-39,-929,126,-245,52]],
  ['Last light',8.2,[702,377,211,15,129,20,49],[645,298,16,-74,152,-196,48]]
];
export const duration=chapters.reduce((sum,x)=>sum+x[1],0);
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=(v,low,high)=>Math.max(low,Math.min(high,v));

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

export function lobbyPose(camera,drone,width,height,t,dt,{reduced=false,yaw=0}={}){
  const aspect=width/height,compact=width<=680&&height>=width;
  const short=height<=540&&!compact;
  const drift=reduced?0:Math.sin(t*.113),lift=reduced?0:Math.sin(t*.79);
  const track=reduced?0:Math.sin(t*.165);
  const fov=compact?62:52;
  const position=compact?[-106+drift*19,93,1,-825,19,-354,fov]:
    [-72+drift*28,127+lift*1.4,71-track*25,-739,100,-78+drift*11,fov];
  shot(camera,position,aspect);camera.userData.closeup=true;
  const x=compact?0:short?.251:clamp(.166+(.18*(1.6-aspect)),.151,.256);
  const y=compact?clamp(155/height+.038,.19,.236):.048;
  const size=compact?Math.min(.391,aspect*.59):short?Math.min(.55,aspect*.239):Math.min(.657,aspect*.325);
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
  shot(camera,pose,aspect);
  camera.userData.closeup=index===0;
  drone.mesh.visible=false;
  if(index===0){
    airframe(camera,drone,.101*Math.cos(u*Math.PI),.035+.026*Math.sin(u*4.5),
      Math.min(aspect*.56,.582+.151*Math.sin(u*Math.PI)),.988-.627*u,.352+.023*Math.cos(u*6),
      .038+.062*Math.sin(u*5),t,dt);
  }else if(index===1||index===10){
    const last=index===10;
    const size=last?mix(.39,.102,u):mix(.074,.191,u);
    airframe(camera,drone,(last?-.183:.23)*Math.sin(u*2+.4),-.103-.052*Math.cos(3*u),
      Math.min(size,aspect*.33),Math.PI+(last?.33:-.29)*Math.sin(u*Math.PI),.069,.123*Math.cos(u*5),t,dt);
  }
  return {index,name,u,elapsed:t};
}
