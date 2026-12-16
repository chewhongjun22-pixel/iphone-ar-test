import {DurableObject} from 'cloudflare:workers';
import {Board,crews,programme} from './client/engine.js';
import {label} from './client/city.js';
import release from './.build/sims/version.json';

const CAP=5, TTL=6*3600_000, V=5;
const requiredVersion=mode=>mode==='crossing'?4:mode==='flags'?3:2;
const newTown=city=>city?.theme==='town'&&(city.defences?.length||/[~bB]/.test(city.cells));
const policy="default-src 'self'; base-uri 'none'; object-src 'none'; img-src 'self' data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'";
const refuse=(status,text)=>new Response(text,{status,headers:{'Cache-Control':'no-store'}});
export default {
  async fetch(req,env) {
    const url=new URL(req.url),key=url.pathname;
    if(!['GET','HEAD'].includes(req.method))return refuse(405,'Read only');
    if(key==='/sims/status')return Response.json({ok:true,protocol:V,players:CAP,...release},{headers:{'Cache-Control':'no-store'}});
    const room=/^\/sims\/live\/([A-HJ-NP-Z2-9]{6})$/.exec(key);
    if(room) {
      if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return refuse(426,'Live connection required');
      const origin=req.headers.get('Origin');
      if(origin&&origin!==url.origin)return refuse(403,'Wrong origin');
      if(!(await env.CONNECTIONS.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return refuse(429,'Try again shortly.');
      return env.TABLES.get(env.TABLES.idFromName(room[1])).fetch(req);
    }
    if(key==='/sims'){url.pathname+='/';return Response.redirect(url.href,308)}
    if(!key.startsWith('/sims/'))return refuse(404,'Unknown path');
    if(key==='/sims/')url.pathname+='index.html';
    // The previous HTML preloaded modules at the root. Keep those URLs
    // working for already-open tabs without caching the aliases as immutable.
    if(key!=='/sims/loader.js'&&/^\/sims\/[\w.-]+\.(?:js|css|woff2)$/.test(key)){
      url.pathname='/sims/v-'+release.release+'/'+key.slice(6);
      return Response.redirect(url.href,302);
    }
    const response=await env.ASSETS.fetch(new Request(url,req));
    if(url.pathname!=='/sims/index.html')return response;
    const page=new Response(response.body,response);
    page.headers.set('Content-Security-Policy',policy+'; connect-src \'self\' '+(url.protocol==='https:'?'wss://':'ws://')+url.host);
    page.headers.set('Permissions-Policy','microphone=(), camera=(), geolocation=()');
    page.headers.set('Cache-Control','no-store, no-transform');
    page.headers.set('X-Sims-Release',release.release);
    return page;
  }
};
const send=(ws,data)=>{try{ws.send(typeof data==='string'?data:JSON.stringify(data))}catch{}};
const close=(ws,msg)=>{try{ws.close(4001,msg)}catch{}};
const error=(ws,message,fatal=false)=>send(ws,{type:'error',message,fatal});

// Host authority, the simulation clock and all routes live in one room.
// Empty and paused rooms need no simulation timer or connected browser host.
export class ExerciseTable extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env);
    this.board=null;this.seats=[];this.sockets=new Map();
    this.tickTimer=null;this.pending=null;this.expiry=0;
    this.ctx.blockConcurrencyWhile(async()=>{
      const data=await ctx.storage.get('table');
      if(data&&data.expiry>Date.now()) {
        this.board=new Board(data.city,data);
        this.board.undo=data.undo||[];this.board.redo=data.redo||[];
        this.seats=data.seats;this.expiry=data.expiry;
      }
      for(const ws of ctx.getWebSockets()) {
        const {id,v}=ws.deserializeAttachment()||{};
        if(!this.seats.some(s=>s.id===id)){close(ws,'Rejoin');continue}
        this.sockets.set(ws,this.connection(id,v));
      }
      if(this.board) {
        this.board.tick(Date.now());
        this.board.rejoin(this.liveIds());
        this.pauseIfAlone();
        this.timer();
      }
    });
  }
  connection(id=null,v=2){return {id,v,credit:18,strikes:0,when:Date.now()}}
  fetch() {
    if(this.sockets.size>=12)return refuse(429,'Room is busy.');
    const pair=new WebSocketPair(),ws=pair[1];
    this.ctx.acceptWebSocket(ws);
    this.sockets.set(ws,this.connection());
    const timeout=setTimeout(()=>{if(this.sockets.get(ws)?.id===null)this.reject(ws,'Enter a room code to join.')},10000);
    this.sockets.get(ws).timeout=timeout;
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  seated(id){return [...this.sockets.values()].some(a=>a.id===id)}
  liveIds(){return this.seats.filter(s=>s.host||this.seated(s.id)).map(s=>s.id)}
  pauseIfAlone(){
    const g=this.board?.game;
    if(g?.phase==='live'&&(!this.seated('director')||
      (g.mode==='crossing'&&g.seats.some(id=>id&&!this.seated(id))))) {
      const now=Date.now();
      this.board.tick(now);
      if(g.phase==='live')this.board.act({type:'pause'},{host:true},now);
      this.save();
    }
  }
  save(soon=false) {
    if(this.pending && !soon)return;
    clearTimeout(this.pending);
    const flush=()=>{
      this.pending=null;
      if(!this.board)return;
      const {city,game,rev,undo,redo}=this.board;
      const expiry=Date.now()+TTL;
      if(!this.expiry||expiry-this.expiry>3600_000){
        this.expiry=expiry;this.ctx.storage.setAlarm(expiry);
      }
      this.ctx.storage.put('table',{city,game,rev,undo,redo,expiry,seats:this.seats});
    };
    if(soon) flush();
    else this.pending=setTimeout(flush,1400);
  }
  timer() {
    if(this.board?.game?.phase!=='live'){
      clearInterval(this.tickTimer);this.tickTimer=null;return;
    }
    if(!this.tickTimer)this.tickTimer=setInterval(()=>{
      if(this.board.tick(Date.now())){this.publish();this.save();this.timer()}
    },220);
  }
  publish() {
    if(!this.board)return;
    const people=this.seats.filter(a=>this.seated(a.id)).map(({id,name,host,crew,planner,reviewRev})=>({
      id,name,host,crew:crew||'',planner:!!planner,reviewed:!host&&reviewRev===this.board.rev
    }));
    const message=JSON.stringify({type:'frame',now:Date.now(),people,...this.board.snapshot()});
    for(const [ws,a] of this.sockets)if(a.id)send(ws,message);
  }
  reject(ws,message) {
    error(ws,message,true);this.drop(ws);close(ws,'Cannot join');
  }
  join(ws,a,m,now) {
    // Older tabs can finish the existing planner and relief exercises.
    if(!Number.isInteger(m.v)||m.v>V||m.v<requiredVersion(this.board?.game?.mode)||
      (m.v<5&&newTown(this.board?.city||m.city)))
      return this.reject(ws,'Refresh Sims to join this room.');
    if(m.create && this.board)return this.reject(ws,'That room exists. Create another room.');
    if(!m.create && !this.board)return this.reject(ws,'Room not found. Check the code with the director.');
    let seat=this.seats.find(p=>p.token===m.resume);
    if(!seat) {
      if(m.resume && !m.create)return this.reject(ws,'Your seat expired. Join again with your name.');
      this.seats=this.seats.filter(s=>s.host||this.seated(s.id)||s.until>now);
      if(this.seats.length>=CAP+1)return this.reject(ws,'All five player places are taken.');
      const host=m.create===true;
      if(!this.board){
        if(!host)return this.reject(ws,'Only the director can create a room.');
        try{this.board=new Board(m.city)}catch{return this.reject(ws,'Choose a valid city to host.')}
      }
      const name=host?'Director':label(m.name,16);
      if(!name)return this.reject(ws,'Enter a player name.');
      if(this.seats.some(p=>p.name.toLowerCase()===name.toLowerCase()))return this.reject(ws,'Choose a different player name.');
      seat={name,id:host?'director':crypto.randomUUID().slice(0,12),token:crypto.randomUUID(),host};
      this.seats.push(seat);
    }
    clearTimeout(a.timeout);
    a.id=seat.id;a.v=m.v;ws.serializeAttachment({id:seat.id,v:m.v});
    for(const [old,other] of this.sockets)if(ws!==old&&other.id===seat.id){
      this.sockets.delete(old);error(old,'Your seat opened in another tab.',true);close(old,'Replaced');
    }
    seat.until=0;
    send(ws,{type:'welcome',id:seat.id,token:seat.token,host:seat.host});
    this.board.tick(now);
    if(this.board.game?.round===seat.round)this.board.rejoin(this.liveIds(),seat.slot,seat.id);
    else this.board.rejoin(this.liveIds());
    this.publish();this.timer();this.save(seat.host);
  }
  webSocketMessage(ws,raw) {
    const a=this.sockets.get(ws);if(!a)return;
    const now=Date.now();
    a.credit=Math.min(18,a.credit+(now-a.when)/150);a.when=now;
    if(typeof raw!=='string'||raw.length>2800||a.credit<1) {
      if(++a.strikes>=5 || typeof raw!=='string' || raw.length>2800)this.reject(ws,'Reconnect to the room.');
      else error(ws,'Slow down for a moment.');
      return;
    }
    a.credit--;a.strikes=0;
    let m;try{m=JSON.parse(raw)}catch{return this.reject(ws,'Invalid message.')}
    if(!m||typeof m!=='object')return this.reject(ws,'Invalid message.');
    if(!a.id){
      if(m.type!=='join')return this.reject(ws,'Join the room first.');
      return this.join(ws,a,m,now);
    }
    if(m.type==='ping')return send(ws,{type:'pong',now,at:Number(m.at)||0});
    const actor=this.seats.find(s=>s.id===a.id);if(!actor)return this.reject(ws,'Rejoin the room.');
    if(m.type==='leave'){
      if(actor.host)return this.finish('The director closed this room.');
      this.drop(ws,true);close(ws,'Left');return;
    }
    let changed=this.board.tick(now);
    try{
      if(m.type==='action'&&m.action?.type==='review'){
        // One acknowledgement per player and revision. A new town edit or
        // assignment requires a new review. This is advisory for the host.
        const {rev,crew}=m.action;
        if(actor.host||this.board.game||this.board.city.theme!=='town')throw Error('Open the player briefing before the exercise.');
        if(rev!==this.board.rev||crew!==(actor.crew||''))throw Error('Review the updated briefing first.');
        if(actor.reviewRev!==rev){
          if(programme(this.board.city,this.board.net).issue)throw Error('The plan still has unresolved issues.');
          actor.reviewRev=rev;changed=true;
        }
      }
      else if(m.type==='action'&&m.action?.type==='permit'){
        const {id,planner}=m.action;
        const seat=this.seats.find(s=>s.id===id&&!s.host);
        if(!actor.host||!seat||typeof planner!=='boolean')throw Error('Only the director can appoint planners.');
        if(!!seat.planner!==planner){seat.planner=planner;changed=true}
      }
      else if(m.type==='action'&&m.action?.type==='assign'){
        const {id,crew}=m.action;
        const seat=this.seats.find(s=>s.id===id&&!s.host);
        if(!actor.host||!seat||typeof crew!=='string'||(crew&&!Object.hasOwn(crews,crew)))
          throw Error('Only the director can assign a player to a crew.');
        if((seat.crew||'')!==crew){
          seat.crew=crew;delete seat.reviewRev;changed=true;
        }
      }
      else if(m.type==='action'){
        const a=m.action;
        const layout=a?.type==='load'?a.city:a?.type==='undo'?this.board.undo.at(-1):
          a?.type==='redo'?this.board.redo.at(-1):null;
        const extended=newTown(layout)||a?.type==='defence'||
          this.board.city.theme==='town'&&a?.type==='paint'&&(a.kind==='b'||a.kind==='~');
        const version=extended?5:a?.type==='start'?requiredVersion(a.mode):2;
        if(version>2&&[...this.sockets.values()].some(p=>p.id&&p.v<version))
          throw Error('Ask everyone to refresh Sims for this exercise.');
        changed=this.board.act(m.action,actor,now,this.liveIds())||changed;
      }
      else throw Error('Unknown message.');
    }catch(e){error(ws,e.message)}
    if(changed){this.publish();this.save();this.timer()}
  }
  drop(ws,leave=false) {
    const a=this.sockets.get(ws);if(!a)return;
    clearTimeout(a.timeout);this.sockets.delete(ws);
    const seat=this.seats.find(s=>s.id===a.id);
    if(!seat||this.seated(seat.id))return;
    if(leave&&!seat.host)this.seats=this.seats.filter(s=>s!==seat);
    else seat.until=Date.now()+45000;
    this.board.tick(Date.now());this.pauseIfAlone();
    if(this.board.game?.mode==='flags'){
      seat.slot=this.board.game.seats.indexOf(seat.id);seat.round=this.board.game.round;
      this.board.rejoin(this.liveIds());
    }
    this.publish();this.timer();this.save(seat.host);
  }
  webSocketClose(ws){this.drop(ws);try{ws.close(1000)}catch{}}
  webSocketError(ws){this.drop(ws)}
  finish(text) {
    clearInterval(this.tickTimer);clearTimeout(this.pending);
    this.tickTimer=null;this.pending=null;this.board=null;this.seats=[];this.expiry=0;
    for(const [ws,a] of this.sockets){clearTimeout(a.timeout);error(ws,text,true);close(ws,'Closed')}
    this.sockets.clear();this.ctx.storage.deleteAll();this.ctx.storage.deleteAlarm();
  }
  alarm(){this.finish('Room expired. Start a new exercise.')}
}
