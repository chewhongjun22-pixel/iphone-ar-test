// Wake Lines — an original instrumental in A major for the Marina Bay tour.
// Two measures per shot. The harmonic changes follow the cuts and the pulse
// gently accelerates through the city, then opens out over the final shot.
import {chapters,chapterTime,duration} from './cinema.js';

const tau=2*Math.PI, size=4096;
const clamp=x=>Math.max(0,Math.min(1,x));
function smooth(x){x=clamp(x);return x*x*(3-2*x)}

// Bass, chord tones, and the melody as [beat, MIDI note, emphasis].
// The C#–B–G# phrase comes back over a different bass at the Merlion.
const harmony=[
  [42,[57,61,64,68],[[1,73,.9],[2.55,71,.59],[4,68,.73]]],
  [38,[54,57,61,64],[[.46,69,.84],[2,73,.74],[4.52,76,.89],[6.1,71,.57]]],
  [33,[52,57,59,61],[[.95,73,.9],[2.47,71,.61],[4,69,.8],[7,64,.54]]],
  [40,[56,59,61,66],[[.5,68,.7],[2,71,.79],[3.55,73,.61],[5,76,.81]]],
  [35,[54,57,61,62],[[0,74,.86],[2.52,73,.62],[4,69,.74],[6.47,66,.56]]],
  [38,[54,57,61,64],[[.48,69,.84],[1.52,73,.74],[3,76,.92],[4,78,.85],[6.48,76,.65]]],
  [37,[52,57,59,64],[[1.5,73,.86],[3.05,71,.67],[5,69,.74]]],
  [40,[56,59,61,66],[[.05,68,.73],[2.5,66,.61],[4,64,.72],[6,71,.62]]],
  [42,[57,61,64,68],[[.5,73,.94],[2,71,.63],[3.48,68,.75],[5.5,69,.67],[7,73,.72]]],
  [38,[54,57,61,64],[[0,74,.87],[1.5,76,.79],[3,78,.86],[4.55,76,.8],[6,71,.57],[7.46,68,.73]]],
  [40,[52,57,59,66],[[.25,71,.77],[1.47,73,.69],[3.55,69,.79],[4.04,68,.81],[6.33,66,.65],[7.5,68,.61]]],
  [33,[52,57,59,61],[[0,69,.93],[1.5,64,.54],[3,61,.69],[4.52,57,.56]]]
];

