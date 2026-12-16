// node --experimental-vm-modules scripts/desk.mjs [output-directory]
// Generate one offline file from the same application sources and data as
// preview.mjs. No running server or previously exported HTML is needed.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const script = fileURLToPath(import.meta.url);
const project = resolve(dirname(script), '..');
// Match preview.mjs even when a Windows editor left mixed line endings.
const read = name => readFileSync(resolve(project, 'public', name.replace(/^\/+/, '')), 'utf8').replaceAll('\r\n', '\n');
const safe = value => JSON.stringify(value).replaceAll('<', '\\u003c');
const asset = name => {
  const type = { '.svg':'image/svg+xml', '.woff2':'font/woff2', '.png':'image/png', '.webp':'image/webp' }[extname(name)];
  assert(type, 'Unsupported asset ' + name);
  return 'data:' + type + ';base64,' + readFileSync(resolve(project, 'public', name.replace(/^\/+/, ''))).toString('base64');
};
const inline = text => text.replace(/\/assets\/[-a-zA-Z0-9_./]+\.(?:svg|woff2|png|webp)/g, asset);

// The same class is used in Node protocol tests and embedded verbatim in the
// page. Each iframe has a single, role-bound channel. No external pilot, room,
// login fields, resume token or local storage participate in the desk.
export class DeskRelay {
  constructor(Round, send) {
    this.round = new Round();
    this.send = send;
    this.channels = { pilot:0, c3:0 };
    this.player = null;
    this.serial = 0;
    this.lastPose = -1;
    this.autoStart = true;
  }
  get players() { return this.player ? [this.player] : []; }
  state() {
    return { type:'state', players:this.players, events:[], ...this.round.snapshot() };
  }
  reply(side, message) {
    if (this.channels[side]) this.send(side, this.channels[side], message);
  }
  tick(dt = 0) {
    this.round.step(this.player ? Math.min(.25, Math.max(0, dt)) : 0, this.players);
    const state = this.state();
    this.reply('c3', state);
    this.reply('pilot', state);
    return state;
  }
  drop(side) {
    if (side === 'pilot' && this.player) {
      this.round.note(this.player.name + ' landed');
      this.player = null;
      this.round.step(0, []);
    }
    this.channels[side] = 0;
  }
  receive(side, channel, message) {
    if (!Object.hasOwn(this.channels, side) || !Number.isSafeInteger(channel) || channel < 1 || !message) return;
    const pilot = side === 'pilot';
    if (message.type === 'join') {
      if (message.role !== (pilot ? 'pilot' : 'observer')) return;
      if (pilot && !['explore','delivery','tag'].includes(message.mission)) return;
      if (this.channels[side] === channel) return;
      this.drop(side);
      this.channels[side] = channel;
      if (pilot) {
        this.lastPose = -1;
        this.player = { id:'kite-' + (++this.serial), name:'Kite 27', mission:message.mission, x:-245, y:125, z:80,
          yaw:0, score:0, stage:0, it:false, cooldown:0 };
        if (this.autoStart && this.round.phase === 'lobby') {
          this.round.handle('desk', {type:'cmd',op:'start'}, this.players);
        }
        this.autoStart = false;
        this.round.note('Kite 27 launched');
      }
      this.reply(side, {type:'welcome',id:pilot ? this.player.id : 'desk',room:'BAY27',commander:!pilot});
      this.tick();
      return;
    }
    if (channel !== this.channels[side]) return;
    if (message.type === 'close') { this.drop(side);this.tick();return; }
    if (message.type === 'pose' && pilot) {
      const {x,y,z,yaw,score,stage,seq} = message;
      if (!Number.isSafeInteger(seq) || seq <= this.lastPose ||
          ![x,y,z,yaw].every(Number.isFinite) || Math.abs(x)>1558 || Math.abs(z)>1382 || y<0 || y>400 ||
          ![score,stage].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000)) return;
      this.lastPose = seq;
      // The practice bot is intentionally absent on C3 and earns no team score.
      Object.assign(this.player, {x,y,z,yaw,score:this.player.mission==='tag'?0:score,stage});
      return;
    }
    const allowed = pilot ? ['ack','report'].includes(message.type) : message.type === 'cmd';
    const error = allowed ? this.round.handle(pilot ? this.player.id : 'desk', message, this.players) : 'Unavailable in this view';
    if (error) this.reply(side, {type:'error',message:error});
    else this.tick();
  }
}

