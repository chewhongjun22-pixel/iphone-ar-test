// Same hand motion as the BTO viewer, in CSS pixels. Three's azimuth starts
// at +Z, so it decreases as BTO's angle from +X increases. Grab the near
// face and pull right to turn it right, or pull down to see more of the roof.
export const orbitYaw=dx=>-.006*dx;
export const orbitRise=dy=>.005*dy;
export const lookGain=.004;
const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
export const orbitEase=dt=>reduced?.matches?1:1-Math.exp(-6.3*Math.max(0,dt));
export function wheelZoom(event){
  const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?800:1);
  return Math.exp(-.001*Math.max(-240,Math.min(240,pixels)));
}

// Keep only the unapplied arc. No release velocity, extra animation loop
// or shortest-path wrap that could reverse a long sweep on a wide screen.
export class OrbitDrag {
  constructor(rotate){
    this.rotate=rotate;
    this.clear();
  }
  clear(){this.yaw=this.rise=0;this.lastFrame=undefined}
  get active(){return !!(this.yaw||this.rise)}
  add(dx,dy,elevation,min,max){
    this.yaw+=orbitYaw(dx);
    this.rise=Math.max(min-elevation,Math.min(max-elevation,this.rise+orbitRise(dy)));
  }
  // The C3 and Baylight maps can be idle for seconds between frames.
  // Start each turn with a normal frame, then use actual elapsed time.
  tick(now){
    if(!this.active){this.lastFrame=undefined;return false}
    const dt=this.lastFrame===undefined?1/60:Math.min(.12,(now-this.lastFrame)/1000);
    this.lastFrame=now;
    return this.step(dt);
  }
  step(dt){
    if(!this.active)return false;
    const remaining=1-orbitEase(dt);
    const yaw=this.yaw,rise=this.rise;
    this.yaw*=remaining;this.rise*=remaining;
    if(Math.max(Math.abs(this.yaw),Math.abs(this.rise))<.0005)this.clear();
    this.rotate(yaw-this.yaw,rise-this.rise);
    return true;
  }
}

// Looking across the basin from the Civic District towards the Sands.
export const marinaHeading=-2.064;