function compose(){
  const score=[];
  const note=(type,t,key,length,level,pan,attack,decay,cents=0)=>{
    if(level<=0||t>=duration)return;
    score.push({type,t,key,length,level,pan,attack,decay,cents});
  };
  const pulse=[0,.08,.42,.54,.57,.78,.18,.52,.79,1,.43,0];
  const depth=[.56,.70,.74,.78,.79,.92,.64,.75,.9,1,.82,.72];
  for(let i=0;i<harmony.length;i++){
    const [root,tones,melody]=harmony[i],start=chapterTime(i),beat=chapters[i][1]/8;
    const lift=depth[i],drive=pulse[i],outro=i===chapters.length-1;
    const at=b=>start+b*beat;
    const keyAt=(b,k,v,pan)=>{
      const t=at(b);
      note('felt',t,k,3.7,v,pan,.016,1.1,-1.8);
      note('felt',t+.009,k,3.2,v*.46,-pan*.7,.026,1.25,3.8);
      note('tine',t+.001,k,.81,v*.24,pan,.007,6.1);
    };
    // Two soft, slightly detuned string parts. Different attacks let the
    // close chord tones develop behind the sharper electric-piano sound.
    tones.forEach((k,j)=>{
      const spread=[-.62,.45,-.32,.68][j],time=start+.06*j;
      const gain=.043*lift*(j===3?.78:1);
      note('silk',time,k,beat*8+1.23,gain,spread,.82+.09*j,.086,-4.1+j*.31);
      note('silk',time+.17,k,beat*8+1.33,gain*.78,-spread,1.12,.058,4.7-j*.28);
      keyAt(.055*j,k-12,.048*lift*(1-.08*j),spread*.68);
    });
    note('bass',start+.011,root,beat*(i===9?4.25:8.35),.17*lift,0,.099,.18);
    if(!outro)note('bass',at(4),i===9?40:root,beat*4.24,.10*lift,0,.12,.24);
    if(i===9){
      keyAt(4,56,.080,.32);keyAt(4.08,59,.066,-.28);
    }
    for(const [b,k,v] of melody)keyAt(b,k,.115*v*(.74+.34*lift),-.12+.19*Math.sin(b+i));
    if(i===1||i===4||i===6||i===9||outro){
      const tone=[0,57,0,0,54,0,52,0,0,57,0,52][i];
      note('bow',at(1.22),tone,beat*5.95,.065*lift,.37,1.12,.096,2);
    }
    if(!drive)continue;
    // An alternating muted figure, with space at the start of the bar.
    const pattern=[0,2,1,3,2,1,0,2,1,3,2,1];
    [.54,1.51,2,2.55,3.53,4,4.53,5.51,6,6.52,7,7.54].forEach((b,j)=>{
      if(drive<.3&&j%3!==1)return;
      const key=tones[pattern[(j+i)%pattern.length]];
      note('pluck',at(b),key,1.12,(j%3===1?.081:.055)*drive,j%2?.39:-.43,.016,4.65);
      if(drive>.7&&j%3===1)note('felt',at(b+.02),key+12,.91,.028*drive,j%2?-.69:.71,.053,3.4,5);
    });
    for(const b of [0,2.5,4,6.5]){
      note('heart',at(b),0,.49,.245*drive*(Number.isInteger(b)?1:.55),0,.008,9);
    }
    for(const b of [2,6]){
      note('brush',at(b+.018),0,.43,.042*drive,-.19,.019,9.2);
      note('wood',at(b+.03),49,.27,.047*drive,.18,.007,16);
    }
    for(let k=0;k<8;k++){
      note('air',at(k+.527),0,.2,.020*drive*(k%2?.72:1),k%2?-.46:.46,.025,15);
    }
  }
  for(const i of [1,3,5,7,9,chapters.length-1]){
    const edge=i%3===0?-.54:.52;
    note('swell',chapterTime(i)-2.3,0,3.9,.031,edge,2.25,.015);
    note('felt',chapterTime(i)-1.92,harmony[i][1][2],3.5,.039,-edge,1.89,.06,-5.3);
  }
  return score.sort((a,b)=>a.t-b.t);
}

// No samples are loaded. Each keyboard voice combines a soft fundamental,
// a rounded overtone stack and, for the main melody, a brief tine transient.
function buildTables(){
  const shapes={
    felt:[1,.25,.14,.03,.035],tine:[0,.34,.73,.29,.09,.11],
    bass:[1,.34,.16,.07,.026],pluck:[1,.26,.083,.05],
    silk:[1,.23,.19,.086,.081,.044,.039,.016],
    bow:[1,.49,.28,.19,.09,.06,.032,.028],wood:[1,.23,.32,.045]
  };
  const tables={};
  for(const [name,partials] of Object.entries(shapes)){
    const a=tables[name]=new Float32Array(size+1);
    for(let i=0;i<size;i++){
      let y=0;
      for(let j=0;j<partials.length;j++)y+=partials[j]*Math.sin(tau*i*(j+1)/size+j*j*1.68);
      a[i]=y;
    }
    a[size]=a[0];
  }
  return tables;
}

let tables,notes;
function voice(n,rate,id){
  const a=Math.round(n.t*rate),len=Math.round(n.length*rate);
  const pan=Math.PI*(1+n.pan)/4;
  const release=n.type==='silk'||n.type==='bow'||n.type==='swell'?1.58:
    n.type==='bass'?.49:.21;
  return {...n,a,end:a+len,
    step:Math.round(4294967296*440*Math.pow(2,(n.key-69+n.cents/100)/12)/rate),
    table:tables[n.type],seed:Math.imul(id+7,0x9e3779b9),
    rise:1/(rate*n.attack),fall:1/Math.min(len*.59,rate*release),
    gainL:n.level*Math.cos(pan),gainR:n.level*Math.sin(pan),
    slope:Math.exp(-n.decay/rate)};
}

