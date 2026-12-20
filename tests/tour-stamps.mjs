import test from 'node:test';
import assert from 'node:assert/strict';
import {mapStops} from '../public/js/cinema.js';
import {createTourStamps} from '../public/js/tour-stamps.js';
import {Tabletop} from '../public/js/tabletop.js';
import {PerspectiveCamera,Vector3} from '../public/vendor/three.module.js';

function setup(storage,names=mapStops){
  let reads=0;
  function element(){
    const classes=new Set(),attrs=new Map();
    return {
      style:{},dataset:{},children:[],hidden:false,
      append(...nodes){this.children.push(...nodes)},
      classList:{contains:key=>classes.has(key),toggle(key,on){if(on)classes.add(key);else classes.delete(key)}},
      setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),getAttribute:k=>attrs.get(k),
      get offsetWidth(){reads++;return 14+7*this.dataset.short.length},
      get offsetHeight(){reads++;return 24},
      getBoundingClientRect(){reads++;return this.rect??{left:0,top:0,bottom:0,right:0}}
    };
  }
  const mapDock=element(),mapPins=element(),toast=element(),tools=element();
  mapDock.querySelector=()=>tools;
  const stops=names.map(s=>({...s,pin:element(),focus:new Vector3().copy(s)}));
  const old=globalThis.document;
  let tour;
  try{
    globalThis.document={createElement:element,getElementById:id=>({mapDock,mapPins,toast}[id])};
    tour=createTourStamps(stops,storage);
  }finally{if(old)globalThis.document=old;else delete globalThis.document}
  const [button]=tools.children,[sheet]=mapDock.children,[fact,book]=sheet.children;
  return {tour,stops,button,sheet,fact,stamps:book.children,labels:mapPins.children,tools,toast,reads:()=>reads};
}

test('only landmark visits earn stamps and a pinned fact follows the arrows',()=>{
  const writes=[];
  const {tour,stops,button,sheet,fact,stamps,labels}=setup({
    read:()=>null,save:(key,value)=>writes.push([key,JSON.parse(value)])
  });
  tour.visit(0);
  assert.equal(button.type,'button');
  assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.equal(button.getAttribute('aria-controls'),sheet.id);
  assert.equal(sheet.hidden,true);
  assert.equal(writes.length,0);
  assert.equal(stamps.length,9);
  assert.deepEqual(labels.map(el=>el.textContent),mapStops.slice(1).map(s=>s.name));
  tour.visit(1);
  assert.equal(sheet.hidden,true,'a first discovery does not interrupt the map');
  button.onclick();
  assert.equal(button.getAttribute('aria-expanded'),'true');
  assert.equal(button.getAttribute('aria-describedby'),fact.id);
  const facts=new Set();
  for(let i=1;i<stops.length;i++){
    tour.visit(i);tour.visit(i); // Reframes and returning from the flyover are idempotent.
    assert.equal(writes.length,i);
    assert.deepEqual(writes.at(-1),['map.stamps.v1',mapStops.slice(1,i+1).map(s=>s.name)]);
    assert.equal(sheet.hidden,false);
    assert.equal(stops[i].pin.classList.contains('stamped'),true);
    assert.equal(stamps[i-1].classList.contains('current'),true);
    assert.equal(stamps[i-1].getAttribute('aria-current'),'location');
    assert.equal(stamps.filter(s=>s.classList.contains('current')).length,1);
    assert.ok(stamps[i-1].getAttribute('aria-label').includes(stops[i].name));
    assert.ok(fact.textContent.length>25&&fact.textContent.length<=85);
    facts.add(fact.textContent);
  }
  assert.equal(facts.size,9);
  tour.visit(0);
  assert.match(button.getAttribute('aria-label'),/9 of 9/);
  assert.ok(stamps.every(s=>!s.getAttribute('aria-current')));
  assert.match(fact.textContent,/every/);
  button.onclick();
  assert.equal(sheet.hidden,true);
  assert.equal(button.getAttribute('aria-describedby'),undefined);
});

test('restoration follows names across reordered chapters and ignores invalid or duplicate entries',()=>{
  const saved=JSON.stringify(['SkyPark','Unknown','SkyPark',null,'Marina Bay']);
  const names=[mapStops[0],...mapStops.slice(1).reverse()];
  const {tour,button,stops}=setup({read:()=>saved},names);
  tour.visit(0);
  assert.match(button.getAttribute('aria-label'),/1 of 9/);
  assert.deepEqual(stops.filter(s=>s.pin.classList.contains('stamped')).map(s=>s.name),['SkyPark']);
});

