import {clamp,lerp,tau,toRad,wrap,distance} from './reach.js';
import {cards,laneName,fraction,pads,pace,reach,towerPad} from './game.js';
import {docks,dockName,dockFor,tools,validPad,gustAt,nextGust} from './festival.js';
import {warm,cool,piece,bonus} from './art.js';
import {silhouette} from './pieces.js';
import {dropTarget} from './gestures.js';

const {min,max,cos,sin,atan2,round}=Math;
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const white='#f3f8f5',ink='#07161cd9';
const shore=[[-.795,.34],[-.567,.47],[-.295,.56],[-.15,.559],[.117,.57],[.35,.48],[.465,.56],
  [.347,.729],[.065,.806],[-.258,.805],[-.566,.674],[-.752,.51],[-.795,.34]];

function densify(points){
  const path=[points[0]];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],steps=Math.ceil(distance(a,b)*75);
    for(let k=1;k<=steps;k++)path.push([lerp(a[0],b[0],k/steps),lerp(a[1],b[1],k/steps)]);
  }
  return path;
}
const coast=densify(shore);

export function overlay(canvas,land,flags,pad){
  const {sites,at}=land;
  const flight=sites.map((_,i)=>Array.from({length:81},(_,j)=>at(i,j/80)));
  const zones=sites.map(([x,z],i)=>Array.from({length:61},(_,j)=>{
    const a=tau*j/60,r=land.marina?.049+.005*cos(6*a):.075+.007*cos(3*a+i)+.012*sin(a*4+i);
    return [x+cos(a)*r,z+sin(a)*r*.84];
  }));
  let w=1,h=1,compact=false,centers=[],dial={},project,phone=false,chart,extent;
  const c=canvas.getContext('2d');
  // One projection per camera pose. The moving pieces, targets and drag
  // hit-testing must all use the paths that were actually painted.
  let revision=-1,routes=[],guides=[],gardens=[],outline,labelKey='',labelSize;
  function resize(width,height){
    w=width;h=height;compact=w<570||h<380;
    revision=-1;labelKey='';labelSize=null;
    // Match the device grid on small screens. Scaling a transparent HUD
    // over the city on every paint is costly on high-density WebKit.
    const density=land.marina&&(!pad||w*h<1200000)?1.35:1;
    const dpr=min(max(density,devicePixelRatio),pad&&land.marina?3:2,Math.sqrt(2800000/(w*h)));
    canvas.width=round(w*dpr);canvas.height=round(h*dpr);
    c.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    c.lineWidth=1;c.lineJoin=c.lineCap='round';
    const r=clamp(min(w,h)*.14,30,73);
    dial={x:r+(compact?12:26),y:h-r-(compact?12:22),r};
    if(!pad)return;
    dial.ticks=new Path2D();
    for(let i=0;i<90;i++){
      const v=i*tau/90,n=r-(i%5?4:8);
      dial.ticks.moveTo(sin(v)*n,-cos(v)*n);
      dial.ticks.lineTo(sin(v)*(r-1),-cos(v)*(r-1));
    }
    pad.style.width=pad.style.height=round(2*r)+'px';
    pad.style.left=round(dial.x-r)+'px';pad.style.top=round(dial.y-r)+'px';
  }
  function path(points,color,width=1,fill='',dash=[]){
    if(!points.length)return;
    c.beginPath();let first=true,clip=false;
    for(const [x,y,visible] of points){
      if(visible===false||Math.abs(x)>w*10||Math.abs(y)>h*10){
        first=clip=true;continue;
      }
      if(first)c.moveTo(x,y);else c.lineTo(x,y);
      first=false;
    }
    if(fill&&!clip){c.fillStyle=fill;c.fill()}
    if(!color)return;
    c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.stroke();c.setLineDash([]);
  }
  function circle(x,y,r,color,stroke='',width=1){
    if(r<=0)return;
    c.beginPath();c.arc(x,y,r,0,tau);
    if(color){c.fillStyle=color;c.fill()}
    if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}
  }
  function text(str,x,y,size=11,color=white,align='center'){
    c.font=size+'px GeistMono, monospace';c.textAlign=align;c.textBaseline='middle';
    c.shadowColor='#051011';c.shadowBlur=3;c.fillStyle=color;c.fillText(str,x,y);c.shadowBlur=0;
  }
  const curve=(points,up=0)=>points.map(([x,z])=>project(x,z,up));
  function bearing(rig){
    const heading=wrap(rig.walk.heading+(land.headingOffset||0))/toRad;
    const center=w*.5,span=min(w*.43,344),y=phone?72:compact?23:32;
    const step=span/43;
    c.save();
    const haze=c.createLinearGradient(0,0,0,compact?62:96);
    haze.addColorStop(0,'#0812167d');haze.addColorStop(1,'#08121600');
    c.fillStyle=haze;c.fillRect(0,0,w,96);
    for(let i=Math.floor(heading/2)*2-42;i<heading+43;i+=2){
      const dx=(i-heading)*step,a=y-(dx/span)**2*11;
      c.globalAlpha=clamp((span-Math.abs(dx))*8/span,0,1);
      const n=(i+360)%360;
      if(Math.abs(dx)<25)continue;
      path([[center+dx,a],[center+dx,a+(n%10===0?8:3)]],'#ffffffcf',1);
      if(n%30===0)text(({0:'N',90:'E',180:'S',270:'W'})[n]||String(n),center+dx,a-8,11);
    }
    c.globalAlpha=1;
    text(String(round(heading+360)%360).padStart(3,'0')+'°',center,y-1,13);
    path([[center-4,y+9],[center,y+14],[center+4,y+9]],'',0,white);
    c.restore();
  }
  function mini(rig,g,t,stick,marks,players){
    const {x,y,r}=dial,p=rig.walk;
    const a=p.heading;
    c.save();c.translate(x,y);
    circle(0,0,r,'#091416a6','#d8e8ef99',1);
    // One rotated stroke instead of 90 individual compass ticks.
    c.save();c.rotate(-a);c.strokeStyle='#fff9';c.lineWidth=1;c.stroke(dial.ticks);c.restore();
    const crop=r*.81,scale=r*1.11;
    c.save();circle(0,0,crop,'#192a34','#f2f7ff88');
    c.clip();
    c.rotate(-a);c.scale(scale,scale);c.translate(-p.x,-p.z);
    // The steering dial is at most 146 CSS pixels wide. Downsample
    // its rotating chart once, leaving the full map for roofs and relief.
    if(!chart){
      chart=document.createElement('canvas');
      // Keep even the corners of the rotating clip inside the cached
      // texture. Crossing a texture edge mid-turn can stall the GPU while
      // it compiles another clipping path. The board still spans [-1,1].
      const size=Math.min(land.map.width,448);
      const reach=(land.marina?.51:1)+Math.SQRT2*crop/scale;
      const border=Math.ceil((reach-1)*size/2)+2;
      chart.width=chart.height=size+2*border;
      extent=chart.width/size;
      chart.getContext('2d').drawImage(land.map,border,border,size,size);
    }
    c.globalAlpha=.92;c.drawImage(chart,-extent,-extent,2*extent,2*extent);c.globalAlpha=1;
    for(const m of marks){
      path(m.points,m.color,2/scale);
      circle(...m.points.at(-1),2.5/scale,m.color);
    }
    flight.forEach((points,i)=>{
      path(points,'#ffffffbb',.9/scale);
      circle(...sites[i],3.5/scale,g.lanes[i].hp?cool:warm,'#11212d',1/scale);
    });
    for(const d of g.drones)if(d.start<=t)circle(...at(d.lane,fraction(g,d,t)),2/scale,warm);
    for(const q of players)if(q.view)circle(q.view[0]*.001,q.view[1]*.001,2/scale,'#fff');
    c.restore();
    path([[0,0],[-crop*.58,-crop*.75],[crop*.58,-crop*.75]],'',0,'#ffffff30');
    path([[0,-9],[6,6],[0,3],[-6,6],[0,-9]],ink,1.4,'white');
    const north=a+(land.headingOffset||0);
    text('N',-sin(north)*(r-6),-cos(north)*(r-6),11);
    if(stick.active)circle(stick.x*r*.64,-stick.y*r*.64,14,'#ffffff68','white',1.2);
    c.restore();
  }
  function placeLabels(rig,focus,phase){
    const ground=rig.blend>.69;
    // A transform changes every orbit frame. Read layout once per change
    // of view or available space, never after writing all three transforms.
    const field=flags[0].parentElement.classList;
    const variant=[field.contains('ground'),field.contains('riding'),phone,phase].join('/');
    if(labelSize?.variant!==variant)labelSize={variant,w:flags[0].offsetWidth||74,h:flags[0].offsetHeight||44};
    const {w:size,h:boxHeight}=labelSize;
    const lower=max(boxHeight/2+3,h-(ground?76:63)-boxHeight/2);
    const upper=min(lower,boxHeight/2+(phone?(ground?90:land.marina?76:55):ground?45:6));
    // On a short phone the active garden fits between the two bottom
    // controls. Reserve a clear strip for the camera pad and Table button.
    const lowLabel=(x,edge)=>ground&&land.marina&&!edge&&w<=650&&h<380&&
      x-size/2>dial.x+dial.r+4&&x+size/2<w-122;
    const floor=(x,edge)=>lowLabel(x,edge)?max(lower,h-24-boxHeight/2):lower;
    const entries=sites.map(([x,z],i)=>{
      // At water level keep the labels on the water and leave the skyline clear.
      const below=ground&&land.marina;
      const [ax,ay,front]=project(x,z,below?.0006:land.marina?.042:[.033,.042,.037][i]);
      const edge=!front||ax<0||ax>w||ay>h||ay<0;
      const resting=phase==='lobby'||phase==='setup';
      const lift=ground?35:land.marina?compact?(resting?24:30):36:compact?30:43;
      // As the board rotates, put the tag on the side opposite its route.
      const south=!ground&&land.marina&&routes[i][0][1]<ay-8;
      let dx=ax,dy=below?ay+boxHeight*.5+20:ay+(south?lift+9:-lift);
      // On a narrow or low table, pull side labels away from the flight paths.
      // The connecting line, not the centre of the text, locates each light.
      if(!ground&&compact&&!edge&&Math.abs(ax-w*.5)>10){
        dx+=Math.sign(ax-w*.5)*clamp(88-h*.17,6,42);
      }
      if(edge&&ground){
        const dir=wrap(atan2(x-rig.walk.x,rig.walk.z-z)-rig.walk.heading);
        dx=dir<0?0:w;dy=h*(below?.65:.48);
      }
      return {i,edge,ax,ay,range:ground?distance([x,z],[rig.walk.x,rig.walk.z]):0,x:clamp(dx,size/2+5,w-size/2-5),y:clamp(dy,upper,floor(dx,edge))};
    });
    // Keep a distant label clear of a nearby beacon on the same sightline.
    if(ground)for(const a of entries){
      if(a.edge||a.range<.3)continue;
      const near=entries.find(b=>!b.edge&&b.range<.2&&Math.abs(a.x-b.ax)<size*.7&&
        a.y>=b.ay-boxHeight&&a.y<=b.ay+h*.22);
      if(near)a.x=clamp(near.ax+(a.ax<near.ax?-1:1)*(size+14),size/2+5,w-size/2-5);
    }
    // Preserve a finger-sized target and a connector back to the correct
    // position even on an edge-on orbit with all three labels in a line.
    const lanes=!ground&&(compact||land.marina)?
      routes.flatMap(path=>path.filter((p,j)=>j%8===0&&j<78&&p[2])):[];
    centers=[];
    for(const a of [...entries].sort((u,v)=>(v.i===focus)-(u.i===focus))){
      let best=Infinity,bx=a.x,by=a.y;
      // Reserve the entire route. Moving a button in reaction to each drone
      // would make it jump out from under the player's finger.
      candidates:for(const y of [a.y,a.y+boxHeight+4,a.y-boxHeight-4,upper,lower]){
        for(const x of [a.x,a.x+size+4,a.x-size-4,size/2+5,w-size/2-5,w/2]){
          const u=clamp(x,size/2+4,w-size/2-4),v=clamp(y,upper,floor(u,a.edge));
          const overlap=centers.some(b=>b&&Math.abs(b.x-u)<size+2&&Math.abs(b.y-v)<boxHeight+2);
          if(overlap&&best<5000)continue;
          const covers=!ground&&entries.some(p=>!p.edge&&Math.abs(u-p.ax)<size*.52&&Math.abs(v-p.ay)<boxHeight*.5);
          const cross=lanes.some(([x,y])=>Math.abs(x-u)<size*.5&&Math.abs(y-v)<boxHeight*.45);
          const d=Math.hypot(u-a.x,v-a.y)+(overlap?5000:0)+(covers?225:0)+(cross?65:0);
          if(d<best){best=d;bx=u;by=v}
          if(!best)break candidates;
        }
      }
      const {i,ax,ay}=a,flag=flags[i];
      const key=round(bx)+','+round(by);
      if(flag.dataset.point!==key){
        flag.style.transform='translate3d('+round(bx)+'px,'+round(by)+'px,0) translate(-50%,-50%)';
        flag.dataset.point=key;
      }
      const dir=a.edge&&ground?(bx<w/2?'left':'right'):'';
      if(flag.dataset.edge!==dir)flag.dataset.edge=dir;
      centers[i]={x:bx,y:by,ax,ay,width:size,height:boxHeight,visible:!a.edge};
    }
  }
  function labels(rig,{g,focus,phase}){
    const key=[revision,focus,phase,phone].join('/');
    if(labelKey!==key){
      placeLabels(rig,focus,phase);
      labelKey=key;
    }
    for(let i=0;i<centers.length;i++){
      const {x,y,ax,ay,visible}=centers[i];
      if(!visible)continue;
      path([[ax,ay],[x,y]],i===focus?'#c7fcffef':'#d1edfac4',1);
      circle(ax,ay,i===focus?3:2.3,g.lanes[i].hp?cool:warm,'#132025aa',1.2);
    }
  }
  const mobileSize=()=>clamp(Math.min(w,h*1.45)/430,.86,1.45);
  function ring(x,y,r,frac,color,width=2){
    c.beginPath();c.arc(x,y,r,-tau/4,tau*(clamp(frac,0,1)-.25));
    c.strokeStyle=color;c.lineWidth=width;c.stroke();
  }
  function halo(x,y,s,tint,opacity='70'){
    const glow=c.createRadialGradient(x,y,0,x,y,s);
    glow.addColorStop(0,tint+opacity);glow.addColorStop(1,tint+'00');
    circle(x,y,s,glow);
  }
  function sparks(x,y,color,age,r,n=9){
    if(reduce.matches||age<=0||age>=1)return;
    c.save();c.globalAlpha=1-age;
    for(let j=0;j<n;j++){
      const a=tau*j/n+age*.14,s=r*(.45+.2*(j%3))*Math.sqrt(age);
      path([[x+cos(a)*s,y+sin(a)*s],[x+cos(a)*(s+4),y+sin(a)*(s+4)]],j%3?color:white,1.8);
    }
    c.restore();
  }
  // Tower poses live beside their pad in world space. A minimum offset on
  // the table keeps a miniature clear of units passing in front of it.
  function towerPoint(i,id,pad,ground){
    const f=land.marina?docks[pad].at:pads[pad],[x,z]=at(i,f),[a,b]=at(i,f+.035);
    const angle=atan2(a-x,z-b),side=id===3?-1:1;
    const offset=side*(land.marina?.043:.061);
    const p=[x+offset*cos(angle),z+offset*sin(angle)];
    const [u,v,visible]=project(...p,.016);
    if(ground)return [u,v,visible,p];
    const [cx,cy]=project(x,z,.003);
    const d=atan2(v-cy,u-cx),r=Math.max(Math.hypot(u-cx,v-cy),20*mobileSize());
    return [cx+r*cos(d),cy+r*sin(d),visible,p];
  }
  function towers(rig,g,t,ground){
    for(const [i,b] of g.lanes.entries()){
      if(!b.hp)continue;
      for(const [index,tower] of (b.stations||[b.pulse,b.prism]).entries()){
        if(!tower)continue;
        const id=tower.card??(3+index),card=cards[id];
        const slot=tower.pad??1,[x,y,ok,p]=towerPoint(i,id,slot,ground);
        const range=ground?Math.hypot(rig.walk.x-p[0],rig.walk.z-p[1]):0;
        if(!ok||x<0||x>w||y<0||y>h||range>.75)continue;
        const s=ground?clamp(.013*h*rig.camera.projectionMatrix.elements[5]/range,16,Math.min(w*.16,h*.19,104)):
          mobileSize()*(tower.level===2?40:34);
        const [fx,fy]=project(...at(i,b.stations?docks[slot].at:pads[slot]),.003);
        if(!ground){
          path([[x,y],[fx,fy]],'#10222c',3);path([[x,y],[fx,fy]],cool,1.4);
          circle(x,y,s*.44,'#092234d9','#caffff78',1);
          ring(x,y,s*.44,(tower.until-t)/(b.stations?tools[id].life:card.life),cool);
        }else{
          halo(x,y,s*.66,cool);
          const [a,b,front]=project(...p,.001);
          if(front&&b>y&&b-y<h*.4){
            path([[x,y+s*.23],[a,b]],ink,Math.min(8,s*.12));
            path([[x,y+s*.23],[a,b]],cool,2);
          }
        }
        piece(c,id,x,y,s,0,ground);
        if(tower.level===2){
          for(const a of [-1,1])circle(x+a*3,y+s*.31,2.5,bonus,ink,.9);
        }
        const flash=g.effects.findLast(e=>e.lane===i&&e.kind===card.key&&(!b.stations||e.pad===slot));
        const age=flash?(t-flash.t)/5:2;
        if(age<1&&!reduce.matches){
          const unit=g.drones.find(d=>d.id===flash.unit);
          const hit=unit&&silhouette(land,unit,fraction(g,unit,t));
          const [tx,ty,valid]=hit?project(...hit.pos,hit.up):project(...at(i,flash.pos),.011);
          c.save();c.globalAlpha=clamp(1-age,0,1);
          if(valid&&Math.abs(tx)<2*w&&Math.abs(ty)<2*h){
            path([[x,y-s*.2],[tx,ty]],cool+'7e',5);path([[x,y-s*.2],[tx,ty]],white,1.5);
            halo(tx,ty,15,cool,'ee');
          }
          if(id===4)circle(x,y,s*(.45+age),'',cool,1.6);
          c.restore();
        }
      }
    }
  }
  // Snap to the displayed ribbon, including after an orbit or pan. Prefer
  // the marker itself when a foreshortened bend is close to another dock.
  function dockAt(x,y,previous){
    const line=routes[0];
    if(!land.marina||!line||x<0||y<0||x>w||y>h)return;
    let best=compact?34:41,index=-1;
    for(let j=0;j<line.length;j++){
      const [u,v,visible]=line[j];
      if(!visible)continue;
      const dist=Math.hypot(u-x,v-y);
      if(dist<best){best=dist;index=j}
    }
    if(index<0)return;
    let closest=17,pad=dockFor(index/80);
    for(const [i,d] of docks.entries()){
      const [u,v]=line[round(d.at*80)];
      const dist=Math.hypot(x-u,y-v);
      if(dist<closest){closest=dist;pad=i}
    }
    const last=previous?.pad;
    if(closest===17&&validPad(last)&&Math.abs(index/80-docks[last].at)<.138)return last;
    return pad;
  }
  function festivalRoute(base,b,t,aim){
    const radius=compact?8.5:10;
    function range(card,pad,tint){
      const r=tools[card].radius,f=docks[pad].at;
      if(!r)return;
      const line=base.slice(max(0,round(80*(f-r))),1+round(80*(f+r)));
      path(line,tint+'56',15);path(line,tint,3);
      for(const [x,y] of [line[0],line.at(-1)])circle(x,y,3,ink,tint,1.5);
    }
    if(b.frost)range(7,b.frost.pad,'#86d9ff');
    if(aim&&validPad(aim.pad))range(aim.card,aim.pad,aim.valid?cool:'#ff837e');
    if(gustAt(t,b.gusts)&&!reduce.matches){
      for(let j=0;j<3;j++){
        const k=round(73*((t*.088+j/3)%1));
        const [x,y]=base[k],[u,v]=base[k+4],a=atan2(v-y,u-x);
        for(const side of [-1,1]){
          const dx=side*sin(a)*6,dy=-side*cos(a)*6;
          path([[x+dx,y+dy],[u+dx,v+dy]],'#fff2aacc',1.5);
        }
      }
    }
    for(const [i,d] of docks.entries()){
      const [x,y,front]=base[round(d.at*80)];
      if(!front)continue;
      const selected=aim?.pad===i,shield=b.shield?.pad===i,frost=b.frost?.pad===i;
      const blocked=selected?!aim.valid:aim?.choosing&&!(aim.open&(1<<i));
      const r=selected?radius+6:aim?radius+3:radius;
      const tint=blocked?'#ff9480':shield?bonus:frost?'#90dfff':cool;
      if(selected||shield||frost)circle(x,y,r+5,tint+'44',tint+'8c',1.3);
      if(shield)ring(x,y,r+4,(b.shield.until-t)/tools[5].life,bonus,2.5);
      if(frost)ring(x,y,r+2,(b.frost.until-t)/tools[7].life,'#9ddfff',2.5);
      circle(x,y,r,selected?tint:ink,selected?white:aim||shield||frost?tint:'#d4ffffce',aim?1.8:1.1);
      text(String(i+1),x,y+.3,aim?14:11,selected?'#071923':blocked?tint:white);
      if(shield&&!aim){
        const [a,l]=base[round(d.at*80)-2],[u,v]=base[round(d.at*80)+2];
        const angle=atan2(v-l,u-a),dx=sin(angle)*19,dy=-cos(angle)*19;
        for(const s of [1,-1])path([[x+s*dx*.55,y+s*dy*.55],[x+s*dx,y+s*dy]],bonus,3);
      }
    }
  }
  function table(rig,{g,focus,phase},t,aim){
    const play=phase==='playing';
    if(!land.marina)path(outline,warm+'c9',1,'#ed54282c',[6,4]);
    for(let i=0;i<flight.length;i++){
      const local=land.marina&&aim?.team;
      const selected=aim&&!local?aim.lane===i:focus===i,b=g.lanes[i],rgb=b.hp?cool:warm;
      const base=routes[i],zone=gardens[i];
      path(zone,rgb+(selected?'ed':'a0'),selected?1.4:.95,rgb+(selected?'38':'1d'));
      const active=!!b.hp&&(!!aim||play);
      const paceNow=pace(b,t),frozen=paceNow===0,rush=paceNow===2;
      const accent=aim&&!local?(selected&&!aim.valid?'#ff837e':aim.team?cool:warm):frozen?'#84e7ff':rush?bonus:'#ffedd3';
      const focusPath=!!aim&&selected&&!local;
      if(active&&(aim&&!local||frozen||rush)){
        path(base,accent+(selected||!aim?'76':'42'),focusPath?20:11);
        path(base,accent+(selected||!aim?'da':'74'),focusPath?7:4);
      }
      if(land.marina){
        path(base,'#061c316e',selected?4.6:3.2);
        path(base,!b.hp?'#c9dee657':guides[i],selected?2.1:1.45,'',selected?[]:[5,4]);
      }else{
        path(base,'#09162295',active?4:2.8);
        path(base,!b.hp?'#ffffff50':selected?'#fffef0f2':'#fffef0ad',selected?1.65:1.2,'',[5,4]);
      }
      if(active){
        // Moving chevrons show direction without another permanent label.
        const n=land.marina&&compact?1:compact?2:3;
        for(let j=0;j<n;j++){
          const k=round(5+70*((j+(frozen||reduce.matches?.33:(t*(rush?.067:.028))%1))/n));
          const [px,py]=base[k],[ux,uy]=base[k+3],a=atan2(uy-py,ux-px);
          const r=focusPath?6:3.8;
          path([[px-r*cos(a-.68),py-r*sin(a-.68)],[px,py],[px-r*cos(a+.68),py-r*sin(a+.68)]],frozen?cool:white,focusPath?2.5:1.8);
        }
      }
      const [ox,oy]=base[0];
      if(land.marina&&b.hp){
        const a=atan2(base[6][1]-oy,base[6][0]-ox);
        const s=mobileSize()*(focusPath?1.18:selected?1:.86);
        const fill=rush?bonus:'#ffaa67';
        c.save();c.translate(ox,oy);c.rotate(a);c.scale(s,s);
        path([[8,0],[-6,-6],[-3,0],[-6,6],[8,0]],'#0a2034',1.5,fill);
        c.restore();
      }else if(active){
        const s=mobileSize()*(focusPath?1.27:1),tint=b.frost?cool:aim?.team?cool:warm;
        circle(ox,oy,9*s,ink,tint,1.4);
        const a=atan2(base[6][1]-oy,base[6][0]-ox);
        c.save();c.translate(ox,oy);c.rotate(a);c.scale(s,s);
        path([[-3,-4],[3,0],[-3,4]],tint,2);c.restore();
      }else if(b.hp){
        const high=compact?9:16;
        path([[ox,oy],[ox,oy-high]],warm,1.25);
        circle(ox,oy,3,'',warm);
        path([[ox,oy-high-3],[ox+4,oy-high+3],[ox-4,oy-high+3]],null,0,warm);
      }
      if(b.shield&&!land.marina){
        const dome=zones[i].map(([x,z])=>[lerp(sites[i][0],x,1.26),lerp(sites[i][1],z,1.26)]);
        path(curve(dome,.009),cool,2.1,'#58eaff4f',[5,1.5]);
      }
      const [x,z]=sites[i],p=project(x,z);
      if(selected){
        const radius=(compact?9:12)+(reduce.matches?0:2*Math.sin(t*.36));
        circle(p[0],p[1],radius,'',focusPath?accent:white,focusPath?3:1.15);
      }
      if(land.marina&&active)festivalRoute(base,b,t,local?aim:null);
      if(!land.marina&&aim&&b.hp&&cards[aim.card].period){
        for(const f of pads){
          const [u,v]=project(...at(i,f),.003);
          circle(u,v,selected?5:3,ink,cool,1.4);
        }
        if(focusPath){
          const slot=towerPad(b,cards[aim.card],aim.pad),f=pads[slot];
          path(base.slice(max(0,round(80*(f-reach(slot)))),1+round(80*(f+reach(slot)))),cool+'88',11);
          path(base.slice(max(0,round(80*(f-reach(slot)))),1+round(80*(f+reach(slot)))),white,2.2);
        }
      }
    }
  }
  function placement(rig,g,aim){
    if(!aim||aim.lane===undefined||rig.blend>.69)return;
    const {lane,card,team,valid,pad}=aim,cost=cards[card],b=g.lanes[lane];
    if(land.marina&&team&&(!validPad(pad)||!cost.period))return;
    const col=!valid?'#ff837e':team?cool:warm;
    const [x,y]=cost.period?towerPoint(lane,card,towerPad(b,cost,pad),false):
      project(...at(lane,team?card===5?1:.51:0),.003);
    const size=46*mobileSize();
    c.save();c.globalAlpha=valid?.98:.63;
    circle(x,y,size*.48,ink,col,2);
    piece(c,card,x,y,size);
    if(!valid)path([[x-size*.32,y+size*.32],[x+size*.32,y-size*.32]],col,3);
    c.restore();
  }
  function bursts(g,t){
    for(let i=0;i<g.lanes.length;i++){
      const effects=g.effects.filter(e=>e.lane===i);
      const latest=effects.findLast(e=>['flip','hit','blocked','caught'].includes(e.kind));
      for(const e of effects){
        const age=clamp((t-e.t)/12,0,1);
        if(age>=1||e.kind==='pulse'||e.kind==='prism')continue;
        const [u,v,visible]=project(...at(i,e.pos),.009);
        if(!visible)continue;
        const big=['nova','crew','flip'].includes(e.kind),tint=big&&e.kind!=='flip'?bonus:
          ['hit','flip','boost','launch'].includes(e.kind)?warm:cool;
        c.save();c.globalAlpha=min(1,(1-age)*2.3);
        circle(u,v,reduce.matches?12:7+age*(big?56:27),'',tint,big?2.6:1.7);
        sparks(u,v,tint,age,big?65:30,big?17:9);
        if(e===latest){
          const n=effects.filter(p=>p.kind===e.kind).reduce((a,s)=>a+s.amount,0);
          const word=({flip:land.marina?'DARK':'FLIPPED',hit:'−'+n,blocked:'SAVED',caught:'+'+n})[e.kind];
          const half=word.length*3.7+5;
          const y=v+24+(reduce.matches?0:age*9);
          c.fillStyle=ink;c.fillRect(u-half,y-9,half*2,18);
          text(word,u,y,12,tint);
        }
        c.restore();
      }
    }
  }
  // A fan of water follows each garden's activity. Use match time, so
  // C3, the player and a scrubbed replay see the same arc and colour.
  function fountain(i,g,t,range){
    if(reduce.matches||!g.lanes[i].hp||range<.075||range>.56)return;
    const event=g.effects.findLast(e=>e.lane===i&&['hit','flip','caught','blocked','shield'].includes(e.kind));
    const age=event?clamp((t-event.t)/12,0,1):1;
    const pulse=sin(age*Math.PI);
    const [x,z]=sites[i],on=g.lanes[i].hp;
    const amber=!on||event?.kind==='hit',color=amber?warm:cool;
    const size=clamp(h*.00084/range,.6,2.4);
    const streams=compact?12:18;
    for(let j=0;j<streams;j++){
      const angle=j*tau/streams;
      const dx=sin(angle),dz=cos(angle);
      const amplitude=.011+.006*cos(3*angle+t*.17)+.021*pulse;
      const arc=[];
      for(let k=0;k<=10;k++){
        const u=k*.1,d=.018+.029*u;
        arc.push(project(x+dx*d,z+dz*d,4*amplitude*u*(1-u)));
      }
      const [a,b]=arc[10];
      path(arc,color+'58',size*2.6);
      path(arc,amber?'#ffe1b8e0':'#cbfaffcd',size);
      const drop=(j*7+Math.floor(t*1.5))%9+1;
      circle(arc[drop][0],arc[drop][1],size*1.15,'#fff9');
      path([[a-size*2,b],[a+size*2,b]],color+'ad',size);
    }
  }
  function field(rig,{g,focus,phase},t){
    const play=phase==='playing';
    const p=rig.walk;
    if(land.marina&&play){
      const b=g.lanes[0];
      if(!reduce.matches&&gustAt(t,b.gusts)){
        // The sparse shower is clocked with the match, including when a
        // spectator rewinds. Keep it behind the controls and moving pieces.
        const [from,to]=nextGust(t,b.gusts);
        c.save();c.globalAlpha=min(1,(t-from)/5,(to-t)/5);
        c.fillStyle='#09294326';c.fillRect(0,0,w,h);
        c.beginPath();
        for(let k=0;k<min(86,w/9);k++){
          const spread=.7+(k%7)/12;
          const x=((k*.7284+t*.019*spread)%1)*w,y=((k*.5379+t*.163*spread)%1)*h;
          c.moveTo(x,y);c.lineTo(x+4*spread,y+16*spread);
        }
        c.strokeStyle='#e0f7ff66';c.lineWidth=1;c.stroke();c.restore();
      }
      for(const [id,e] of [[5,b.shield],[7,b.frost]]){
        if(!e)continue;
        const [x,z]=at(0,docks[e.pad].at);
        const [u,v,ok]=project(x,z,.011);
        if(!ok||u<-40||v<-40||u>w+40||v>h+40)continue;
        const size=clamp(h*.017/Math.hypot(p.x-x,p.z-z),20,70);
        circle(u,v,size*.47,ink);
        ring(u,v,size*.47,(e.until-t)/tools[id].life,id===5?bonus:cool,2);
        piece(c,id,u,v,size);
      }
    }
    for(const [i,[x,z]] of sites.entries()){
      const lane=g.lanes[i],color=lane.hp?cool:warm;
      const [cx,cy,front]=project(x,z,land.marina?.0307:[.0237,.0307,.0257][i]);
      const r=Math.hypot(p.x-x,p.z-z);
      if(!front||r>.59||cx<0||cx>w||cy<0||cy>h)continue;
      const radius=clamp(h*.003/r,3,44);
      if((!land.marina||lane.hp)&&(!pad||focus===i||r<.19)){
        const glow=c.createRadialGradient(cx,cy,0,cx,cy,radius*1.85);
        glow.addColorStop(0,'#ffffffef');glow.addColorStop(.18,color+'aa');glow.addColorStop(1,color+'00');
        circle(cx,cy,radius*1.85,glow);
        path([[cx-radius,cy],[cx+radius,cy]],color+'ad',1);
      }
      if(!play)continue;
      const [bx,by]=project(x,z);
      if(land.marina)fountain(i,g,t,r);
      // The lantern glows at the same world point from every viewing angle.
      // Shield and arrival rings follow it as the player walks past.
      if(lane.shield&&!land.marina){
        const s=clamp(Math.abs(by-cy)*1.24,16,h*.7);
        const glow=c.createRadialGradient(bx,by,s*.1,bx,by,s);
        glow.addColorStop(0,cool+'02');glow.addColorStop(.86,cool+'19');glow.addColorStop(1,cool+'58');
        c.beginPath();c.arc(bx,by,s,Math.PI,tau);
        c.ellipse(bx,by,s,s*.066,0,0,Math.PI);c.strokeStyle=cool+'a8';c.lineWidth=1.3;
        c.fillStyle=glow;c.fill();c.stroke();
      }
      const e=g.effects.findLast(e=>e.lane===i&&['hit','blocked','flip','shield','caught','launch','pulseUp','prismUp','frost','boost','crew','nova'].includes(e.kind));
      if(!e||r>.33)continue;
      const k=clamp((t-e.t)/12,0,1);
      const tint=['hit','flip','launch','boost','crew'].includes(e.kind)?warm:cool;
      const word=({hit:'−'+e.amount+' LIGHT',blocked:'SAVED',flip:'FLIPPED',caught:'CAUGHT',launch:'SENT',boost:'SPEED UP',crew:'CREW',nova:'NOVA',frost:'FROZEN',
        pulseUp:'PULSE',prismUp:'PRISM',shield:'SHIELD'})[e.kind];
      c.globalAlpha=min(1,3*(1-k));
      circle(cx,cy,radius*(reduce.matches?1.35:1+3*k),'',tint,1.5);
      text(word,cx,max(cy+26,by+13),compact?11:13,tint);
      c.globalAlpha=1;
    }
  }
  function callout(rig,g,focus,t){
    if(h<285||w<300||phone&&h<415)return;
    const event=g.events.find(e=>e.lane===focus&&e.t>t-29);
    if(!event)return;
    const {x,z,heading}=rig.walk,[a,b]=sites[focus];
    const angle=wrap(atan2(a-x,z-b)-heading),inset=compact?12:28;
    const width=compact?141:183,height=compact?44:52;
    const y=land.marina?clamp(h*.14,phone?94:compact?80:52,h-110):clamp(h*.61,h*.54,h-110);
    const u=angle<-.33?inset:w-width-inset;
    const tone=event.team?cool:warm;
    const life=clamp(1-(t-event.t)/29,0,1);
    c.save();
    c.globalAlpha=min(1,life*4);
    c.translate(u,y);c.transform(1,angle<-.33?.028:-.028,0,1,0,0);
    c.fillStyle='#101b20b5';c.fillRect(0,0,width,height);
    c.fillStyle=tone;c.fillRect(0,height-2,width*life,2);
    text((land.marina&&validPad(event.pad)?dockName(event.pad):laneName(g,focus)).toUpperCase(),10,12,10,tone,'left');
    text(event.text,10,height-15,compact?11:13,white,'left');
    c.restore();
  }
  let hits=[];
  function traffic(rig,g,t){
    const ground=rig.blend>.69,scale=mobileSize();
    const moving=[];
    for(const d of g.drones){
      if(t<d.start)continue;
      const f=fraction(g,d,t),id=d.card;
      const {pos,air,yaw,wing,up,size}=silhouette(land,d,f);
      const range=ground?Math.hypot(pos[0]-rig.walk.x,pos[1]-rig.walk.z):1;
      const [x,y,visible]=project(...pos,up);
      if(!visible||x< -60||y< -60||x>w+60||y>h+60||ground&&range>1.15)continue;
      const width=ground?clamp(.5*h*rig.camera.projectionMatrix.elements[5]*size/max(.015,range),14,min(w*.36,h*.52)):
        scale*([34,23,42,0,0,0,36,0,26][id]);
      const foot=project(...pos);
      const speed=pace(g.lanes[d.lane],g.tick,d),frozen=speed===0,rush=speed===2;
      const hue=frozen?cool:id===8||rush?bonus:warm;
      const stride=reduce.matches?0:[1,0,-1,0][Math.floor(f*(id===8?48:30))%4];
      if(rig.solidRide===d.id)continue;
      if(!ground||foot[2]&&Math.abs(foot[1]-y)<h*.5){
        const [a,b]=foot;
        c.fillStyle='#04121c64';c.beginPath();
        c.ellipse(a,b,width*.34,width*(ground?.055:.12),0,0,tau);c.fill();
        if(air&&!ground)path([[a,b],[x,y]],warm+'d7',1);
      }
      if(!reduce.matches&&(air||id===6||rush)&&f>.005){
        const wake=[];
        for(let k=9;k>=0;k--){
          const [a,b]=at(d.lane,max(0,f-k*(rush?.021:.012)));
          wake.push(project(a+wing*cos(yaw),b+wing*sin(yaw),air?up:.003));
        }
        if(!ground||range>.045){
          path(wake,hue+'59',rush?7:4.5);
          path(wake,id===6?'#fff9':hue+'bd',rush?2.3:1.25);
        }
      }
      moving.push({d,f,id,x,y,width,range,hue,yaw,stride,frozen,rush});
    }
    moving.sort((a,b)=>ground?b.range-a.range:a.y-b.y);
    hits=ground?[]:moving.map(({x,y,d,width})=>({x,y,d,r:Math.max(22,width*.55)}));
    for(const {d,id,x,y,width:s,hue,yaw,stride,frozen,rush,range} of moving){
      if(ground&&rig.walk.ride&&rig.walk.ride!==d.id&&range<.05)continue;
      const r=s*.43;
      if(!ground){
        halo(x,y,r*1.4,'#000913','e6');
        circle(x,y,r,'#2b150cc4',hue+'ed',id===1?1:1.4);
      }
      if(rush||frozen)halo(x,y,s*.7,hue);
      piece(c,id,x,y,s,yaw-rig.heading,ground,stride);
      if(frozen){
        const points=[];
        for(let j=0;j<=6;j++)points.push([x+s*.49*cos(tau*j/6),y+s*.49*sin(tau*j/6)]);
        path(points,'#cffcff',1.4,'#70dbff61');
      }
      if(d.hp<cards[id].hp){
        ring(x,y,r+1,1,'#041928ce',3.6);
        ring(x,y,r+1,d.hp/cards[id].hp,white,2);
      }
    }
  }
  function viewMarker(camera){
    const {x,z,heading}=camera;
    const [u,v,ok]=project(x,z,.006);
    if(!ok)return;
    const [a,b]=project(x+.035*sin(heading),z-.035*cos(heading),.006);
    const size=compact?34:52,angle=atan2(b-v,a-u);
    c.save();c.translate(u,v);c.rotate(angle);
    const tint=c.createRadialGradient(0,0,0,0,0,size);
    tint.addColorStop(0,'#efffffcb');tint.addColorStop(1,'#efffff00');
    c.beginPath();c.moveTo(0,0);c.arc(0,0,size,-.65,.65);c.closePath();c.fillStyle=tint;c.fill();
    circle(0,0,10,ink,white,1.2);
    path([[7,0],[-4,-4],[-2,0],[-4,4],[7,0]],'',0,white);
    c.restore();
  }
  function annotations(rig,marks,players,spot,camera){
    for(const {points,color,name} of marks){
      const p=curve(densify(points),.004);
      path(p,'#00151dac',4.6);path(p,color,2.25);
      const [x,y,front]=p.at(-1);
      if(!front||x<0||x>w||y<0||y>h)continue;
      circle(x,y,10,color+'24',color,1.6);circle(x,y,2.3,white);
      if(name)text(name,x,y+19,11,color);
    }
    if(spot){
      const [x,y]=project(...spot);
      circle(x,y,16,'#ffffff15',white,1.4);circle(x,y,2,white);
    }
    // Several phones can share a starting point. Keep individual dots while
    // grouping their labels, with the previewed player first.
    const groups=[];
    for(const p of players){
      if(!p.view)continue;
      const [x,z,degrees]=p.view,[u,v,ok]=project(x*.001,z*.001,.006);
      if(!ok||u<0||u>w||v<0||v>h)continue;
      const color=p.team?cool:warm;
      if(rig.blend<.63){
        const a=degrees*toRad-rig.heading;
        c.beginPath();c.moveTo(u,v);c.arc(u,v,25,a-2.05,a-1.09);c.closePath();
        c.fillStyle=color+'7a';c.fill();
      }
      circle(u,v,5,color,ink,1.8);
      const group=groups.find(q=>Math.abs(q.x-u)<max(52,4*(p.name.length+q.name.length))&&Math.abs(q.y-v)<20);
      if(group)group.others++;
      else groups.push({x:u,y:v,name:p.name,others:0});
    }
    if(camera&&rig.blend<.63)viewMarker(camera);
    for(const q of groups){
      const name=q.name+(q.others?' +'+q.others:'');
      const half=min(w/2,3.6*name.length+7);
      text(name,clamp(q.x,half,w-half),min(q.y+18,h-8),11);
    }
  }
  function render(rig,state,t,{marks,players,stick,spot,camera},aim){
    phone=!!pad&&document.body.classList.contains('compactPlay');
    project=rig.project;c.clearRect(0,0,w,h);
    const ground=rig.blend>.69;
    if(revision!==rig.revision){
      revision=rig.revision;
      if(!ground){
        routes=flight.map(points=>curve(points,.003));
        if(land.marina)guides=routes.map(points=>{
          const [x,y]=points[0],[u,v]=points.at(-1);
          const guide=c.createLinearGradient(x,y,u,v);
          guide.addColorStop(0,'#ffc58e');guide.addColorStop(.45,'#fff4e1');
          guide.addColorStop(1,'#a1faff');
          return guide;
        });
        gardens=zones.map(points=>curve(points,.001));
        if(!land.marina)outline=curve(coast);
      }
    }
    if(!ground)table(rig,state,t,aim);else field(rig,state,t);
    towers(rig,state.g,t,ground);
    annotations(rig,marks,players,spot,camera);
    traffic(rig,state.g,t);
    if(!ground)bursts(state.g,t);
    placement(rig,state.g,aim);
    if(!pad){
      if(ground&&w>=480)bearing(rig);
      return;
    }
    labels(rig,state);
    if(ground){
      if(state.phase==='playing'&&!aim&&!rig.walk.ride)callout(rig,state.g,state.focus,t);
      if(!rig.walk.ride&&(!phone||h>385))bearing(rig);
      if(!aim?.choosing)mini(rig,state.g,t,stick,marks,players);
    }
  }
  return {resize,render,dockAt,unitAt(x,y){
    let best=Infinity,unit;
    for(const p of hits){
      const dist=Math.hypot(p.x-x,p.y-y);
      if(dist<p.r&&dist<best){unit=p.d;best=dist}
    }
    return unit;
  },target(x,y,id,ground,previous){
    if(!project||x<0||y<0||x>w||y>h)return;
    return dropTarget(x,y,centers,ground?[]:routes,compact?42:55,previous,!!cards[id].period);
  },near(x,y){
    const i=centers.findIndex(p=>Math.hypot(p.ax-x,p.ay-y)<23||Math.hypot(p.x-x,p.y-y)<32);
    return i<0?null:i;
  }};
}