function mixVoice(n,first,last,rate,L,R,offset){
  const begin=Math.max(n.a,first),end=Math.min(n.end,last);
  if(begin>=end)return;
  const age=begin-n.a;
  let gain=Math.exp(-age*n.decay/rate),phase=Math.imul(age,n.step);
  let index=offset+begin-first;
  const {table,step,rise,fall,slope,gainL,gainR}=n;
  for(let frame=begin;frame<end;frame++,index++){
    let sample;
    if(table){
      const cell=phase>>>20,frac=(phase&1048575)/1048576;
      sample=table[cell]+frac*(table[cell+1]-table[cell]);
      phase=(phase+step)|0;
    }else if(n.type==='heart'){
      const s=(frame-n.a)/rate;
      sample=Math.sin(tau*(49*s+1.7*(1-Math.exp(-s*36))));
    }else{
      // Continuous deterministic noise with a separate colour for each
      // brush, distant wash and offbeat. Keep the top octave rolled off.
      const x=frame-n.a;
      let hash=Math.imul(x^n.seed,0x45d9f3b);
      hash=Math.imul(hash^(hash>>>16),0x45d9f3b);
      const white=((hash^(hash>>>16))|0)/2147483648;
      n.low+=n.filter*(white-n.low);
      n.slow+=n.cut*(n.low-n.slow);
      sample=(n.low-n.slow)*n.boost;
    }
    const env=smooth((frame-n.a)*rise)*smooth((n.end-frame)*fall);
    const out=sample*env*gain;
    L[index]+=out*gainL;R[index]+=out*gainR;
    gain*=slope;
  }
}

// Stereo cross-delay plus a short, damped four-line reverb. Each channel
// uses a different path length, with no audio history outside these arrays.
function space(rate){
  const line=t=>new Float32Array(Math.round(rate*t));
  const a=line(.0813),b=line(.1031),c=line(.1397),d=line(.1669);
  const l=line(.397),r=line(.585);
  const damping=1-Math.exp(-tau*2700/rate);
  let A=0,B=0,C=0,D=0,el=0,er=0,k=0;
  return {
    clear(){for(const buf of [a,b,c,d,l,r])buf.fill(0);A=B=C=D=el=er=k=0},
    apply(L,R,offset,count,position,total){
      for(let i=0;i<count;i++,k++){
        const j=i+offset,x=L[j],y=R[j];
        const ia=k%a.length,ib=k%b.length,ic=k%c.length,id=k%d.length;
        const il=k%l.length,ir=k%r.length;
        el+=damping*(l[il]-el);er+=damping*(r[ir]-er);
        l[il]=y+.265*er;r[ir]=x+.265*el;
        A+=damping*(a[ia]-A);B+=damping*(b[ib]-B);
        C+=damping*(c[ic]-C);D+=damping*(d[id]-D);
        const u=x+.36*er,v=y+.36*el;
        a[ia]=u+.33*( A+B+C+D);
        b[ib]=v+.33*( A-B+C-D);
        c[ic]=v+.33*( A+B-C-D);
        d[id]=u+.33*( A-B-C+D);
        const fade=smooth((position+i)/(rate*.45))*smooth((total-position-i-1)/(rate*3.3));
        L[j]=fade*.98*Math.tanh(1.48*(x+.19*el+.114*(A-C+D)));
        R[j]=fade*.98*Math.tanh(1.48*(y+.19*er+.114*(B-D+C)));
      }
    }
  };
}

