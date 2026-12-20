import test from 'node:test';
import assert from 'node:assert/strict';
import {shareInvite} from '../web/js/session.js';

const url='https://skyport.test/ar/?mission=race&room=BAY123';
const title='Join my Skyport race';
function browser(t,controls={}){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const writes=[];
  const value={clipboard:{writeText:async text=>writes.push(text)},...controls};
  Object.defineProperty(globalThis,'navigator',{value,configurable:true});
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'navigator',previous);
    else delete globalThis.navigator;
  });
  return writes;
}

test('a native room share sends just the supplied title and invitation',async t=>{
  let sent;
  const writes=browser(t,{share:async data=>{sent=data}});
  assert.equal(await shareInvite(url,title),'shared');
  assert.deepEqual(sent,{url,title});
  assert.deepEqual(writes,[]);
});

test('cancelling a share leaves the clipboard alone',async t=>{
  const writes=browser(t,{share:async()=>{throw new DOMException('Dismissed','AbortError')}});
  assert.equal(await shareInvite(url,title),'cancelled');
  assert.deepEqual(writes,[]);
});

test('unsupported or denied sharing copies the invite link, including for Baylight',async t=>{
  const writes=browser(t);
  const bay='https://skyport.test/ar/baylight.html?room=BAY123';
  assert.equal(await shareInvite(bay,'Join Baylight'),'copied');
  let attempts=0;
  navigator.share=async()=>{attempts++;throw new DOMException('Denied','NotAllowedError')};
  navigator.canShare=()=>false;
  assert.equal(await shareInvite(url,title),'copied');
  assert.equal(attempts,0);
  navigator.canShare=()=>true;
  assert.equal(await shareInvite(url,title),'copied');
  assert.equal(attempts,1);
  assert.deepEqual(writes,[bay,url,url]);
});

test('clipboard failure lets the calling room display manual sharing options',async t=>{
  browser(t,{clipboard:{writeText:async()=>{throw new Error('Denied')}}});
  assert.equal(await shareInvite(url,title),'failed');
  delete navigator.clipboard;
  assert.equal(await shareInvite(url,title),'failed');
});

// Run the real room setup handlers with just their form and storage APIs.
async function setup(t,params,session={},local={},window={}){
  const fields=new Map();
  const document={getElementById(id){
    if(!fields.has(id))fields.set(id,{
      id,value:'',textContent:'',open:false,
      setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},
      showModal(){this.open=true},close(){this.open=false},click(){this.onclick()},
      focus(){document.activeElement=this},select(){}
    });
    return fields.get(id);
  }};
  const storage=values=>({
    getItem:key=>values[key],setItem:(key,value)=>{values[key]=value},removeItem:key=>{delete values[key]}
  });
  const location=new URL(params,url);
  const history={replaceState(a,b,href){location.href=href}};
  for(const [key,value] of Object.entries({window,document,location,history,sessionStorage:storage(session),localStorage:storage(local)})){
    const before=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key]});
  }
  await import('../web/js/rooms.js?'+encodeURIComponent(t.name));
  const rooms=window.skyportRooms,field=document.getElementById;
  rooms.select('race');
  return {rooms,field,submit:()=>field('roomForm').onsubmit({preventDefault(){}})};
}

test('an invitation waits for confirmation even with a remembered nickname',async t=>{
  const session={},local={'bay-race.name':'Robin'};
  const {rooms,field,submit}=await setup(t,'?room=bay123',session,local);
  assert.equal(rooms.enabled,false);
  assert.equal(field('roomSetup').open,true);
  assert.equal(document.activeElement,field('racerName'));
  assert.equal(field('racerName').value,'Robin');
  assert.equal(field('racerRoom').value,'BAY123');
  field('racerName').value='  Kai  ';
  submit();
  assert.equal(rooms.enabled,true);
  assert.equal(field('roomSetup').open,false);
  assert.deepEqual(Object.fromEntries(location.searchParams),{mission:'race',room:'BAY123'});
  assert.equal(session['bay-race.name'],'Kai');
  assert.deepEqual(local,{'bay-race.name':'Kai'});
});

test('empty and malformed fields are flagged in the app, and only joining requires a code',async t=>{
  const {rooms,field,submit}=await setup(t,'?mission=race&room=');
  const pilot=field('racerName'),code=field('racerRoom');
  submit();
  assert.equal(document.activeElement,pilot);
  for(const input of [pilot,code]){
    assert.equal(input['aria-invalid'],'true');
    assert.ok(field(input.id+'Error').textContent);
  }
  pilot.value='...';pilot.oninput();submit();
  assert.match(field('racerNameError').textContent,/letter or number/);
  pilot.value='岚';pilot.oninput();code.value='abc';code.oninput();submit();
  assert.equal(document.activeElement,code);
  assert.equal(code.value,'ABC');
  assert.match(field('racerRoomError').textContent,/6 letters or numbers/);
  assert.equal(rooms.enabled,false);
  code.value='';code.oninput();
  field('newRoom').click();
  assert.equal(rooms.enabled,true);
  assert.match(location.searchParams.get('room'),/^[A-Z0-9]{6}$/);
});

test('the matching tab seat bypasses the prompt for a reconnect',async t=>{
  const {rooms,field}=await setup(t,'?room=BAY123',{'bay-race.pilot.BAY123':'private-seat'});
  assert.equal(rooms.enabled,true);
  assert.equal(field('roomSetup').open,false);
});

test('a same-tab reload reclaims its seat before flight loads, then releases the idle connection',async t=>{
  let socket,hidden;
  const old=globalThis.WebSocket;
  globalThis.WebSocket=class {
    constructor(url){socket=this;this.url=url}
    send(raw){this.sent=JSON.parse(raw)}
    close(){this.closed=true}
  };
  t.after(()=>{hidden?.();globalThis.WebSocket=old});
  const profile={performance:{getEntriesByType:()=>[{type:'reload'}]},
    addEventListener(type,fn){if(type==='pagehide')hidden=fn}};
  const session={'bay-race.pilot.BAY123':'private-seat','bay-race.name':'June'};
  const {rooms}=await setup(t,'?mission=race&room=BAY123',session,{},profile);
  assert.equal(socket.url.pathname,'/c3/live/BAY123');
  socket.onopen();
  assert.equal(socket.sent.resume,'private-seat');
  assert.equal(socket.sent.create,false);
  assert.equal(socket.sent.name,'June');
  rooms.select('sprint');
  assert.ok(socket.closed);
  assert.equal(session['bay-race.pilot.BAY123'],'private-seat');
});

test('a different room token cannot bypass the prompt or turn cancellation into a join',async t=>{
  const {rooms,field}=await setup(t,'?room=BAY123',{'bay-race.pilot.ELSE12':'unrelated'});
  assert.equal(field('roomSetup').open,true);
  field('roomCancel').click();
  assert.equal(location.searchParams.has('room'),false);
  assert.equal(rooms.enabled,false);
  rooms.select('race');
  assert.equal(field('roomSetup').open,false);
});
