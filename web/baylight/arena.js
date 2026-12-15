import {TAU,pen,island,dock,pad,drone,ocean} from './art.js';
import {STEP,HEALTH,names,cards,progress,wave} from './game.js';

const {PI,sin,cos,min,max}=Math;
const ink='#132d46',cyan='#5bfbff';
const reduce=matchMedia('(prefers-reduced-motion: reduce)');

function size(node,w,h,dpr){
  node.width=Math.round(w*dpr);node.height=Math.round(h*dpr);
  const c=node.getContext('2d');
  c.scale(node.width/w,node.height/h);c.lineJoin='round';c.lineCap='round';
  return pen(c);
}

function barrier(p,x,y,r,shield){
  const {oval,glow,path,c}=p;
  p.at(x,y,r/100,()=>{
    const edge=glow(0,-9,114,'#d1fbff14','#77e2ff33','#3398ff7c','#c7fbffbb');
    c.beginPath();c.ellipse(0,-5,108,115,0,PI,TAU);
    c.ellipse(0,-5,108,62,0,0,PI);p.finish(edge,'#eefeff',2);
    oval(0,-5,108,62,null,cyan,3);
    path([[-73,-76],[-63,-85],[-53,-91]],null,'white',6);
    for(let i=0;i<shield.left;i++)oval(-12+i*12,49,5,5,cyan,ink,1.5);
  });
}

export function drawCard(canvas,id){
  const p=size(canvas,76,54,2);
  const tower={level:1,until:cards[id].life};
  if(id===0||id===2)drone(p,38,25,22,id,.18,1);
  else if(id===1)for(const [x,y] of [[22,16],[49,12],[28,38],[55,34]])drone(p,x,y,10,id,.24,1);
  else if(id<5)pad(p,38,39,24,cards[id].key,tower);
  else {
    p.oval(38,36,26,13,'#2163a1','#132d46',1);
    barrier(p,38,32,26,{left:3});
    p.path([[38,12],[50,16],[48,28],[38,36],[28,28],[26,16]],'#1760b1','#f0ffff',2);
    p.path([[32,23],[37,28],[45,19]],null,'white',2.6);
  }
}

function track(x,y,r,h,i,w){
  const base=h-r*.74-4;
  const amp=min(w*.042,(base-y)*.105);
  const point=t=>[x+amp*sin(t*TAU)*(i===1?-1:1),base+(y+r*.38-base)*t];
  const tower=(key)=>{
    const right=key==='prism',t=right?.65:.36;
    const [u,v]=point(t);
    // Stagger the pads toward the outer bend so the drones stay visible.
    return [u+(right?-1:1)*(i===1?-1:1)*min(w*.077,r*.66),v];
  };
  return {x,y,base,point,tower};
}

function route(p,track,r,selected,claimed,team){
  const {path,c}=p;
  const pathPoints=Array.from({length:65},(_,j)=>track.point(j/64));
  const shade=claimed?'#92562d':selected?(team===0?'#ad5114':team===1?'#095ebd':'#174768'):'#28637e';
  const light=claimed?'#ffad68':selected?(team===0?'#ffd28a':team===1?'#74e7ff':'#c6fcff'):'#a6ede6';
  const width=max(9,r*.29);
  path(pathPoints,null,'#15587840',width+8);
  path(pathPoints,null,selected?'#fffffa':'#d9ffff9c',width+3);
  path(pathPoints,null,shade,width);
  c.setLineDash([max(4,width*.6),width*.65]);path(pathPoints,null,light,max(1.25,width*.115));c.setLineDash([]);
  if(selected){
    p.oval(track.x,track.base+4,r*.946,r*.51,'#ffffff33','#fff',3);
    p.oval(track.x,track.base+4,r*.95,r*.51,null,light,1.3);
    p.oval(track.x,track.y+5,r*1.13,r*.66,'#ffffff25','#faffff',2.6);
  }
}

