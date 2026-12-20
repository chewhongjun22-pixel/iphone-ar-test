// Shared by the phone and C3. Only the six-character invitation goes into
// links. A per-tab credential restores a seat without creating a new pilot.
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),v=>alphabet[v&31]).join('');
export const validCode=s=>typeof s==='string'&&/^[A-Z0-9]{6}$/.test(s);
export const inviteURL=code=>new URL('/ar/?mission=race&room='+code,location.origin).href;
export const boardURL=code=>new URL('/c3/?room='+code,location.origin).href;
export const stored={
  get(key){try{return sessionStorage.getItem('bay-race.'+key)||''}catch{return ''}},
  set(key,v){try{if(v)sessionStorage.setItem('bay-race.'+key,v);else sessionStorage.removeItem('bay-race.'+key)}catch{}}
};
export const clock=ms=>{
  if(!Number.isFinite(ms))return '—';
  const t=Math.round(Math.max(0,ms)/10);
  return Math.floor(t/6000)+':'+String(Math.floor(t/100)%60).padStart(2,'0')+'.'+String(t%100).padStart(2,'0');
};
export const place=n=>n?String(n)+(['th','st','nd','rd'][n]||'th'):'DNF';
export async function copy(text){
  try{await navigator.clipboard.writeText(text);return true}catch{return false}
}
export async function shareInvite(url,title){
  const data={url,title};
  try{
    if(navigator.share&&(!navigator.canShare||navigator.canShare(data))){
      await navigator.share(data);
      return 'shared';
    }
  }catch(error){
    // Closing the sheet is a choice. Don't change the clipboard on cancel.
    if(error?.name==='AbortError')return 'cancelled';
  }
  return await copy(url)?'copied':'failed';
}
export class Session {
  constructor({code,role,create=false,name,gentle=false,mode='race',v,team,map,onState,onLink,onError}){
    if(!validCode(code))throw Error('A six-character room code is required.');
    this.code=code;this.key=(mode==='baylight'?'baylight.':'')+role+'.'+code;this.resume=create?'':stored.get(this.key);
    this.join={type:'join',v,role,create,name,gentle,mode,team};
    if(mode==='baylight'&&create)this.join.map=map;
    this.onState=onState;this.onLink=onLink;this.onError=onError;
    this.status='';this.attempt=0;this.offset=0;this.rtt=null;this.id='';this.host=false;
    this.open();
  }
  get connected(){return this.status==='live'}
  now(){return Date.now()+this.offset}
  link(status){
    if(this.status===status)return;
    this.status=status;this.onLink?.(status);
  }
  open(){
    clearTimeout(this.retry);
    if(this.stopped)return;
    this.link(this.attempt?'retry':'connecting');
    const url=new URL('/c3/live/'+this.code,location.href);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    let ws;
    try{ws=new WebSocket(url)}catch{return this.fail('Live rooms need a network connection. Try again or play solo.')}
    this.ws=ws;
    const current=()=>this.ws===ws&&!this.stopped;
    this.seen=performance.now();
    let lastPulse=this.seen,probing=false;
    const pulse=setInterval(()=>{
      if(!current()){clearInterval(pulse);return}
      const now=performance.now(),delayed=now-lastPulse>6000;
      lastPulse=now;
      // A sleeping tab or a slow GPU upload can delay the timer and a
      // healthy socket's queued pong together. Confirm once before closing.
      if(now-this.seen>10000){
        if(!delayed||probing||!this.connected){ws.close();this.retrySoon(ws);return}
        probing=true;
      }
      if(this.connected)this.send({type:'ping',at:Date.now()});
    },3000);
    this.pulse=pulse;
    ws.onopen=()=>{
      if(!current())return;
      ws.send(JSON.stringify({...this.join,resume:this.resume||undefined}));
    };
    ws.onmessage=({data})=>{
      if(!current())return;
      let m;
      try{m=JSON.parse(data)}catch{return}
      this.seen=performance.now();probing=false;
      if(m.type==='welcome'){
        this.id=m.id;this.host=m.host;this.attempt=0;this.rtt=null;
        this.resume=m.resume||'';
        this.join.create=false;
        stored.set(this.key,this.resume);
        this.link('live');
        this.send({type:'ping',at:Date.now()});
      }else if(m.type==='pong'){
        const dt=Date.now()-m.echo;
        if(dt<0||dt>4000)return;
        if(this.rtt==null||dt<this.rtt*1.5)this.offset=m.now+dt/2-Date.now();
        this.rtt=Math.round(dt);
      }else if(m.type==='state'&&this.connected){
        if(this.rtt==null)this.offset=m.now-Date.now();
        this.state=m;this.onState(m,this);
      }else if(m.type==='error'){
        if(m.fatal)this.fail(m.message,true,m.otherMode);
        else this.onError(m.message,false);
      }
    };
    ws.onclose=e=>{
      clearInterval(pulse);
      if(!current())return;
      if(e.code===4001)return this.fail('This pilot is active in another window.');
      this.retrySoon(ws);
    };
  }
  retrySoon(ws){
    if(this.stopped||this.ws!==ws)return;
    this.ws=null;clearInterval(this.pulse);
    if(++this.attempt>7)return this.fail('Room unavailable. Check your connection and rejoin.',false);
    this.link('retry');
    this.retry=setTimeout(()=>this.open(),Math.min(4000,300*2**this.attempt)+Math.random()*200);
  }
  send(msg){
    const w=this.ws;
    if(!this.connected||w?.readyState!==1||w.bufferedAmount>16000)return false;
    w.send(JSON.stringify(msg));return true;
  }
  fail(message,forget=true,otherMode){
    this.stop(false);
    if(forget)stored.set(this.key,'');
    this.onError(message,true,otherMode);
  }
  stop(leave=true){
    if(leave){this.send({type:'leave'});stored.set(this.key,'')}
    this.stopped=true;clearInterval(this.pulse);clearTimeout(this.retry);
    this.ws?.close();this.ws=null;this.status='closed';
  }
}

// C3 keeps each game's room in this tab while switching between the two boards.
export function linkGames(mode,code){
  stored.set('board.'+mode,code);
  for(const [key,id,base] of [['race','raceTab','/c3/'],['baylight','bayTab','/c3/baylight']]){
    const value=stored.get('board.'+key);
    if(validCode(value))document.getElementById(id).href=base+'?room='+value;
  }
}
