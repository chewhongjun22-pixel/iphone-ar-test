// Pure request policies for the Worker. No Cloudflare bindings in here, so
// the same rules run under the unit tests.

// Classic AR is the only page with a third-party dependency. Name the exact
// pinned package: a bare CDN host would let any injected markup load any
// package published to npm.
export const IONIC='https://cdn.jsdelivr.net/npm/@ionic/core@8.4.1/';
export const usesIonic=path=>path==='/ar/classic.html'||path==='/ar/sw.js';

// One IPv6 subscriber normally holds a whole /64 and can rotate through it at
// will. Count that network as one client. IPv4 stays per address.
export function clientKey(ip){
  if(typeof ip!=='string'||!ip)return 'local';
  const mapped=ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if(mapped)return mapped[1];
  if(!ip.includes(':'))return ip;
  const [head,tail]=ip.toLowerCase().split('::');
  const left=head?head.split(':'):[],right=tail?tail.split(':'):[];
  const groups=tail===undefined?left:[...left,...Array(Math.max(0,8-left.length-right.length)).fill('0'),...right];
  return groups.slice(0,4).map(group=>group.replace(/^0+(?=.)/,'')).join(':')+'::/64';
}

// Room commands that edit shared lobby state. Each accepted one is broadcast
// to the room and saved, so a socket gets a short burst and then a slow refill.
export const LOBBY=new Set(['ready','team','map','start','rematch','demo','end-demo']);
export const BURST=8,REFILL=2000;
export function allow(actor,now){
  actor.tokens??=BURST;actor.refill??=now;
  const earned=Math.floor((now-actor.refill)/REFILL);
  if(earned>0){actor.tokens=Math.min(BURST,actor.tokens+earned);actor.refill+=earned*REFILL}
  if(actor.tokens<=0)return false;
  actor.tokens--;
  return true;
}