// Both the Web Audio queue and the WAV exporter pull samples from this
// engine. A seek starts the active instruments at the requested phase and
// resets the room, so skipping a shot cannot play stale echoes.
export function scoreRenderer(rate=24000,seconds=0){
  if(!Number.isInteger(rate)||rate<22050||rate>96000)throw RangeError('Unsupported sample rate');
  tables??=buildTables();notes??=compose();
  const voices=notes.map((n,i)=>{
    const v=voice(n,rate,i);
    if(!v.table){
      const [lp,hp,gain]=v.type==='air'?[4700,1750,1.4]:v.type==='brush'?[1900,465,1.7]:[1060,165,1.8];
      v.filter=1-Math.exp(-tau*lp/rate);v.cut=1-Math.exp(-tau*hp/rate);
      v.low=v.slow=0;v.boost=gain;
    }
    return v;
  });
  const total=Math.round(duration*rate),room=space(rate);
  let position=0;
  function seek(t){
    position=Number.isFinite(t)?((Math.round(t*rate)%total)+total)%total:0;
    room.clear();
    for(const v of voices)if(!v.table)v.low=v.slow=0;
  }
  seek(seconds);
  function render(L,R){
    if(L.length!==R.length||L===R)throw RangeError('Supply equal, separate stereo buffers');
    L.fill(0);R.fill(0);
    for(let offset=0;offset<L.length;){
      const count=Math.min(total-position,L.length-offset),end=position+count;
      for(const v of voices){
        if(v.a>=end)break;
        if(v.end>position)mixVoice(v,position,end,rate,L,R,offset);
      }
      room.apply(L,R,offset,count,position,total);
      position+=count;offset+=count;
      if(position===total)seek(0);
    }
  }
  return {render,seek,total};
}

// No AudioContext, timer, synthesis or permission request until play().
// The browser resamples small 24 kHz stereo blocks at its own device rate.
export function createScore(){
  const rate=24000,block=3000;
  let context,current,disposed=false;
  function pause(){
    const old=current;
    if(!old)return;
    current=null;
    clearInterval(old.timer);
    const now=context.currentTime;
    const gain=old.bus.gain;
    gain.cancelScheduledValues(now);gain.setValueAtTime(gain.value,now);
    gain.linearRampToValueAtTime(0,now+.022);
    for(const source of old.sources){
      try{source.stop(now+.024)}catch{} // An interrupted device may already be closed.
    }
    old.sources.clear();old.engine=null;
    setTimeout(()=>{
      old.bus.disconnect();
      if(!current&&context?.state==='running')context.suspend?.()?.catch(()=>{});
    },45);
  }
  function play(seconds=0){
    if(disposed)return false;
    pause();
    const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Audio)return false;
    try{
      context??=new Audio();
      const state=current={bus:context.createGain(),sources:new Set()};
      context.resume?.()?.catch(()=>{if(current===state)pause()});
      state.engine=scoreRenderer(rate,seconds);
      const start=context.currentTime+.035;
      state.bus.connect(context.destination);
      state.bus.gain.setValueAtTime(0,context.currentTime);
      state.bus.gain.linearRampToValueAtTime(.67,start+.085);
      let next=start;
      function fill(){
        if(current!==state)return;
        const now=context.currentTime;
        if(next<now){
          next=now+.022;state.engine.seek(seconds+next-start);
        }
        for(let n=0;n<2&&next<now+1.35;n++){
          const buf=context.createBuffer(2,block,rate);
          state.engine.render(buf.getChannelData(0),buf.getChannelData(1));
          const source=context.createBufferSource();
          source.buffer=buf;source.connect(state.bus);
          state.sources.add(source);
          source.onended=()=>{state.sources.delete(source);source.disconnect()};
          source.start(next);next+=block/rate;
        }
      }
      fill();
      state.timer=setInterval(()=>{try{fill()}catch{pause()}},65);
      return true;
    }catch{pause();return false}
  }
  function dispose(){
    pause();disposed=true;
    context?.close?.()?.catch(()=>{});
    context=null;
  }
  return {play,pause,dispose};
}