// Runs only in an isolated srcdoc frame. Mirror the tiny event interface that
// the two existing clients use. The parent validates the source iframe.
function startFrame(entry, data) {
  const channelName = 'skyport.desk';
  const post = message => parent.postMessage({bridge:channelName,...message}, '*');
  const sessions = new Map();
  let serial = 0;
  class DeskPort {
    static OPEN = 1;
    constructor() {
      this.id = ++serial;
      this.bufferedAmount = this.readyState = 0;
      sessions.set(this.id, this);
      queueMicrotask(()=>{
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(raw) {
      if (this.readyState===1) post({id:this.id,payload:JSON.parse(raw)});
    }
    close() {
      if(this.readyState===3) return;
      this.readyState = 3;
      sessions.delete(this.id);
      post({id:this.id,payload:{type:'close'}});
      this.onclose?.();
    }
  }
  addEventListener('message', e=>{
    if(e.source !== parent || e.data?.bridge !== channelName) return;
    if(['auto','low','high'].includes(e.data.quality))globalThis.skyportQuality=e.data.quality;
    if(e.data.split!=null)globalThis.deskSplit=!!e.data.split;
    if(e.data.view != null) { globalThis.deskPaused = !e.data.view;return; }
    const port = sessions.get(e.data.id);
    if (port?.readyState===1) port.onmessage?.({data:JSON.stringify(e.data.payload)});
  });
  globalThis.DeskPort = DeskPort;
  globalThis.deskMode = mode => post({mode});
  globalThis.switchDesk = view => post({switchTo:view});
  globalThis.deskData = async name => {
    if(!Object.hasOwn(data, name)) throw Error('Missing local resource');
    return {ok:true, json:async()=>structuredClone(data[name])};
  };
  const pilot = entry === 'skyport/js/fly.js';
  const swap = document.getElementById(pilot ? 'command' : 'fly');
  swap.onclick = e=>{e.preventDefault();globalThis.switchDesk(pilot?'c3':'pilot')};
  import(entry).then(()=>post({ready:true})).catch(error=>{
    console.error(error);
    const fault=document.getElementById(pilot?'fault':'progress');
    fault.hidden=false;
    fault.textContent='This view needs a current browser with WebGL 2 and JavaScript enabled.';
    post({failed:true});
  });
}

// Fail loudly on a source change rather than silently shipping a network
// client, a dead control or stale workshop data.
function replace(source, pattern, replacement) {
  const result = source.replace(pattern, replacement);
  assert.notEqual(result, source, 'Desk adapter did not match ' + pattern);
  return result;
}
function adaptPilot(code) {
  code = replace(code, 'function connect() {',
    "function connect() {\n  if(globalThis.soloTable){disconnect();put('signal','Solo practice');return}");
  code = replace(code, "setStartView(query.get('view')==='table');",
    "setStartView(!!globalThis.soloTable||query.get('view')==='table');");
  code = replace(code, /  const url=new URL\('\/live'[\s\S]*?const ws=socket=new WebSocket\(url\);/,
    '  const ws=socket=new globalThis.DeskPort();');
  code = replace(code, 'WebSocket.OPEN', 'globalThis.DeskPort.OPEN');
  code = replace(code, /call\.value=storage\.read\('pilot'\).*?;/, "call.value='Kite 27';");
  code = replace(code, /byId\('command'\)\.href=[^;\n}]+/, "byId('command').href='#c3'");
  code = replace(code, "put('signal','Live · '+code)", "put('signal','Linked to C3')");
  code = replace(code, "if(performance.now()-lastSnapshot>6000) { socket.close(); return; }", '');
  return code;
}

function adaptConsole(code) {
  code = replace(code, /sock=new WebSocket\([^;]*\);/, 'sock=new globalThis.DeskPort();');
  code = replace(code, "const link='/fly?room='+room;", "const link='#pilot';");
  code = replace(code, "demo=qs.has('demo')", 'demo=false');
  code = replace(code, /function unlock\(\)\s*\{[\s\S]*?\n\}\s*function invite\(\)\s*\{[\s\S]*?\n\}/,
    "function unlock(){flash('Command controls are active in this offline desk.')}\n" +
    "function invite(){globalThis.switchDesk('pilot')}\n" +
    "function quick(){const p=state.players[0];if(!p)return invite();" +
    "if(state.orders.length)return select(p.id);const i=nearest(p);assign(sites[i].slice(1),sites[i][0],p)}\n" +
    "function nearest(p){return Math.hypot(p.x+29,p.y-105,p.z+233)>100?3:5}");
  code = replace(code, /function assign\(point,text\)\{\s*const p=player\(\);/, "function assign(point,text,p=player()){");
  code = replace(code,/demo:\(\)=>location\.assign\([^\n]+/,"quick,challenge:()=>show('round'),");
  code = replace(code,/   foot=demo\?action\('live'[^\n]+/,
    "   foot=!n?action('invite','Open pilot'):r.phase!=='active'?action('challenge','Team challenge'):" +
    "orders.length?action('quick',orders[0].ack?'Accepted · View route':'Sent · View route'):action('quick','Assign '+sites[nearest(players[0])][0],'primary');");
  code = replace(code,/Join room '\+room\+' on the pilot app to see your flight here\./,
    'Launch a flight to see your drone here. Use the assignment button to send a route.');
  code = replace(code,"(demo?'Rehearsal':'Room '+room)", "('Desk · '+r.score+' pts')");
  code = replace(code, /'Live'/g,"'Linked'");
  code = replace(code,'Earn 25 points for each C3 arrival and 100 for each live tag in ten minutes. Personal medals count separately.',
    'Each C3 arrival earns 25 team points. Practice tags and mission points are separate.');
  code = replace(code,"$('roomBtn').onclick=invite;", "$('roomBtn').hidden=true;");
  code = replace(code,"'Command access':'Unlock command'", "'About command':'Unlock command'");
  code = replace(code,"$('screen').onclick=async()=>", "$('screen').hidden=true;$('screen').onclick=async()=>");
  return code;
}

// Keep a single module/data copy in the download. Each frame instantiates
// its own map and camera when the page opens.
function packageDesk() {
  const imports = {};
  const lookup = JSON.parse(read('fly.html').match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  const inlineJS = source => 'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
  function bundle(file) {
    const key = 'skyport'+file;
    if(Object.hasOwn(imports,key)) return key;
    imports[key]=null;
    let code=read(file);
    if(file==='/js/fly.js') code=adaptPilot(code);
    if(file==='/js/console.js') code=adaptConsole(code);
    if(file==='/js/world.js') {
      // Keep the relay running while a pane is out of view.
      code=replace(code,/function render\(t,[^)]*\)\{/,'$&if(globalThis.deskPaused)return;');
    }
    if(code.includes('localStorage')) {
      code='const memory=new Map();const volatile={getItem:key=>memory.get(key),setItem:(key,v)=>memory.set(key,v)};\n'+
        code.replaceAll('localStorage','volatile');
    }
    if(!file.startsWith('/vendor/')) {
      code=code.replace(/\bfetch\(/g,'globalThis.deskData(');
      assert.doesNotMatch(code, /\b(WebSocket|localStorage|sessionStorage|XMLHttpRequest|EventSource|indexedDB)\b|\bfetch\(|location\.assign\(/,file);
    }
    code=code.replace(/(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])([./\w-]+)\2/g, (whole,prefix,q,spec)=>{
      const path=lookup[spec] || posix.resolve(posix.dirname(file), spec);
      return prefix+q+bundle(path)+q;
    });
    imports[key]=inlineJS(code);
    return key;
  }

  function screen(name) {
    const html = read(name);
    const entry = bundle(html.match(/<script type="module" src="([^"]+)"/)[1]);
    const css = inline(read(html.match(/<link rel="stylesheet" href="([^"]+)"/)[1]));
    const body = inline(html.match(/<body>([\s\S]*?)<\/body>/)[1]
      .replace(/<script type="module"[^>]+><\/script>/, '')
      .replaceAll(' href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener"',' title="Map data © OpenStreetMap contributors, ODbL"'));
    return { entry, css, body };
  }

  const pilot=screen('fly.html'),c3=screen('index.html');
  pilot.body=pilot.body.replace('Command view','View C3').replace('href="/"','href="#c3"')
    .replace('Chase friends or a practice drone.', 'Chase the practice drone.')
    .replace('PILOT SIMULATOR','KITE 27').replace('Tabletop AR','Tabletop')
    .replace('id="callsign"', 'id="callsign" readonly').replace('id="room"','id="room" readonly');
  pilot.css+='\n.fields,.event,.flightQuality,#hangar header .brand,#hangar #command{display:none} .training{margin-top:8px}';
  c3.body=c3.body.replace('href="/fly" target="_blank" rel="noopener"','href="#pilot"')
    .replace('Fly a drone','Pilot').replace('Marina Bay &nbsp; / &nbsp; ','');
  c3.css+='\n#roomBtn,#screen{display:none!important}';

  const data=Object.fromEntries(['/data/marina.json','/data/missions.json'].map(file=>[file,JSON.parse(read(file))]));
  assert(data['/data/marina.json'].buildings.length>2000);
  assert(data['/data/missions.json'].explore.length>=2);
  assert(Object.hasOwn(imports,'skyport/shared/round.js'));
  for(const view of [pilot,c3]) {
    assert.doesNotMatch(view.body, /<script|\b(?:src|href)="(?:\/|https?:)/);
    assert.doesNotMatch(view.css, /url\((?!data:)/);
  }
  return {imports, data, pilot, c3};
}

function frameHTML(view,pkg,boot) {
  const json=value=>JSON.stringify(value).replaceAll('<','\\u003c');
  const end='</scr'+'ipt>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><base href="about:srcdoc">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
    '<title>'+(view===pkg.pilot?'Pilot':'Command')+'</title><style>'+view.css+'</style>'+
    '<script type="importmap">'+json({imports:pkg.imports})+end+'</head><body>'+view.body+
    '<script type="module">('+boot.toString()+')('+json(view.entry)+','+json(pkg.data)+');'+end+
    '</body></html>';
}

// The camera view runs as a separate top-level page. The two isolated desk
// frames retain their original permissions and never receive camera frames.
async function cameraPilot(pkg) {
  globalThis.soloTable=true;
  globalThis.deskData=async name=>{
    if(!Object.hasOwn(pkg.data,name))throw Error('Missing local resource');
    return {ok:true,json:async()=>structuredClone(pkg.data[name])};
  };
  const map=document.createElement('script');
  map.type='importmap';
  map.textContent=JSON.stringify({imports:pkg.imports});
  document.head.append(map);
  document.title='Skyport · Tabletop AR';
  const panel=document.createElement('template');
  panel.innerHTML=pkg.pilot.body;
  const style=document.querySelector('head style');
  style.textContent=pkg.pilot.css+
    '\n#assist{display:none!important} #hangar header .brand,.flightQuality{display:flex}';
  document.body.replaceChildren(panel.content);
  const link=document.getElementById('command');
  link.remove();
  document.querySelector('.eyebrow').textContent='SINGAPORE  /  SOLO CAMERA';
  document.getElementById('startTable').lastChild.textContent='Tabletop AR';
  await import(pkg.pilot.entry);
}

async function runDesk(pkg) {
  const params=new URLSearchParams(location.search);
  if(params.get('view')==='ar')return cameraPilot(pkg);
  const $=id=>document.getElementById(id);
  const panes={pilot:$('pilot'),c3:$('c3')};
  const compact=matchMedia('(max-width: 969px)');
  const {Round}=await import(pkg.imports['skyport/shared/round.js']);
  const port=(key,payload)=>panes[key].contentWindow.postMessage({bridge:'skyport.desk',...payload},'*');
  const relay=new DeskRelay(Round,(side,id,payload)=>port(side,{id,payload}));
  const query=new URLSearchParams(location.search),quality=$('graphics');
  if(['auto','low','high'].includes(query.get('quality')))quality.value=query.get('quality');
  const route=query.get('view');
  let layout=['both','c3'].includes(route)?route:'pilot';
  const sync=key=>port(key,{view:visible(key),quality:quality.value,split:layout==='both'});
  const arLink=()=>$('cameraView').href='?view=ar&quality='+quality.value;
  arLink();
  quality.onchange=()=>{arLink();for(const key of Object.keys(panes))sync(key);activate(focus)};
  let lastOrder=null,lastScore=0;
  let goal='pilot',focus='pilot';
  let arrivedUntil=0,failed=false,mode='hangar';

  function visible(side){return layout==='both'||layout===side}
  function display(mode,side) {
    layout=mode==='both'&&compact.matches?'pilot':mode;
    document.body.dataset.layout=layout;
    for(const button of document.querySelectorAll('[data-layout-button]')) {
      button.setAttribute('aria-pressed',String(button.dataset.layoutButton===layout));
    }
    for(const key of Object.keys(panes)) {
      const shown=visible(key);
      panes[key].inert=!shown;
      panes[key].setAttribute('aria-hidden',String(!shown));
      sync(key);
    }
    if(side && visible(side)) {
      focus=side;
      panes[side].focus({preventScroll:true});
      panes[side].contentWindow.focus();
    }
  }
  function activate(side) {
    display(layout==='both'?'both':side,side);
  }
  for(const button of document.querySelectorAll('[data-layout-button]')) {
    button.onclick=()=>{
      const next=button.dataset.layoutButton;
      display(next,next==='both'?focus:next);
    };
  }
  compact.addEventListener('change',()=>{if(compact.matches&&layout==='both')display(focus)});
  $('guide').onclick=()=>$('instructions').showModal();
  $('dismiss').onclick=()=>$('instructions').close();
  $('jump').onclick=()=>activate(goal);
  $('instructions').addEventListener('close',()=>activate(focus));
  const write=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};
  function stage(step,hint,side) {
    goal=side;
    write('stage',step);write('hint',hint);
    write('jump',side==='c3'?'Focus C3':'Focus pilot');
  }

  function status(state) {
    const {round:r,orders,players}=state;
    const pilot=players[0],order=orders[0];
    const time=String(Math.floor(r.remaining/60)).padStart(2,'0')+':'+String(r.remaining%60).padStart(2,'0');
    write('score',String(r.score));write('clock',r.phase==='debrief'?'Final':r.phase==='paused'?'Paused':time);
    if(r.score>lastScore) arrivedUntil=performance.now()+4700;
    lastScore=r.score;
    if(order && order.id!==lastOrder) activate('pilot');
    lastOrder=order?.id;
    if(failed) return;
    if(!pilot&&mode==='sprint')return stage('Sprint','Fly the eight gates in order. Your best run becomes a ghost.','pilot');
    if(!pilot&&mode==='lesson')return stage('Training','Follow the lesson on the pilot display.','pilot');
    if(r.phase==='debrief') return stage('Debrief','Open C3 to review the flight and reset the round.','c3');
    if(r.phase==='paused') return stage('Paused','Use the trophy in C3 to resume team scoring.','c3');
    if(!pilot) return stage('01   Launch','Choose Explore and launch to connect your pilot to C3.','pilot');
    if(r.phase==='lobby') return stage('Ready','Open the trophy in C3 and start a challenge.','c3');
    if(order && !order.ack) return stage('03   Accept','Select Acknowledge on the pilot display to accept '+order.text+'.','pilot');
    if(order) {
      const range=Math.round(Math.hypot(order.x-pilot.x,order.y-pilot.y,order.z-pilot.z));
      const dy=order.y-pilot.y;
      const height=Math.abs(dy)>30?' '+(dy>0?'Climb':'Descend')+' '+Math.round(Math.abs(dy))+' m.':'';
      return stage('04   Fly · '+range+' m','Face goal (F), then fly forward (W).'+height+' Stop within 45 m.','pilot');
    }
    if(performance.now()<arrivedUntil) return stage('+25   Arrival','Team points awarded. Send another assignment or keep flying.','c3');
    stage('02   Assign','Select Assign in the C3 roster, then Send assignment.','c3');
  }
  addEventListener('message',e=>{
    const side=Object.keys(panes).find(key=>panes[key].contentWindow===e.source);
    const m=e.data;
    if(!side||m?.bridge!=='skyport.desk') return;
    if(side==='pilot'&&['hangar','explore','delivery','tag','sprint','lesson','tour'].includes(m.mode)){
      mode=m.mode;document.body.dataset.mode=mode;
      if(mode==='tour')display('pilot','pilot');
      return;
    }
    if(m.ready) {sync(side);return}
    if(m.failed) {failed=true;stage('View unavailable','Open this file in a modern browser with WebGL 2 enabled.',side);return}
    if(m.switchTo==='pilot'||m.switchTo==='c3') {activate(m.switchTo);return}
    relay.receive(side,m.id,m.payload);
    status(relay.state());
  });
  for(const [key,pane] of Object.entries(panes)) {
    pane.addEventListener('focus',()=>{focus=key});
    pane.srcdoc=frameHTML(pkg[key],pkg,startFrame);
  }
  display(layout,layout==='both'?'pilot':layout);
  let last=performance.now();
  setInterval(()=>{
    const now=performance.now();
    status(relay.tick(document.hidden?0:(now-last)/1000));
    last=now;
  },100);
  status(relay.state());
}

export async function buildDesk() {
  const pkg=packageDesk();
  const modules = new Map();
  const js = url=>Buffer.from(url.slice(url.indexOf(',')+1),'base64').toString('utf8');
  for (const [key,url] of Object.entries(pkg.imports)) {
    const code = js(url);
    for(const [,spec] of code.matchAll(/\bfrom\s*['"]([./\w-]+)['"]/g)) {
      assert(Object.hasOwn(pkg.imports,spec), 'Unresolved import in '+key+': '+spec);
    }
    if(vm.SourceTextModule) modules.set(key,new vm.SourceTextModule(code, {identifier:key}));
  }
  for (const view of [pkg.pilot,pkg.c3]) {
    const frame=frameHTML(view,pkg,startFrame);
    const map=JSON.parse(frame.match(/<script type="importmap">(.*?)<\/script>/s)[1]);
    assert(map.imports[view.entry]);
    const bootstrap=frame.match(/<script type="module">(.*?)<\/script>/s)[1];
    new vm.Script(bootstrap);
    if(vm.SourceTextModule) {
      await modules.get(view.entry).link(spec=>modules.get(spec));
      new vm.SourceTextModule(bootstrap);
    }
  }
  const boot=[DeskRelay,startFrame,frameHTML,cameraPilot,runDesk].map(f=>f.toString()).join('\n')+'\n'+
    'runDesk('+safe(pkg)+').catch(error=>{console.error(error);const message=document.getElementById("fault")||document.getElementById("hint");if(message){message.hidden=false;message.textContent="Could not load this view. Use a current browser with JavaScript and WebGL 2 enabled."}});';
  assert(!/<\/script/i.test(boot),'Premature end of desk script');
  new vm.Script(boot);
  if(vm.SourceTextModule) new vm.SourceTextModule(boot);
  const notices=['vendor/three-LICENSE.txt','assets/fonts/dm-sans-OFL.txt','assets/fonts/space-grotesk-OFL.txt'].map(read);
  const css=inline(styles);
  return [head,'<link rel="icon" href="'+asset('assets/mark.svg')+'">',
    '<style>'+css+'</style></head><body data-layout="pilot" data-mode="hangar">',
    inline(body),'<script type="application/json" id="licenses">'+safe(notices)+'</script>',
    '<script type="module">'+boot+'</script></body></html>'].join('\n');
}

const head=`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b121d">
<meta http-equiv="Content-Security-Policy" content="connect-src 'none'; object-src 'none'; img-src data:; font-src data:; media-src data:; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; form-action 'none'">
<title>Skyport · Marina Bay flight desk</title>`;

const styles=`
@font-face{font-family:DM;src:url(/assets/fonts/dm-sans-latin.woff2)}
@font-face{font-family:Space;src:url(/assets/fonts/space-grotesk-latin.woff2)}
* {box-sizing:border-box}
:root{color-scheme:dark;--sand:#ff9b65;--aqua:#9fe5fa;--muted:#b4c3d5;--line:#2a384b;--side:clamp(14px,2vw,38px);--mono:"SFMono-Regular",Consolas,monospace}
body{background:#0c1421;color:#f8fbff;margin:0;height:100vh;height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr) auto;font:14px/1.35 DM,system-ui,sans-serif;overflow:hidden}
header,footer,.brand,.score,.layout,.left,.right,.mark{display:flex;align-items:center}
header,footer{padding:0 var(--side);gap:16px}
header{height:66px;justify-content:space-between;background:#0e1724;border-bottom:1px solid var(--line)}
.brand{font:600 21px/1 Space,DM,sans-serif;letter-spacing:-.04em;gap:10px}
.brand img{width:30px;height:30px}
.left,.right{gap:20px}
.mark{font:600 11px var(--mono);letter-spacing:.085em;color:#88dab3;gap:8px;text-transform:uppercase}
.mark::before{content:'';display:block;width:7px;height:7px;border-radius:50%;background:currentColor}
button{font:600 14px DM,system-ui,sans-serif;border:1px solid transparent;background:none;color:inherit;border-radius:8px;cursor:pointer;min-height:37px;padding:0 14px;white-space:nowrap;touch-action:manipulation}
button:focus-visible{outline:2px solid var(--aqua);outline-offset:3px}
button:hover{background:#25374d;color:#fff}
#guide{border-color:var(--line);color:#d5e3f5}
.layout{padding:3px;background:#080f18;border:1px solid var(--line);gap:3px;border-radius:12px}
.layout button{color:var(--muted);min-height:33px;padding:0 17px}
.layout button[aria-pressed=true]{background:#283951;color:white;box-shadow:0 1px 5px #0004}
.score{gap:9px;font:600 12px var(--mono);text-transform:uppercase;color:var(--muted)}
#score{font:600 23px Space,DM,sans-serif;color:var(--sand);line-height:1}
#clock{font:500 15px var(--mono);border-left:1px solid var(--line);padding:3px 0 3px 14px;margin-left:5px;color:white}
main{position:relative;display:grid;grid-template-columns:minmax(0,45fr) minmax(0,55fr);gap:2px;background:#344152;isolation:isolate}
iframe{border:0;display:block;width:100%;height:100%;min-height:0;background:#081120}
body:not([data-layout=both]) main{display:block}
body:not([data-layout=both]) iframe{position:absolute;inset:0}
iframe[aria-hidden=true]{visibility:hidden;pointer-events:none}
footer{height:60px;border-top:1px solid var(--line);background:#0b131f}
#stage{color:var(--sand);font:600 12px var(--mono);text-transform:uppercase;letter-spacing:.075em;white-space:pre}
#hint{flex:1;color:#d8e4f3}
#jump,#dismiss{background:#a1e4fa;color:#07121e}
#jump:hover,#dismiss:hover{background:#d7f2ff}
dialog{background:#101d2c;color:inherit;width:min(92vw,500px);max-height:88dvh;border:1px solid #344762;border-radius:18px;padding:25px}
dialog::backdrop{background:#040914bc;backdrop-filter:blur(4px)}
h1{font:600 30px Space,DM,sans-serif;letter-spacing:-.05em;margin:0 0 18px}
ol{padding-left:21px;line-height:1.55}
li{margin-bottom:10px;padding-left:5px}
li::marker{color:var(--sand)}
p{color:var(--muted);line-height:1.6}
#dismiss{width:100%;margin-top:7px}
kbd{font:600 13px var(--mono);color:var(--aqua)}
@media(max-width:1080px){.left,.right{gap:11px}.mark{display:none}header{height:57px}footer{gap:11px}}
@media(max-width:969px){[data-layout-button=both]{display:none}#hint{font-size:13px}.brand{font-size:18px}.layout button{padding:0 13px}.score{gap:5px}#clock{font-size:13px}.score #score{font-size:20px}}
@media(max-width:740px){header,footer{gap:9px;padding:0 10px}header{height:52px}.layout{padding:2px;border-radius:10px}.layout button{font-size:13px;padding:0 11px;min-height:31px}.brand span,#clock{display:none}.brand img{width:26px;height:26px}.score{font-size:10px}button{font-size:13px;padding:0 10px}.right{gap:8px}#stage{letter-spacing:.02em;font-size:11px}footer{height:65px}#hint{font-size:12px}}
@media(max-width:550px){#stage,.score span{display:none}.score::before{content:'Team'}.score{flex-direction:column;gap:0}.score #score{font-size:17px}.layout button{padding:0 9px}.brand img{width:22px;height:22px}footer{padding-bottom:env(safe-area-inset-bottom);height:calc(67px + env(safe-area-inset-bottom))}}
@media(max-height:555px) and (orientation:landscape){header{height:42px}footer{height:43px}button{min-height:31px}.layout button{min-height:26px}#stage{display:none}#hint{font-size:12px}}
.render-preset{display:flex;align-items:center;gap:4px;color:#e1eaf6;background:#192538;border:1px solid #35425b;border-radius:9px;padding-left:10px}
.render-preset select{background:#192538;color:inherit;font:600 13px DM,sans-serif;min-height:34px;border:0;border-radius:8px;padding:0 5px;cursor:pointer}
.render-preset svg{color:var(--sand)}
#cameraView{font:600 13px DM,sans-serif;color:#d6e5f2;display:flex;gap:6px;align-items:center;border-radius:8px;padding:0 10px;min-height:34px;text-decoration:none}
#cameraView svg{color:#a8dfef}
#cameraView:hover{background:#263145}
#cameraView:focus-visible{outline:2px solid #a8dfef}
@media(max-width:550px){#cameraView{padding:0 6px}#cameraView svg{display:none}}
@media(max-width:390px){header .left{display:none}}
@media(max-width:1020px){.right,.left{gap:9px}.score #clock,.left .mark{display:none}}
@media(max-width:620px){.right{gap:5px}.score{display:none}.render-preset{padding-left:0}.render-preset svg{display:none}.render-preset select{min-height:31px}.left .brand{gap:0}}
@media(max-width:370px){.left{display:none}}

body{background:#080f1c}
header{background:#0a111f;border-color:#233047;height:58px}
.brand{font-size:17px;letter-spacing:.11em;font-weight:700}
.mark{color:#9baec6;border-left:1px solid #334053;padding-left:18px;font-size:10px}
.mark::before{display:none}
.layout{background:transparent;border:none}
.layout button{font-size:13px;letter-spacing:.012em}
.layout button[aria-pressed=true]{color:#ffc296;background:#352824;box-shadow:inset 0 0 0 1px #81513d}
body[data-mode=hangar][data-layout=pilot] footer,
body:is([data-mode=hangar],[data-mode=sprint],[data-mode=lesson]) .score,
body[data-mode=tour] :is(header,footer){display:none}
body[data-mode=tour]{grid-template-rows:minmax(0,1fr)}
body[data-mode=tour] main{grid-row:1}
footer{height:49px}
@media(min-width:1081px){header{display:grid;grid-template-columns:1fr auto 1fr}.right{justify-self:end;gap:14px}}
@media(max-width:740px){header{height:48px}footer{height:56px;line-height:1.2}}
@media(max-width:480px){header{gap:4px}.layout button{padding:0 10px}.render-preset select,#guide{font-size:12px}#guide{min-height:33px}}
@media(max-height:555px) and (orientation:landscape){header{height:42px}footer{height:42px}}
`;

const body=`
<header>
 <div class="left"><div class="brand"><img src="/assets/mark.svg" alt=""><span>SKYPORT</span></div><div class="mark">Flight desk</div></div>
 <nav class="layout" aria-label="View">
  <button data-layout-button="pilot" aria-pressed="true">Pilot</button>
  <button data-layout-button="both" aria-pressed="false">Split view</button>
  <button data-layout-button="c3" aria-pressed="false">C3</button>
  <a id="cameraView" href="?view=ar" target="_blank" rel="noopener" aria-label="Open solo tabletop AR in a new tab">
    <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="1.7" fill="none" aria-hidden="true"><path d="M8 6l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"/><circle cx="12" cy="12.5" r="4"/></svg>
    AR
  </a>
 </nav>
 <div class="right">
  <div class="score" aria-label="Team score and timer"><span>Team</span><strong id="score">0</strong><span>pts</span><time id="clock">10:00</time></div>
  <label class="render-preset" title="Graphics quality"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" aria-hidden="true"><path d="m3 7 9-5 9 5-9 5Z M3 12l9 5 9-5 M3 17l9 5 9-5"/></svg>
    <select id="graphics" aria-label="Graphics quality"><option value="auto">Auto</option><option value="high">Ultra</option><option value="low">Eco</option></select>
  </label>
  <button id="guide">Guide</button>
 </div>
</header>
<main>
 <iframe id="pilot" title="Kite 27 pilot simulator" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
 <iframe id="c3" title="Marina Bay C3 flight control" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>
</main>
<footer>
 <strong id="stage" aria-live="polite">01   Launch</strong>
 <span id="hint">Preparing the local pilot and C3 displays…</span>
 <button id="jump">Focus pilot</button>
</footer>
<dialog id="instructions" aria-labelledby="help-title">
 <h1 id="help-title">Your first C3 assignment</h1>
 <ol>
  <li>Choose <b>Explore</b> in Pilot and launch. The team clock starts when Kite 27 joins C3. The flight lesson is optional.</li>
  <li>Switch to <b>C3</b> or <b>Split view</b>. Select <b>Assign ArtScience</b> in the Pilots panel. Review the route and select <b>Send assignment</b>.</li>
  <li>In Pilot, select <b>Acknowledge</b> and <b>Face goal</b>. Hold <kbd>W</kbd> or push the right stick forward. Release inside 45 m to earn <b>25 team points</b>.</li>
  <li>For a different destination, select the pilot in C3, choose <b>Assign route</b> and pick a point on the map. The trophy opens team controls and replay after the round.</li>
 </ol>
 <p>Use <kbd>W A S D</kbd> to move, <kbd>↑ ↓</kbd> to change height, <kbd>← →</kbd> to turn, <kbd>F</kbd> to face the goal and <kbd>C</kbd> to switch cameras. Switch panes at the top or use the focus button below.</p>
 <p><b>Graphics</b> &nbsp; Auto adapts to your device. Ultra keeps reflections on and supersamples the image. Use Eco on slower devices.</p>
 <p><b>AR</b> opens solo practice in a separate tab. Launch in Tabletop and tap Use camera. The model responds to touch and supported device rotation. You can also play with the camera off. C3 stays in this tab.</p>
 <p>Both views share one local simulation. Air tag uses a practice drone. Personal scores are separate. Reloading clears all progress.</p>
 <p>Map data © OpenStreetMap contributors under ODbL. openstreetmap.org/copyright</p>
 <button id="dismiss">Back to the desk</button>
</dialog>`;

if (process.argv[1] && resolve(process.argv[1]) === script) {
  const output=resolve(process.argv[2]||resolve(project,'preview'));
  const html=await buildDesk();
  mkdirSync(output,{recursive:true});
  const path=resolve(output,'Skyport-Desk.html');
  if(!existsSync(path)||readFileSync(path,'utf8')!==html)writeFileSync(path,html);
  console.log(path,Buffer.byteLength(html),'bytes',vm.SourceTextModule?'· both frame module graphs linked':'');
}