export function arena(container,pick){
  const back=container.querySelector('#sea'),front=container.querySelector('#motion');
  const flags=[...container.querySelectorAll('.beacon')];
  const water=document.createElement('canvas');
  let p,b,w=0,h=0,r=0,tracks=[],latest,focus=-1,team=-1,styleKey='',mode='',arrived=0;
  let paused=false,lastTick=-1,last=-1000,raf=0;
  function still(){
    const g=latest;
    if(!g||!p)return;
    const key=[focus,team,wave(g.tick),...g.lanes.map(v=>v.hp===0)].join('/');
    if(key===styleKey)return;
    styleKey=key;
    const {c}=b;
    c.drawImage(water,0,0,w,h);
    if(wave(g.tick)){
      c.fillStyle=wave(g.tick)===1?'#1a658419':b.linear(0,0,w,h,'#312a6794','#16487968','#642e785f');
      c.fillRect(0,0,w,h);
    }
    tracks.forEach((v,i)=>{
      const {x,y,base}=v,claimed=!g.lanes[i].hp;
      route(b,v,r,i===focus,claimed,team);
      if(claimed||wave(g.tick)===2){
        const hue=claimed?'#ff9131':'#8aeeff';
        b.oval(x,y,r*1.47,r*.84,b.glow(x,y,r*1.43,hue+'ef',hue+'66',hue+'00'));
        b.oval(x,y+7,r*1.09,r*.64,null,hue,3);
      }
      island(b,x,y,r,i,claimed);
      dock(b,x,base,r);
      for(const key of ['pulse','prism']){
        const padPos=v.tower(key),source=v.point(key==='pulse'?.36:.65);
        b.path([source,padPos],null,'#1e536b9a',max(3,r*.068));
        b.path([source,padPos],null,i===focus?'#faffff':'#d2f6f7a1',max(1.45,r*.032));
        pad(b,...padPos,r*.315,key,null);
      }
    });
  }
  function measure(){
    const rect=container.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    w=rect.width;h=rect.height;
    const dpr=min(2.5,devicePixelRatio||1,Math.sqrt(2440000/(w*h)));
    b=size(back,w,h,dpr);p=size(front,w,h,dpr);
    ocean(size(water,w,h,dpr).c,w,h);
    // Leave enough room for full-size text on the smallest landscape phones.
    r=min(w*.124,(h-35)*.156,132);
    const top=max(6,h*.03),flag=flags[0].offsetHeight;
    const normal=max(top+flag+1.32*r+3,h*.278);
    tracks=flags.map((el,i)=>{
      const x=w*(.5+(i-1)*.314),offset=i===1?0:min(r*.51,h*.052);
      el.style.left=x+'px';el.style.top=top+offset+'px';
      return track(x,normal+offset,r,h,i,w);
    });
    styleKey='';still();request(true);
  }
  // A short colour-matched fountain marks each winning island.
  function finale({x,y},elapsed,winner){
    const color=winner===1?'#a5ffff':'#ffbe5f';
    const {c,path,oval}=p;
    c.save();
    for(let k=0;k<36;k++){
      const t=elapsed-(k%4)*.26;
      if(t<0||t>1.7)continue;
      const phase=k*2.4,spread=r*(.78+.65*cos(k*3.14));
      const u=x+sin(phase)*spread*t,v=y-r*((2.4+cos(phase)*.8)*t-1.82*t*t);
      c.globalAlpha=Math.min(1,Math.max(0,(1.7-t)*1.6));
      const tint=k%4===0?'#ffffff':color;
      path([[u-sin(phase)*spread*.08,v+r*.08*(2.4+cos(phase)*.8-3.64*t)],[u,v]],null,tint,max(1,r*.022));
      oval(u,v,max(1.1,r*.022),max(1.1,r*.022),'#fff');
    }
    c.restore();
  }
  function flash(e,age,word){
    const {c,oval,path,glow}=p,{x,y,point,tower}=tracks[e.lane];
    const time=age/10;
    if(time<0||time>1)return;
    const kind=e.kind,built=kind.endsWith('Up'),fire=['pulse','prism'].includes(kind);
    const [a,z]=built?tower(kind.slice(0,-2)):point(e.pos);
    const tint=['hit','launch','flip'].includes(kind)?'#ffa735':cyan;
    c.save();
    c.globalAlpha=1-time;
    if(fire&&age<4){
      const [u,v]=tower(kind);
      path([[u,v-r*.34],[a,z]],null,'#1674e3',max(3,r*.09));
      path([[u,v-r*.34],[a,z]],null,'white',max(1,r*.036));
      if(kind==='prism'){
        const sweep=Array.from({length:32},(_,i)=>point((i+1)/33));
        path(sweep,null,'#b9fffe88',r*.31);
      }
    }
    const wide=kind==='flip'||kind==='shield';
    const radius=max(2,(wide?1.98:fire?.38:.73)*r*(.14+time));
    const cx=wide?x:a,cy=wide?y:z;
    oval(cx,cy,radius,radius*.62,glow(cx,cy,radius,tint+'77',tint+'11'),tint,2.7);
    if(!reduce.matches)for(let j=0;j<(wide?16:6);j++){
      const ang=TAU*j/(wide?16:6);
      oval(cx+cos(ang)*radius,cy+sin(ang)*radius*.62-time*r*.23,2,2,'#fff');
    }
    if(word){
      c.font='600 '+max(12,min(19,r*.28))+'px Geist, sans-serif';c.textAlign='center';
      c.lineWidth=3.6;c.strokeStyle=ink;c.fillStyle='#fff';
      const dy=z-(.24+time*.58)*r;
      c.strokeText(word,a,dy);c.fillText(word,a,dy);
    }
    c.restore();
  }
  function frame(ms){
    raf=0;
    if(!p||!latest||document.hidden)return;
    const active=mode==='playing'&&!paused;
    const celebrate=mode==='results'&&!reduce.matches&&ms-arrived<2800;
    const animated=active||celebrate||(!reduce.matches&&(mode==='setup'||mode==='lobby'||mode==='countdown'));
    if(animated)raf=requestAnimationFrame(frame);
    if(ms-last<(active?21:50)&&animated)return;
    last=ms;
    const {c,oval}=p,g=latest;
    const tick=g.tick+(active?min(1,max(0,(ms-arrived)/STEP)):0);
    const t=active?tick/10:mode==='setup'&&!reduce.matches?ms/1000:g.tick/10;
    c.clearRect(0,0,w,h);
    if(animated&&!reduce.matches){
      for(let i=0;i<44;i++){
        const x=((i*.61803)%1)*w,y=((i*.277)%1)*h,d=max(0,sin(ms*.0016+i*7))**8;
        if(d<.04)continue;
        oval(x,y,3*d+.4,.8,'#f6ffffda');
      }
    }
    tracks.forEach((v,i)=>{
      const lane=g.lanes[i];
      if(celebrate&&!!lane.hp===!!g.winner)finale(v,(ms-arrived)/1000,g.winner);
      if(!lane.hp)return;
      if(animated&&!celebrate&&!reduce.matches){
        for(let k=0;k<3;k++){
          const y=((ms/5500+k/3+i*.156)%.86)+.06;
          const [a,z]=v.point(y);
          p.path([[a-r*.062,z+r*.047],[a,z-r*.043],[a+r*.062,z+r*.047]],null,'#faffffcd',1.55);
        }
      }
      for(const key of ['pulse','prism']){
        const preview=mode==='setup'&&i===(key==='pulse'?0:2);
        const tw=lane[key]||(preview?{level:1,until:72}:null);
        if(tw)pad(p,...v.tower(key),r*.41,key,tw,tick);
      }
      if(lane.shield||mode==='setup'&&i===1)barrier(p,v.x,v.y,r,lane.shield||{left:3});
      if(mode==='setup'){
        const card=[1,2,0][i];
        for(let k=0;k<(card===1?3:1);k++){
          const a=.44+.275*sin(t*.76+i*2)+k*.09;
          drone(p,...v.point(a),r*[.18,.29,.215][i],card,.2*cos(a*TAU),t);
        }
      }
    });
    for(const d of g.drones){
      if(tick<d.start)continue;
      const v=tracks[d.lane],f=progress(d,tick);
      const [a,z]=v.point(f),[nx,ny]=v.point(f+.02);
      const width=max([11,7,15][d.card],r*[.255,.15,.319][d.card]);
      const angle=Math.atan2(nx-a,z-ny)*.52;
      oval(a+width*.32,z+width*.56,width*.91,width*.46,'#0e304f55');
      drone(p,a,z,width,d.card,angle,t,d.hp/cards[d.card].hp);
    }
    if(mode==='playing'){
      // A group caught by one prism should have a single readable caption.
      const hits=[0,0,0],counts=[0,0,0],shown=[false,false,false];
      for(const e of g.effects){
        if(e.kind==='caught')counts[e.lane]++;
        if(e.kind==='hit')hits[e.lane]+=e.amount;
      }
      for(let j=g.effects.length-1;j>=0;j--){
        const e=g.effects[j],i=e.lane;
        const word=shown[i]?'':({hit:'−'+hits[i],flip:'Flipped',blocked:'Saved',
          caught:counts[i]>1?'Caught ×'+counts[i]:'Caught'})[e.kind];
        if(word)shown[i]=true;
        flash(e,tick-e.t,word);
      }
    }
  }
  function request(force=false){
    if(force)last=-Infinity;
    if(!raf)raf=requestAnimationFrame(frame);
  }
  const observer=new ResizeObserver(measure);observer.observe(container);
  document.addEventListener('visibilitychange',()=>request(true));
  flags.forEach((el,i)=>el.addEventListener('click',()=>pick(i)));
  front.addEventListener('click',e=>{
    const x=e.clientX-front.getBoundingClientRect().left;
    pick(min(2,max(0,Math.floor(x*3/w))));
  });
  measure();
  return (game,phase,lane,side,frozen=false)=>{
    if(lastTick!==game.tick||mode!==phase)arrived=performance.now();
    lastTick=game.tick;
    latest=game;mode=phase;focus=lane;team=side;paused=frozen;
    still();
    flags.forEach((el,i)=>{
      const hp=game.lanes[i].hp,active=focus===i;
      const id=[hp,active,side].join('/');
      if(el.dataset.key===id)return;
      el.dataset.key=id;
      el.setAttribute('aria-pressed',String(active));
      el.setAttribute('aria-label',names[i]+', '+(hp?hp+' of '+HEALTH+' lights':'flipped'));
      el.classList.toggle('claimed',!hp);el.classList.toggle('attack',side===0);
      el.querySelector('span').textContent=hp?names[i]:'✓ '+names[i];
      el.querySelector('i').style.setProperty('--health',(hp?hp/HEALTH:1)*100+'%');
    });
    request(!latest||frozen);
  };
}
