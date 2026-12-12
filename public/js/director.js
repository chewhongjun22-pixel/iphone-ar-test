// Public projector view. No operator controls, help reports, room keys or
// personal score history enter this view. Coordinates are simulation metres.
const landmarks = [
  {title:'Marina Bay Sands', eye:[-786,390,-712], target:[145,119,-40]},
  {title:'Downtown Core', eye:[310,205,-720], target:[-732,102,14]},
  {title:'Singapore Flyer', eye:[-236,306,-12], target:[322,99,-533]},
  {title:'Gardens by the Bay', eye:[1064,374,388], target:[473,90,190]}
];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const modes={explore:'Explore',delivery:'Delivery',tag:'Air tag'};
const wrap=angle=>Math.atan2(Math.sin(angle),Math.cos(angle));

export class Director {
  constructor(){
    this.index=0;
    this.pilot=0;
    this.started=null;
    this.id=null;
  }
  update(seconds,players,reduced=false){
    const elapsed=this.started===null?0:Math.max(0,seconds-this.started);
    const lost=this.id&&!players.some(p=>p.id===this.id);
    if(this.started===null || elapsed>=12 || lost){
      this.started=seconds;
      this.id=null;
      const turn=this.index++;
      if(players.length && turn%2===1) {
        this.id=players[this.pilot++%players.length].id;
      } else {
        this.landmark=landmarks[(players.length?Math.floor(turn/2):turn)%landmarks.length];
      }
    }
    const emphasis=players.find(p=>p.id===this.id);
    const motion=reduced?0:clamp((seconds-this.started)/12,0,1)-.5;
    if(emphasis){
      const p=emphasis;
      // A high, broad shot avoids fast turns when the pilot yaws. Even the
      // lowest flight has a camera high enough to clear the surrounding CBD.
      const height=Math.max(345-p.y,212);
      return {id:p.id,title:p.name,subtitle:(p.it?'Chaser':modes[p.mission])+' · '+Math.round(p.y)+' m',
        target:[p.x,p.y,p.z],theta:2.47+motion*.32,
        phi:Math.atan2(360,height),distance:Math.hypot(360,height)};
    }
    const {title,target,eye}=this.landmark;
    const [x,y,z]=eye.map((v,i)=>v-target[i]);
    return {id:null,title,subtitle:'Singapore',target,
      theta:Math.atan2(x,z)+motion*.17,phi:Math.atan2(Math.hypot(x,z),y),
      distance:Math.hypot(x,y,z)*(1-motion*.07)};
  }
}

export function smoothShot(previous,shot,dt,reduced=false) {
  if(!previous||reduced)return shot;
  const k=1-Math.exp(-clamp(dt,0,.1)*1.85);
  const ease=(a,b)=>a+(b-a)*k;
  return {...shot,target:shot.target.map((n,i)=>ease(previous.target[i],n)),
    theta:previous.theta+wrap(shot.theta-previous.theta)*k,
    phi:ease(previous.phi,shot.phi),distance:ease(previous.distance,shot.distance)};
}
