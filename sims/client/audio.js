let context;
export const enabled=()=>{try{return localStorage.getItem('sims.audio')!=='off'}catch{return true}};
export function unlock(){
  if(!enabled())return;
  try{context??=new AudioContext();if(context.state==='suspended')context.resume().catch(()=>{})}catch{}
}
export function cue(kind='build'){
  if(!context || !enabled() || document.hidden)return;
  const freqs={build:[388,586],clear:[285,174],sent:[440,554,660],done:[622,784,932],open:[554,415],end:[523,659,784,1046]}[kind];
  if(!freqs)return;
  const step=kind==='build'||kind==='clear'?.044:.096;
  for(const [i,f] of freqs.entries()) {
    const t=context.currentTime+i*step,o=context.createOscillator(),v=context.createGain();
    o.type='sine';o.frequency.value=f;v.gain.setValueAtTime(.0001,t);
    v.gain.exponentialRampToValueAtTime(.052,t+.009);
    v.gain.exponentialRampToValueAtTime(.0001,t+step*2.7);
    o.connect(v).connect(context.destination);o.start(t);o.stop(t+step*3);
  }
}
export function toggle(){
  try{localStorage.setItem('sims.audio',enabled()?'off':'on')}catch{}
  unlock();cue();
}
