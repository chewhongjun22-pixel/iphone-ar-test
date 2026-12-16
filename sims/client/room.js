// Credentials stay in this tab. A shared URL contains only a public join code.
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>alphabet[n&31]).join('');
export const codeOK=v=>typeof v==='string'&&/^[A-HJ-NP-Z2-9]{6}$/.test(v);
export function inviteURL(code) {
  return new URL('/sims/?room='+code,location.origin).href;
}
const key=code=>'sims.seat.'+code;
export function forget(code) {try{sessionStorage.removeItem(key(code))}catch{}}
export function ticket(code) {try{return sessionStorage.getItem(key(code))}catch{return null}}

export class Room {
  constructor(code,options,hooks) {
    this.code=code;this.hooks=hooks;this.host=false;this.id='';this.online=false;
    this.token=options.create?null:ticket(code);this.options=options;
    this.tries=0;this.offset=0;this.connect();
  }
  now(){return Date.now()+this.offset}
  connect() {
    if(this.stopped)return;
    this.hooks.status(this.tries?'retry':'connecting');
    const url=new URL('/sims/live/'+this.code,location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    let ws;
    try{ws=new WebSocket(url.href)}catch{return this.fatal('Live rooms require a network connection.')}
    this.ws=ws;
    const current=()=>!this.stopped&&ws===this.ws;
    this.seen=Date.now();
    clearInterval(this.pulse);
    this.pulse=setInterval(()=>{
      if(!current())return;
      if(Date.now()-this.seen>(this.online?29000:13500)){ws.close();return}
      if(this.online)this.send({type:'ping',at:Date.now()});
    },8000);
    ws.onopen=()=>{
      if(current())this.send({type:'join',v:2,...(this.token?{resume:this.token}:this.options)});
    };
    ws.onmessage=e=>{
      if(!current())return;
      const msg=JSON.parse(e.data);
      this.seen=Date.now();
      if(msg.type==='error'){
        if(msg.fatal)this.fatal(msg.message);
        else this.hooks.error(msg.message);
      }else if(msg.type==='welcome'){
        this.token=msg.token;this.id=msg.id;this.host=msg.host;this.options={};
        try{sessionStorage.setItem(key(this.code),msg.token)}catch{}
      }else if(msg.type==='frame'){
        if(!this.online){
          this.offset=msg.now-Date.now();this.online=true;this.tries=0;this.hooks.status('live');
        }
        this.hooks.frame(msg);
      }else if(msg.type==='pong'){
        const rtt=Date.now()-msg.at;
        if(rtt>=0&&rtt<1300)this.offset=.8*this.offset+.2*(msg.now-Date.now()+rtt/2);
      }
    };
    ws.onerror=()=>{};
    ws.onclose=()=>{
      if(!current())return;
      this.online=false;
      clearInterval(this.pulse);
      if(!this.token && this.tries>=2)return this.fatal('Cannot reach the room. Check the code or try again.');
      this.hooks.status('retry');
      this.retry=setTimeout(()=>this.connect(),Math.min(5000,500*2**this.tries++));
    };
  }
  send(msg) {
    if(this.ws?.readyState!==1)return false;
    try{this.ws.send(JSON.stringify(msg));return true}catch{return false}
  }
  act(action){
    if(!this.online || !this.send({type:'action',action}))this.hooks.error('Reconnecting. Try again when the room is live.');
  }
  stop(leave=false) {
    if(leave){this.send({type:'leave'});forget(this.code)}
    this.stopped=true;clearTimeout(this.retry);clearInterval(this.pulse);
    this.ws?.close();
  }
  fatal(message) {
    this.stop();forget(this.code);
    this.hooks.fail(message);
  }
}