test('an unavailable, malformed or unwritable store leaves the tour usable offline',()=>{
  for(const read of [()=>'{',()=>'{}',()=>{throw Error('opaque origin')}]){
    const {tour,button}=setup({read,save(){throw Error('quota')}});
    tour.visit(0);tour.visit(2);tour.visit(2);tour.visit(5);
    assert.match(button.getAttribute('aria-label'),/2 of 9/);
  }
});

test('missing panel geometry and invalid or hidden pin positions clear stale tap targets',()=>{
  const {tour,stops,labels}=setup();
  const panel={w:390,h:844,y:380,height:620};
  const pin=stops[1];
  tour.visit(0);
  for(const state of ['hidden','invalid','offscreen','unmeasured']){
    pin.x=195;pin.y=380;pin.pin.hidden=false;
    tour.project(panel);
    assert.equal(labels[0].style.visibility,'visible');
    const [x,y]=labels[0].style.transform.match(/-?\d+/g).map(Number);
    assert.equal(tour.hit(x+4,y+4),1);
    if(state==='hidden')pin.pin.hidden=true;
    if(state==='invalid')pin.x=NaN;
    if(state==='offscreen')pin.y=-100;
    tour.project(state==='unmeasured'?null:panel);
    assert.equal(tour.hit(x+4,y+4),0);
    assert.equal(labels[0].style.visibility,'hidden');
  }
});

test('real projections leave controls, pin taps and other labels clear without measuring every frame',()=>{
  const {tour,stops,labels,tools,toast,reads}=setup();
  const table=new Tabletop({}),camera=new PerspectiveCamera(48,1,1,24000);
  const bounds={width:3116.2,depth:2764.4,cx:0,cz:0};
  const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  const seen=new Set();
  for(const [w,h] of [[320,568],[390,844],[568,320],[844,390],[1366,768]]){
    const top=65,bottom=h-(h<=540?81:157);
    const panel={w,h,x:w/2,y:(top+bottom)/2,width:w*.945,height:bottom-top};
    tools.rect={left:w/2-203,right:w/2-159,top:h-207,bottom:h-10};
    toast.rect={left:w/2-80,right:w/2+80,top:62,bottom:95};
    table.home(true);
    table.elevation=w<h?.805:.51;
    tour.visit(0);
    let visible=0;
    for(let turn=0;turn<24;turn++){
      table.azimuth=mapStops[0].yaw+turn*Math.PI/12;
      table.zoom=1+turn%3;
      table.pose(camera,bounds,table.focus,w,h,{pitch:0,yaw:0,roll:0},0,panel);
      for(const s of stops.slice(1)){
        const p=s.focus.clone().project(camera);
        s.x=(1+p.x)*w/2;s.y=(1-p.y)*h/2;
        s.pin.hidden=Math.abs(p.z)>1;
      }
      tour.project(panel);
      const before=reads();
      tour.project(panel);
      assert.equal(reads(),before);
      const boxes=[];
      for(const [i,el] of labels.entries()){
        if(el.style.visibility!=='visible')continue;
        const [left,y]=el.style.transform.match(/-?\d+/g).map(Number);
        const box={left,top:y,right:left+el.offsetWidth,bottom:y+el.offsetHeight};
        assert.ok(left>=0&&box.right<=w&&y>=top&&box.bottom<=bottom);
        assert.ok(![tools.rect,toast.rect,...boxes].some(r=>overlap(r,box)));
        assert.equal(tour.hit((box.left+box.right)/2,(box.top+box.bottom)/2),i+1);
        for(const s of stops.slice(1)){
          if(s.pin.hidden)continue;
          const dx=Math.max(0,left-s.x,s.x-box.right),dy=Math.max(0,y-s.y,s.y-box.bottom);
          assert.ok(Math.hypot(dx,dy)>=24);
        }
        boxes.push(box);seen.add(el.textContent);
      }
      if(!turn)assert.ok(boxes.length>=2,'overview labels at '+w+'x'+h);
      if(w<600||h<=540)assert.ok(boxes.length<=4);
      visible+=boxes.length;
    }
    assert.ok(visible>=24);
    tour.visit(1);
    tour.project(panel);
    assert.ok(labels.every(el=>el.style.visibility!=='visible'));
    assert.equal(tour.hit(w/2,h/2),0);
  }
  assert.equal(seen.size,9);
});
