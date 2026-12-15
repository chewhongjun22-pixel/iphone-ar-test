import { DurableObject } from 'cloudflare:workers';
import { RaceRoom, ROOM_TTL } from './room.mjs';
import { raceProtocol } from '../public/js/race.js';
import { PROTOCOL as BAYLIGHT } from '../web/baylight/game.js';
import { BaylightRoom } from './baylight.mjs';
import { decodeField } from './terrain.mjs';
import { IONIC, usesIonic, clientKey, LOBBY, allow } from './guard.mjs';
import terrain from './generated/field.json';
import build from './generated/build.json';

let flightField;
const deny=(status,message)=>new Response(message,{status,headers:{'Cache-Control':'no-store'}});
const secure=(response,url,ar)=>{
  const result=new Response(response.body,response),h=result.headers;
  const cdn=usesIonic(url.pathname)?' '+IONIC:'';
  const ws=(url.protocol==='https:'?'wss://':'ws://')+url.host;
  h.set('Content-Security-Policy',"default-src 'self'; script-src 'self' "+build.hashes+cdn+"; script-src-attr 'none'; style-src 'self' 'unsafe-inline'"+cdn+"; img-src 'self' data: blob:; media-src 'self' blob: mediastream:; font-src 'self'; connect-src 'self' "+ws+cdn+"; worker-src 'self'; frame-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  h.set('Permissions-Policy',(ar?'camera=(self), gyroscope=(self), accelerometer=(self), magnetometer=(self)':'camera=(), gyroscope=(), accelerometer=(), magnetometer=()')+', microphone=(), geolocation=(), screen-wake-lock=(self), web-share=(self)');
  h.set('Referrer-Policy','no-referrer');
  h.set('X-Content-Type-Options','nosniff');
  if((response.ok||response.status===304)&&url.pathname.endsWith('.html'))h.set('X-Skyport-Shell',build.release);
  // Keep inline import maps byte-stable for CSP while allowing compression
  // for the larger ES modules and city data.
  h.set('Cache-Control','public, max-age=0, must-revalidate'+(url.pathname.endsWith('.html')?', no-transform':''));
  return result;
};

export default {
  async fetch(req,env){
    const url=new URL(req.url),path=url.pathname;
    if(!['GET','HEAD'].includes(req.method))return deny(405,'Read only');
    const live=path.match(/^\/c3\/live\/([A-Z0-9]{6})$/);
    if(live){
      if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')return deny(426,'WebSocket required');
      const origin=req.headers.get('Origin');
      // Native URLSession has no browser origin. Never allow a foreign web page.
      if(origin&&origin!==url.origin)return deny(403,'Wrong origin');
      const key=clientKey(req.headers.get('CF-Connecting-IP'));
      if(!(await env.CONNECT_LIMIT.limit({key})).success)return deny(429,'Please wait before reconnecting.');
      return env.RACES.get(env.RACES.idFromName(live[1])).fetch(req);
    }
    if(path==='/c3/status')return Response.json({ok:true,release:build.release,protocol:raceProtocol,baylightProtocol:BAYLIGHT,capacity:5},
      {headers:{'Cache-Control':'no-store'}});
    if(!/^\/(?:ar|c3)(?:\/|$)/.test(path))return deny(404,'Not found');
    if(path==='/ar'||path==='/c3'){url.pathname+='/';return Response.redirect(url.href,308)}
    if(path==='/ar/'||path==='/c3/')url.pathname+='index.html';
    if(path==='/c3/baylight'||path==='/c3/baylight/')url.pathname='/c3/baylight.html';
    const response=await env.ASSETS.fetch(new Request(url,req));
    return secure(response,url,path.startsWith('/ar/')&&!path.startsWith('/ar/baylight'));
  }
};

const refresh='Baylight has new rules. Reload the page to rejoin.';
const say=(ws,data)=>{try{ws.send(JSON.stringify(data))}catch{}};
const close=(ws,code,reason)=>{try{ws.close(code,reason)}catch{}};
const validCode=code=>code===1000||code>=3000&&code<=4999?code:1000;
// A full gallery, returning host, five pilots and a replacement connection.
const GALLERY=18, SOCKETS=25;
const SAVE_GAP=2000, OVERLAY_GAP=80;

// A room has its own Cloudflare event loop and its own clock. No shared
// registry of pilots or rooms. Only a countdown or active game runs a timer.
function openGame(saved,mode=saved?.mode,version){
  return mode==='baylight'?new BaylightRoom(saved):new RaceRoom(flightField??=decodeField(terrain),saved,version);
}
export class RaceHub extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.clients=new Map();
    this.timer=null;
    this.revision=-1;
    this.saved=0;
    this.flush=null;
    this.overlay=null;
    this.alarmAt=Infinity;
    ctx.blockConcurrencyWhile(async()=>{
      const stored=await ctx.storage.get('race');
      this.alarmAt=(await ctx.storage.getAlarm())??Infinity;
      if(stored){
        this.game=openGame(stored.game);
        this.expires=stored.expires;
        this.revision=this.game.revision;
      }
      const now=Date.now();
      for(const ws of ctx.getWebSockets()){
        const actor=ws.deserializeAttachment();
        // A Durable Object may restore sockets from the previous release.
        if(this.game?.mode==='baylight'&&actor?.id&&actor.v!==BAYLIGHT){
          say(ws,{type:'error',message:refresh,fatal:true});
          ws.serializeAttachment(null);close(ws,4003,'Reload Baylight');continue;
        }
        if(actor)this.clients.set(ws,actor);
      }
      if(this.game){
        for(const p of this.game.pilots){
          if(p.online&&![...this.clients.values()].some(a=>a.id===p.id))this.game.disconnect(p.id,now);
        }
        this.sync(now);
      }
    });
  }
  schedule(at){
    if(at>=this.alarmAt)return;
    this.alarmAt=at;
    this.ctx.storage.setAlarm(at);
  }
  fetch(){
    if(this.clients.size>=SOCKETS)return deny(429,'This room has too many viewers.');
    const [client,server]=Object.values(new WebSocketPair());
    const now=Date.now();
    this.ctx.acceptWebSocket(server);
    const actor={last:now,bucket:now,packets:0};
    server.serializeAttachment(actor);
    this.clients.set(server,actor);
    this.schedule(now+10000);
    return new Response(null,{status:101,webSocket:client});
  }
  reject(ws,reason,otherMode){
    say(ws,{type:'error',message:reason,fatal:true,otherMode});
    this.drop(ws,Date.now());
    close(ws,4003,'Join rejected');
  }
  webSocketMessage(ws,raw){
    const now=Date.now(),a=this.clients.get(ws);
    if(!a)return;
    if(now-a.bucket>1000){a.bucket=now;a.packets=0}
    if(++a.packets>50||typeof raw!=='string'||raw.length>1024)return this.reject(ws,'Invalid or excessive messages.');
    let m;
    try{m=JSON.parse(raw)}catch{return this.reject(ws,'Invalid message.')}
    if(!m||typeof m.type!=='string')return this.reject(ws,'Invalid message.');
    a.last=now;
    if(!a.id){
      if(m.type!=='join'||(m.mode==='baylight'?m.v!==BAYLIGHT:m.v!==1&&m.v!==raceProtocol))
        return this.reject(ws,m.mode==='baylight'?refresh:'Refresh to use the latest version of Skyport.');
      if(!this.game&&m.create!==true)return this.reject(ws,'Room not found. Check the six-character code.');
      if(this.game&&m.create===true)return this.reject(ws,'That room code is already in use.');
      const mode=m.mode??'race';
      if(!['race','baylight'].includes(mode))return this.reject(ws,'Unknown game mode.');
      if(this.game&&(this.game.mode??'race')!==mode){
        const other=this.game.mode??'race';
        return this.reject(ws,other==='race'?'This is a Race room. Open Race to join.':
          'This is a Baylight room. Open Baylight to join.',other);
      }
      // Leave capacity for every pilot and a replacement socket during reload.
      const returning=typeof m.resume==='string'&&m.resume===this.game?.host;
      if(m.role==='watch'&&!returning&&[...this.clients.values()].filter(c=>c.id==='watch').length>=GALLERY){
        return this.reject(ws,'The spectator gallery is full. Try again later.');
      }
      // A failed first join must never reserve a room or create a storage record.
      const game=this.game??openGame(undefined,mode,m.v);
      const token=crypto.randomUUID();
      const result=game.join(m,now,token);
      if(result.error)return this.reject(ws,result.error);
      this.game=game;
      Object.assign(a,result,{v:m.v});
      if(a.id!=='watch'){
        for(const [old,other] of this.clients)if(old!==ws&&other.id===a.id){
          this.clients.delete(old);old.serializeAttachment(null);close(old,4001,'Seat resumed elsewhere');
        }
      }
      ws.serializeAttachment(a);
      const resume=a.host?this.game.host:this.game.pilots.find(p=>p.id===a.id)?.token;
      say(ws,{type:'welcome',id:a.id,host:!!a.host,resume});
      // Spectators are not part of a game snapshot. Only the new viewer
      // needs the current frame unless joining also advanced the game.
      this.sync(now,{only:a.id==='watch'?ws:null});
      return;
    }
    if(m.type==='ping'){
      ws.serializeAttachment(a);
      say(ws,{type:'pong',now,echo:Number.isFinite(m.at)?m.at:null});
      return;
    }
    if(m.type==='leave'){
      this.drop(ws,now,true);close(ws,1000,'Left room');return;
    }
    if(!this.game)return this.reject(ws,'This room has closed.');
    const phase=this.game.phase;
    const cancel=phase==='countdown'&&m.type==='ready'&&m.ready===false;
    if(LOBBY.has(m.type)&&!cancel&&!allow(a,now)){
      if(!a.slowed)say(ws,{type:'error',message:'Too many changes. Wait a moment and try again.'});
      a.slowed=true;
      return;
    }
    if(LOBBY.has(m.type))a.slowed=false;
    const deferrable=(m.type==='mark'||m.type==='ready'&&phase==='lobby')&&
      !this.game.pilots.some(p=>!p.online&&p.until&&p.until<=now);
    const message=this.game.command(a,m,now);
    if(message)say(ws,{type:'error',message});
    const viewChanged=this.game.viewChanged;
    if(viewChanged)this.game.viewChanged=false;
    if(this.game.revision!==this.revision||viewChanged&&!this.game.active){
      // A command can also advance the clock or expire a seat. Only batch
      // a single cosmetic change, never a simultaneous game transition.
      const delta=this.game.revision-this.revision;
      const defer=deferrable&&delta===1&&phase===this.game.phase;
      const overlay=defer&&m.type==='mark'||viewChanged&&delta===0;
      this.sync(now,{defer,overlay});
    }
  }
  drop(ws,now,leave=false){
    const actor=this.clients.get(ws);
    if(!actor)return;
    this.clients.delete(ws);
    try{ws.serializeAttachment(null)}catch{}
    if(actor.id&&this.game){
      if(actor.id!=='watch')this.game.disconnect(actor.id,now,leave);
      this.sync(now);
    }
  }
  webSocketClose(ws,code){
    this.drop(ws,Date.now());close(ws,validCode(code),'Closed');
  }
  webSocketError(ws){this.drop(ws,Date.now());close(ws,4002,'Connection lost')}
  persist(now){
    clearTimeout(this.flush);
    this.flush=null;
    this.saved=now;
    this.ctx.storage.put('race',{game:this.game.save(),expires:this.expires});
  }
  broadcast(now,only){
    if(!only){
      clearTimeout(this.overlay);
      this.overlay=null;
    }
    const packet=JSON.stringify(this.game.snapshot(now));
    for(const [ws,a] of this.clients)if(a.id&&(!only||ws===only)){
      try{ws.send(packet)}catch{}
    }
  }
  sync(now,{frame=false,only=null,defer=false,overlay=false}={}){
    const g=this.game;
    if(!g)return;
    const before=g.revision;
    g.advance(now);
    if(before!==g.revision)defer=overlay=false;
    const changed=this.revision!==g.revision;
    this.revision=g.revision;
    const occupied=[...this.clients.values()].some(a=>a.id);
    const expires=occupied?0:this.expires||now+ROOM_TTL;
    const lifetimeChanged=expires!==this.expires;
    this.expires=expires;
    if(lifetimeChanged||changed&&!defer||g.active&&now-this.saved>=3000){
      this.persist(now);
    }else if(changed){
      // Leading checkpoint plus one bounded trailing save. The timer also
      // flushes the last quiet lobby edit when no more packets arrive.
      const remaining=SAVE_GAP-(now-this.saved);
      if(remaining<=0)this.persist(now);
      else this.flush??=setTimeout(()=>this.persist(Date.now()),remaining);
    }
    if(changed||frame||only||overlay){
      // Live games already send a frame every 80/100 ms. In the lobby,
      // coalesce simultaneous drawings and view updates into one frame.
      if(!overlay)this.broadcast(now,changed?null:only);
      else if(!g.active)this.overlay??=setTimeout(()=>this.broadcast(Date.now()),OVERLAY_GAP);
    }
    if(g.active&&!this.timer)this.timer=setInterval(()=>this.sync(Date.now(),{frame:true}),g.mode==='baylight'?100:80);
    if(!g.active&&this.timer){clearInterval(this.timer);this.timer=null}
    for(const p of g.pilots)if(!p.online&&p.until)this.schedule(p.until);
    if(this.clients.size)this.schedule(now+20000);
    if(this.expires)this.schedule(this.expires);
  }
  async alarm(){
    this.alarmAt=Infinity;
    const now=Date.now();
    for(const [ws,a] of this.clients){
      if(now-a.last>(a.id?20000:8000)){
        this.drop(ws,now);close(ws,4002,'No heartbeat');
      }
    }
    if(!this.clients.size&&!this.game||this.expires&&this.expires<=now){
      this.game=null;this.expires=0;this.revision=-1;
      if(this.timer)clearInterval(this.timer);
      clearTimeout(this.flush);clearTimeout(this.overlay);
      this.timer=this.flush=this.overlay=null;
      await this.ctx.storage.deleteAll();
      if(this.clients.size)this.schedule(now+10000);
    }else if(this.game)this.sync(now);
    else if(this.clients.size)this.schedule(now+10000);
  }
}
