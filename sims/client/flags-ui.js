// Controls for the flag exercise. The board owns the clock and the units.
// Only transient selections, camera preferences and form drafts live here.
import {W,H,xOf,zOf,address,adjacent,valid,cell} from './city.js';
import {teams,pieces,team,kind,letters,limits,goalSeconds,seating,driver,autoCourse,
  courseIssue,position,dest,banked,captured,progress,full,boosted,cooldown,rallyLength} from './flags.js';
import {clock} from './engine.js';
import {thumbnails} from './scene.js';
import {esc,icon,button,mini} from './icons.js';
import {DECK} from './model.js';
import {cue} from './audio.js';

const $=id=>document.getElementById(id);
const teamName=side=>teams[side].name;
const sideClass=side=>side?'orchid':'lion';
const tag=(side,text)=>'<span class="teamTag '+sideClass(side)+'">'+icon(teams[side].icon)+text+'</span>';
const ids=people=>people.map(p=>p.id);
const user=(state,id)=>id?state.people.find(p=>p.id===id)?.name||'Player':'AI';
const ticks=ms=>Math.ceil(Math.max(0,ms)/1000)+'s';
const timeText=ms=>(Math.floor(ms/100)/10).toFixed(1);
const roleName=id=>id<0?'Watch':teams[team(id)].verb+' · '+pieces[kind(id)].name;
const a11y=(node,text)=>{node.title=text;node.setAttribute('aria-label',text)};
const set=(node,str)=>{if(node.textContent!==str)node.textContent=str};
const courseNames=['Lion start','Flag A','Flag B','Flag C','Orchid start'];
function diagram(city,course,selected=-1){
  const scale=20,px=i=>(i%W+.5)*scale,pz=i=>(Math.floor(i/W)+.5)*scale;
  const paths=[],lots=[],bad=[];
  for(let i=0;i<city.cells.length;i++){
    const k=city.cells[i],x=px(i),z=pz(i);
    if(k==='r'){
      paths.push('M'+x+' '+z+'h.1');
      for(const j of adjacent(i))if(i<j&&city.cells[j]==='r')paths.push('M'+x+' '+z+'L'+px(j)+' '+pz(j));
    }else if(k==='w')bad.push('M'+(x-4)+' '+(z-4)+'l8 8m0 -8l-8 8');
    else if(k==='f')lots.push('<circle cx="'+x+'" cy="'+z+'" r="8" fill="#39534a"/>');
    else if(k!=='.')lots.push('<rect x="'+(x-7)+'" y="'+(z-7)+'" width="14" height="14" rx="1" fill="'+('uvq'.includes(k)?'#75928d':'#486160')+'"/>');
  }
  const markers=course.map((i,j)=>{
    const col=j===0?teams[0].colour:j===4?teams[1].colour:'#ecf9ed';
    return '<g transform="translate('+px(i)+' '+pz(i)+')">'+
      (selected===j?'<circle r="18" stroke="#fff" fill="none" stroke-width="2"/>':'')+
      '<rect x="-13" y="-13" width="26" height="26" rx="'+(j>0&&j<4?13:5)+'" fill="'+col+'" stroke="#12231e" stroke-width="2"/>'+
      '<text y="5" text-anchor="middle" fill="#0a2723" font-size="15" font-weight="bold">'+['L','A','B','C','O'][j]+'</text></g>';
  }).join('');
  return '<svg class="courseMap" viewBox="-7 -7 '+(W*scale+14)+' '+(H*scale+14)+'" aria-hidden="true">'+
    lots.join('')+'<path d="'+paths.join('')+'" fill="none" stroke-width="11" stroke-linecap="round" stroke="#b6d0bf"/>'+
    '<path d="'+bad.join('')+'" stroke-width="3" stroke="#ff9964"/>'+markers+'</svg>';
}
function roles(people,seats){
  const rows=people.map(p=>{
    const n=seats.indexOf(p.id);
    return '<div class="flagSeat"><b>'+esc(p.name)+'</b>'+
      '<select aria-label="Role for '+esc(p.name)+'" data-role="'+p.id+'">'+
      [...p.host?[-1]:[],0,1,2,3,4,5].map(id=>'<option '+(n===id?'selected ':'')+'value="'+id+'">'+roleName(id)+'</option>').join('')+'</select></div>';
  });
  return '<div id="flagRoles">'+rows.join('')+'</div>';
}
function guide(goal){
  return '<p>'+tag(0,'Lion')+' holds any two flags to earn time. Reach <b>'+goal+' seconds</b> in total to win. '+tag(1,'Orchid')+' wins if the round expires first.</p>';
}
export class FlagUI{
  constructor(ui){
    this.ui=ui;this.selected=0;this.preview=0;this.config={duration:60,seats:[],watch:false};
  }
  get g(){return this.ui.state.game}
  get active(){return this.g?.mode==='flags'}
  get self(){return this.ui.id}
  get scene(){return this.ui.scene}
  get course(){const {city}=this.ui.state;return city.course||autoCourse(city.cells)}
  get canOrder(){return this.active&&driver(this.g.seats,this.selected)===this.self}
  get spec(){return this.active&&this.g.watch&&this.self==='director'}
  open(reset=false){
    const {state,host,editor,online}=this.ui,{people,city}=state;
    const c=this.config;
    if(reset&&this.active){c.seats=this.g.seats;c.watch=this.g.watch;c.duration=this.g.duration/1000}
    const order=this.course,issue=courseIssue(city,order);
    c.seats=seating(ids(people),c.seats,c.watch);
    this.revision=state.rev;
    const me=c.seats.indexOf(this.self),side=me<0?-1:team(me);
    const canSet=editor&&!state.game;
    const solo='<div class="sideChoice">'+[0,1,-1].map(n=>button('pickSide',n===-1?'Watch':teams[n].verb,n===-1?'follow':teams[n].icon,
      n===-1?'watch':sideClass(n),'data-id="'+n+'" aria-pressed="'+(n===side)+'"')).join('')+'</div>';
    const assignments=online?'<div class="between"><h3>Assign teams</h3><small>'+people.length+' / 6 at the table</small></div>'+
      roles(people,c.seats)+'<small>Unassigned units go to a teammate. AI plays empty sides.</small>':
      '<h3>Choose your side</h3>'+solo;
    const sides=host?assignments:'<p>The director assigns teams and starts the round.'+(canSet?' You can set the flags on this town.':'')+'</p>';
    const foot=host?(issue?button('dismiss','Keep building','hammer','primary'):
      button('startFlags',c.watch?'Start as observer':online?'Start round':'Play against AI','play','primary')):button('dismiss','Back to town');
    this.ui.show('versus','Attack & Defend',
      '<div class="matchSetup"><section><div class="miniTerrain">'+diagram(city,order)+'</div>'+
      '<div class="between"><b>'+esc(city.name)+'</b>'+(canSet?button('placeFlags','Set flags','edit','link'):'')+'</div>'+
      (issue?'<p class="note warn">'+issue+'</p>':'')+
      '<div class="teamsKey">'+tag(0,'Lion · Attack')+tag(1,'Orchid · Defend')+'</div></section>'+
      '<section>'+sides+(host?'<div class="label">Round time<div class="seg">'+limits.map(t=>button('roundTime',clock(t*1000),'','','data-id="'+t+'" aria-pressed="'+(c.duration===t)+'"')).join('')+'</div></div>':'')+
      '<div class="goalText">'+guide(goalSeconds(c.duration))+'</div>'+
      '<div class="lineup">'+pieces.map((p,n)=>'<span data-model="'+(n+(side===1?3:0))+'"><i class="model">'+icon(p.icon)+'</i>'+p.name+'</span>').join('')+'</div>'+
      '</section></div><div class="row playRow">'+(host&&!state.game?button('flagInvite',online?'Room':'Invite','invite'):'')+foot+'</div>');
    this.models();
  }
  models(){
    if(!this.scene.renderer)return;
    const list=document.querySelectorAll('[data-model]');
    if(!list.length)return;
    if(thumbnails(list)(this.scene.renderer))this.scene.resize();
  }
  edit(reset=true){
    const {city,rev}=this.ui.state;
    if(reset){this.layout=this.course.slice();this.point=1;this.revision=rev}
    const layout=this.layout,p=this.point,issue=courseIssue(city,layout);
    const ready=layout.length===5,roads=Array.from(city.cells,(c,i)=>c==='r'?i:-1).filter(valid);
    this.ui.show('course','Set flags & starts',
      '<div class="markerChoices">'+courseNames.map((name,i)=>button('chooseMarker',['Lion','A','B','C','Orchid'][i],'',i===0?'lion':i===4?'orchid':'',
        'aria-label="'+name+'" data-id="'+i+'" aria-pressed="'+(p===i)+'"')).join('')+'</div>'+
      '<button class="miniTerrain pickMap" type="button" aria-label="Set marker on map" '+(!ready?'disabled':'')+'>'+diagram(city,layout,p)+'</button>'+
      (ready?'<label class="relocate">'+courseNames[p]+'<select id="flagLot">'+roads.map(i=>'<option value="'+i+'" '+(layout[p]===i?'selected':'')+'>'+address(i)+'</option>').join('')+'</select></label>':'')+
      '<p class="note '+(issue?'warn':'')+'">'+(issue||'Select a marker above, then tap an open road. All five positions must connect.')+'</p>'+
      '<div class="row">'+button('autoFlags','Auto place','undo')+button('saveFlags','Save layout','check','primary',issue?'disabled':'')+'</div>');
    const map=document.querySelector('.pickMap');
    map.onclick=e=>{
      const svg=map.firstChild,pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
      const distance=i=>Math.hypot(pt.x-(i%W+.5)*20,pt.y-(Math.floor(i/W)+.5)*20);
      const nearest=roads.sort((a,b)=>distance(a)-distance(b))[0];
      if(!valid(nearest)||distance(nearest)>19)return this.ui.warn('Tap one of the light streets.');
      this.placeMarker(nearest);
    };
  }
  placeMarker(i){
    const old=this.layout.indexOf(i);
    if(old>=0&&old!==this.point)this.layout[old]=this.layout[this.point];
    this.layout[this.point]=i;this.edit(false);
  }
  swapRole(id,slot){
    const c=this.config,list=c.seats.slice();
    const before=list.indexOf(id);
    if(before>=0)list[before]=slot>=0?list[slot]:null;
    if(slot>=0)list[slot]=id;
    const watch=id==='director'?slot<0:c.watch;
    c.seats=seating(ids(this.ui.state.people),list,watch);c.watch=watch;
  }
  change(target){
    if(target.id==='flagLot'){this.placeMarker(+target.value);return true}
    if(!target.dataset.role)return false;
    this.swapRole(target.dataset.role,+target.value);
    if(this.ui.sheet==='roles')this.reassign(false);else this.open();
    return true;
  }
  reassign(reset=true){
    const {people}=this.ui.state;
    if(reset){this.config.seats=this.g.seats.slice();this.config.watch=this.g.watch}
    this.config.seats=seating(ids(people),this.config.seats,this.config.watch);
    this.ui.show('roles','Change teams',roles(people,this.config.seats)+
      '<p>Swapping seats changes who moves each unit. The board and the clock stay as they are.</p>'+
      button('applyRoles','Apply changes','check','primary'));
  }
  explain(){
    const goal=this.active?this.g.goal/1000:goalSeconds(this.config.duration);
    this.ui.show('flagHelp','How to play',guide(goal)+
      '<p>Pick your unit and tap a street or A, B or C. Tap Follow to ride along. Drag to look around. Use the pad or arrow keys to move one plot at a time. Hold to continue and release to stop at the next plot.</p>'+
      '<div class="flagFacts">'+pieces.map(p=>'<div>'+icon(p.icon)+'<b>'+p.name+'</b><p>'+p.hint+'</p></div>').join('')+'</div>'+
      '<p>Each flag starts blue. The side with more points on the flag moves the bar. Equal points freeze it. Fill the bar to change its owner. Flags keep their colour after you leave.</p>'+
      '<p>Tap <b>Rally</b> at a flag for two extra points for five seconds. Each unit recharges separately in 18 seconds.</p>'+
      '<small>Keyboard · 1–3 select a unit · A B C send it · R rallies · F follows</small>'+
      button('dismiss','Got it','check','primary'));
  }
  summary(){
    const g=this.g,{host,state}=this.ui,w=g.winner;
    const result=w==null?'Round stopped':teams[w].call+' wins';
    const count=(n,word)=>n+' '+word+(n===1?'':'s');
    const stats=teams.map((side,n)=>{
      const units=g.units.slice(n*3,n*3+3);
      return '<div class="scoreList">'+tag(n,side.call+' · '+side.verb)+units.map(u=>
        '<div>'+icon(pieces[kind(u.id)].icon)+'<b>'+pieces[kind(u.id)].name+'</b><span>'+count(u.orders,'move')+'</span><span>'+count(u.flips,'flag')+'</span></div>').join('')+'</div>';
    }).join('');
    const log=g.log.slice(-6).reverse().map(e=>'<div class="eventLine '+sideClass(e.side)+'"><time>'+clock(e.at)+'</time>'+icon('flag')+
      teams[e.side].call+' took '+letters[e.index]+'<small>'+e.ids.map(id=>pieces[kind(id)].name).join(' + ')+'</small></div>').join('');
    this.ui.show('summary',result,'<div class="between"><b>'+esc(state.city.name)+'</b><small>'+clock(g.ms)+' played</small></div>'+
      '<div class="result"><span><small>Lion · '+g.goal/1000+'s goal</small><b>'+timeText(g.bank)+'s</b></span><span><small>Flag changes</small><b>'+
      g.posts.reduce((a,p)=>a+p.changes,0)+'</b></span></div>'+stats+
      (log?'<details><summary>Last flag changes</summary>'+log+'</details>':'')+
      (host?'<div class="row">'+button('edit','Edit city','hammer')+button('swapFlags','Switch sides','swap')+'</div>'+button('nextFlags','Play again','play','primary'):
        '<p>Waiting for the director to set up the next round.</p>'));
  }
  onChange(old,previous,changed){
    const {state,host}=this.ui,g=this.g;
    const usersChanged=previous.people.map(p=>p.id).join()!==ids(state.people).join();
    if(!this.active){
      if(old?.mode==='flags')this.clear();
      if(this.ui.sheet==='versus'&&(changed||usersChanged))this.open();
      if(this.ui.sheet==='course'&&this.revision!==state.rev){
        this.open();this.ui.warn('The town changed. Check the new layout before continuing.');
      }
      return;
    }
    const fresh=old?.mode!=='flags'||old.round!==g.round;
    const assigned=g.seats.indexOf(this.self),pick=this.selected;
    // A player may also control spare units. Start on the assigned one and
    // preserve a manual selection through ordinary updates and reconnects.
    if(fresh||old.seats.indexOf(this.self)!==assigned||(!this.spec&&!this.canOrder))
      this.selected=Math.max(0,assigned);
    if(fresh){
      this.build();this.offsets=[];
      if(this.ui.sheet&&this.ui.sheet!=='summary')this.ui.hide();
    }
    if(this.scene.pieces)this.scene.pieces.selected=this.selected;
    if(this.scene.followId>=0&&pick!==this.selected)this.scene.follow(this.selected);
    if(!fresh&&g.phase==='live'){
      const post=g.posts.findIndex((p,i)=>p.owner!==old.posts[i].owner);
      if(post>=0){
        const side=g.posts[post].owner;
        cue(side===team(this.selected)?'done':'open');
      }
    }
    if(usersChanged&&host&&this.ui.sheet==='roles')this.reassign();
    if(this.ui.sheet==='roles'&&g.phase!=='paused')this.ui.hide();
    this.render();
  }
  clear(){
    for(const id of ['matchHUD','matchPins','pocket','squad']){
      $(id).hidden=true;$(id).replaceChildren();
    }
    this.key='';this.labels=null;this.bounds=null;this.driveInput=null;
    a11y($('stick'),'Drag to walk');
    document.body.classList.remove('flagGame','riding');
    $('map').setAttribute('aria-label','City table. Drag to rotate, pinch or scroll to zoom. Select a building then tap a plot.');
    $('street').innerHTML=icon('street')+'<span>Street</span>';
    a11y($('street'),'Street view');
  }
  build(){
    this.key='';this.bounds=null;this.driveAfter=0;
    document.body.classList.add('flagGame');
    for(const id of ['matchHUD','matchPins','squad'])$(id).hidden=false;
    $('street').innerHTML=icon('follow')+'<span>Follow</span>';a11y($('street'),'Follow selected unit');
    $('matchHUD').innerHTML='<div class="scoreTop">'+tag(0,'<span>Lion</span><b id="redCount"></b>')+
      '<time id="matchTime"></time>'+tag(1,'<b id="blueCount"></b><span>Orchid</span>')+
      '</div><div class="holdStrip"><div><span id="holdText"></span><b id="holdValue"></b></div><div class="bank"><i id="holdFill"></i></div></div>';
    const pins=$('matchPins');
    pins.innerHTML='<svg class="unitRoutes" aria-hidden="true"><path class="routeShadow"/><path class="routeLine"/><circle class="stopDot" r="5"/>'+
      this.g.units.map(u=>'<path class="leader '+sideClass(team(u.id))+'"/>').join('')+'</svg>'+
      this.g.posts.map((p,n)=>button('sendFlag','<b>'+letters[n]+'</b><span class="voteLine"></span>','','flagMark','data-id="'+n+'"')).join('')+
      this.g.units.map(u=>button('piece','',pieces[kind(u.id)].icon,'unitMark '+sideClass(team(u.id)),'data-id="'+u.id+'"')).join('');
    this.labels={
      units:[...pins.querySelectorAll('.unitMark')],flags:[...pins.querySelectorAll('.flagMark')],
      lines:[...pins.querySelectorAll('.leader')],path:pins.querySelector('.routeLine'),
      shadow:pins.querySelector('.routeShadow'),stop:pins.querySelector('.stopDot')
    };
    // A north-up companion view keeps the other five pieces visible from
    // street level. It shares the town SVG and needs no second 3D renderer.
    const map=$('pocket');
    map.innerHTML=diagram(this.ui.state.city,[]).replace('</svg>',
      this.g.posts.map((p,n)=>'<g class="miniFlag" transform="translate('+((p.i%W+.5)*20)+' '+((Math.floor(p.i/W)+.5)*20)+')">'+
        '<circle r="20" fill="#071820" stroke="currentColor" stroke-width="5"/><text text-anchor="middle" y="9" fill="#fff" font-size="26" font-weight="bold">'+letters[n]+'</text></g>').join('')+
      this.g.units.map(u=>'<circle class="miniPiece" r="10" stroke="#0d1b1e" stroke-width="3" fill="'+teams[team(u.id)].colour+'"/>').join('')+
      '<path class="headArrow" d="M0 -25 16 14 0 9 -16 14Z" stroke="white" stroke-width="4" stroke-linejoin="round"/></svg>');
    this.labels.pocket=[...map.querySelectorAll('.miniPiece')];
    this.labels.poles=[...map.querySelectorAll('.miniFlag')];
    this.labels.arrow=map.querySelector('.headArrow');
    this.resizePocket(false);
    $('map').setAttribute('aria-label','Exercise town. Select a unit, then tap a street or a flag to move.');
  }
  render(){
    if(!this.active||!this.labels)return;
    const g=this.g,{host,state}=this.ui,side=team(this.selected);
    const paused=g.phase==='paused',end=g.phase==='ended';
    const key=[g.round,g.phase,this.selected,g.seats.join(),this.spec,ids(state.people).join()].join('/');
    if(key!==this.key){
      const panel=$('squad');
      const command=this.canOrder,watch=this.spec;
      const admin=end?button('debrief','Round results','flag','primary'):host?
        mini(paused?'resume':'pause',paused?'play':'pause',paused?'Resume':'Pause')+
        (paused&&this.ui.online?mini('flagRoles','people','Change teams'):'')+
        mini('end','end','End exercise'):'';
      const cards=g.units.slice(3*side,3*side+3).map(u=>{
        const id=u.id,unit=pieces[kind(id)],player=driver(g.seats,id);
        const mine=player===this.self;
        return button('piece','<span class="model">'+icon(unit.icon)+'</span><b>'+unit.name+'</b>'+
          '<small id="where'+id+'"></small>','','unitCard',
          'data-model="'+id+'" data-id="'+id+'" aria-label="'+unit.name+' · '+esc(mine?'You':user(state,player))+
          '" aria-pressed="'+(this.selected===id)+'" '+(!mine&&!watch?'disabled':''));
      }).join('');
      panel.className=sideClass(side);
      panel.innerHTML='<div class="teamHead"><div><div class="orderInfo"><small>'+(watch?'Observer':teamName(side))+'</small><span id="shortHelp"></span></div>'+
        '<h2>'+icon(teams[side].icon)+teams[side].call+'</h2></div>'+
        (watch?mini('observe','swap','Watch the other team'):'')+
        '<div class="matchAdmin">'+mini('flagHelp','help','How to play')+admin+'</div></div>'+
        '<div class="objective">'+(side?'Keep Lion from holding two flags for ':'Hold two flags for ')+g.goal/1000+' seconds in total.</div>'+
        '<div class="squadList">'+cards+'</div>'+
        '<div class="selection"><div class="callSign"><b id="unitName"></b><span id="orderStatus"></span></div>'+
        '<small id="unitHint"></small></div>'+
        '<div class="orderPad"><div class="quickFlags">'+g.posts.map((p,n)=>button('sendFlag','<b>'+letters[n]+'</b><span class="voteLine"></span><small></small>','','quickFlag','data-id="'+n+'"')).join('')+'</div>'+
        (command&&!end?button('rally','<span>Rally</span>','rally','rallyButton','id="rally"'):'')+'</div>'+
        '<div class="matchLog"><h3>Flag changes</h3><div id="flagEvents"></div></div>'+
        '<div class="fieldHelp" '+(watch?'':'id="fieldTip"')+'>'+(watch?'Select a unit to follow. Switch sides to watch the other team.':'')+'</div>';
      this.key=key;this.models();
      this.quick=[...panel.querySelectorAll('.quickFlag')];
      for(const [id,b] of this.labels.units.entries()){
        const owner=driver(g.seats,id),mine=owner===this.self;
        a11y(b,teams[team(id)].call+' '+pieces[kind(id)].name+' · '+(mine?'You':user(state,owner)));
        b.classList.toggle('owned',mine);
        b.setAttribute('aria-pressed',String(this.selected===id));
        b.disabled=!mine&&!watch;
      }
      if(this.scene.pieces)this.scene.pieces.selected=this.selected;
      this.view();
      this.scene.dirty=true;
    }
    const log=g.log.slice(-4).reverse().map(e=>'<div class="eventLine '+sideClass(e.side)+'"><time>'+clock(e.at)+'</time>'+icon('flag')+teams[e.side].call+' took '+letters[e.index]+'</div>').join('');
    const events=$('flagEvents');
    if(events.dataset.last!==log){events.innerHTML=log||'<p>Orchid starts with all three flags.</p>';events.dataset.last=log}
    this.panel(this.ui.time());
  }
  panel(t){
    const g=this.g;if(!this.active||!this.labels||!this.key)return;
    const count=captured(g),hold=banked(g,t),live=g.phase==='live',end=g.phase==='ended';
    const cur=g.units[this.selected],side=team(cur.id),piece=pieces[kind(cur.id)];
    const mine=this.canOrder;
    set($('redCount'),String(count));set($('blueCount'),String(3-count));
    set($('matchTime'),live?clock(g.duration-t):end?'End':'Paused');
    $('matchTime').classList.toggle('lastSeconds',live&&g.duration-t<=10000);
    set($('holdText'),end?(g.winner==null?'Round stopped':teams[g.winner].call+' wins'):
      count>=2?'Lion scoring':'Lion · Hold 2 flags');
    set($('holdValue'),timeText(hold)+' / '+g.goal/1000+'s');
    $('holdFill').style.transform='scaleX('+hold/g.goal+')';
    $('matchHUD').classList.toggle('scoring',live&&count>=2);
    const status=u=>{
      const n=g.posts.findIndex(p=>p.i===dest(u));
      const target=n>=0?letters[n]:address(dest(u));
      if(t<u.arrive)return '→ '+target+' · '+ticks(u.arrive-t);
      if(boosted(u,t))return '+2 · '+ticks(u.rally+rallyLength-t);
      return n>=0?'Flag '+target:'At '+target;
    };
    for(const u of g.units.slice(side*3,side*3+3)){
      const seat=driver(g.seats,u.id);
      set($('where'+u.id),seat!==this.self&&!this.spec?user(this.ui.state,seat):status(u));
    }
    for(const [n,p] of g.posts.entries()){
      const pct=progress(p,g,t)*100/full;
      const contested=p.votes[0]&&p.votes[1];
      const text=teams[p.owner].call+' · '+address(p.i);
      const title=(mine?'Send '+piece.name+' to ':'View ')+'flag '+letters[n]+' · '+text;
      for(const el of [this.labels.flags[n],this.quick[n]]){
        el.classList.toggle('orchid',p.owner===1);el.classList.toggle('lion',p.owner===0);
        el.classList.toggle('assigned',dest(cur)===p.i);el.classList.toggle('contested',!!contested);
        el.style.setProperty('--charge',pct.toFixed(1)+'%');
        if(el.title!==title)a11y(el,title);
        el.disabled=!live&&mine;
      }
      set(this.quick[n].querySelector('small'),p.votes[0]+' : '+p.votes[1]);
    }
    const stopped=g.posts.findIndex(p=>p.i===dest(cur)&&t>=cur.arrive);
    const cooling=Math.max(0,cur.rally+cooldown-t);
    const rally=$('rally');
    if(rally){
      rally.disabled=!live||stopped<0||cooling>0;
      const text=boosted(cur,t)?'+2 · '+ticks(cur.rally+rallyLength-t):cooling?ticks(cooling):'Rally';
      set(rally.querySelector('span'),text);
      const label=!live?'Paused':stopped<0?'Reach a flag to rally':cooling?'Rally recharging':'Rally · two extra points for five seconds';
      if(rally.title!==label)a11y(rally,label);
    }
    set($('unitName'),piece.call+' · '+piece.name);
    set($('shortHelp'),!live?(end?'Round finished':'Paused'):!mine?'Watching '+user(this.ui.state,driver(g.seats,cur.id)):
      t<cur.arrive?'Moving to '+address(dest(cur)):stopped>=0?(cooling?'Rally in '+ticks(cooling):'Rally for +2 points'):
      this.scene.walk?'Drag pad to move':'Tap a flag or street');
    set($('orderStatus'),live?status(cur):end?'Round over':'Paused');
    set($('unitHint'),!live?(end?'See round results.':this.ui.host?'Resume to play.':'Waiting for the director.'):
      !mine?'Watching '+user(this.ui.state,driver(g.seats,cur.id)):t<cur.arrive?'Tap another flag to redirect.':
      stopped<0?kind(cur.id)===2?'Tap a flag or any plot to fly.':'Tap a flag or street to move.':
      g.posts[stopped].votes.every(Boolean)?(cooling?'Flag contested · Rally '+ticks(cooling):'Contested · Rally for +2'):'At '+letters[stopped]+' · '+piece.hint);
  }
  resizePocket(large){
    const map=$('pocket');
    map.setAttribute('aria-expanded',String(large));
    a11y(map,large?'Shrink live map':'Enlarge live map');
  }
  drawInset(t){
    const l=this.labels;
    for(const [n,p] of this.g.posts.entries())l.poles[n].style.color=teams[p.owner].colour;
    for(const u of this.g.units){
      const p=position(u,t),x=(p.x+W*.5)*20,z=(p.z+H*.5)*20,id=u.id;
      const dot=l.pocket[id],offset=team(id)?1:-1;
      dot.style.display=id===this.selected?'none':'';
      dot.setAttribute('cx',x+offset*14);dot.setAttribute('cy',z+(kind(id)-1)*15);
      if(id===this.selected){
        l.arrow.setAttribute('transform','translate('+x+' '+z+') rotate('+(180-(this.scene.followYaw||0)*180/Math.PI)+')');
        l.arrow.setAttribute('fill',teams[team(id)].colour);
      }
    }
  }
  draw(t){
    if(!this.active||!this.labels)return;
    if(this.scene.walk){this.drawInset(t);return}
    const g=this.g,s=this.scene,l=this.labels;
    const screen=(x,z,y=DECK+.014)=>s.screen({x,y,z});
    const mobile=s.w<630,diam=mobile?25:30,placed=[];
    if(!this.bounds||this.bounds.w!==s.w||this.bounds.h!==s.h||this.bounds.grid!==s.overhead){
      const {left,top}=$('field').getBoundingClientRect();
      const boxes=['matchHUD','camera','view'].map(id=>$(id).getBoundingClientRect()).filter(b=>b.width)
        .map(b=>[b.left-left-3,b.top-top-3,b.right-left+3,b.bottom-top+3]);
      this.bounds={w:s.w,h:s.h,grid:s.overhead,boxes};
      this.offsets=[];
    }
    const busy=(x,y,r)=>this.bounds.boxes.some(([a,b,c,d])=>x+r>a&&x-r<c&&y+r>b&&y-r<d);
    const shift=(b,x,y)=>{
      b.hidden=x<2||x>s.w-2||y<1||y>s.h-1;
      if(!b.hidden)b.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
    };
    // Screen-space separation keeps overlapping pieces selectable. Offsets
    // are smoothed independently so a camera drag has no input delay.
    function vacant(x,y,space){
      // A starting group can be wider than its street on compact phones.
      // Nudge labels back in only while their plot is still visible.
      if(x>-2*diam&&x<s.w+2*diam&&y>-2*diam&&y<s.h+2*diam){
        x=Math.max(space+5,Math.min(x,s.w-space-5));
        y=Math.max(space+5,Math.min(y,s.h-space-5));
      }
      if(!busy(x,y,space)&&!placed.some(p=>(x-p.x)**2+(y-p.y)**2<(p.r+space)**2))return [x,y];
      for(let r=diam;r<diam*5;r+=diam*.53)for(let j=0;j<12;j++){
        const a=(j%2?-1:1)*Math.ceil(j/2)*Math.PI/6;
        const u=x+Math.cos(a)*r,v=y+Math.sin(a)*r;
        if(u<space||u>s.w-space||v<space||v>s.h-space||busy(u,v,space))continue;
        if(!placed.some(p=>(u-p.x)**2+(v-p.y)**2<(p.r+space)**2))return [u,v];
      }
      return [x,y];
    }
    for(const [j,p] of g.posts.entries()){
      const [x,y]=s.project(p.i,DECK+.018),r=diam*.73;
      const [u,v]=vacant(x,y-r-5,r);shift(l.flags[j],u,v);placed.push({x:u,y:v,r});
    }
    const path=[],point=(x,y)=>x.toFixed(1)+' '+y.toFixed(1);
    for(const u of g.units){
      const id=u.id,k=kind(id),view=position(u,t);
      const [gx,gy]=screen(view.x,view.z);
      const [x,y]=s.pieces?s.screen(s.pieces.models[id].marker):[gx,gy];
      const here=g.posts.find(p=>p.i===dest(u)&&u.arrive<=t);
      const onStart=dest(u)===g.course[team(id)*4]&&u.arrive<=t;
      const dx=here?(team(id)?1:-1)*(diam+10):onStart?(k-1)*diam*1.23:0;
      const dy=here&&k!==2?(k===1?-1.48:-.3)*diam:-diam*.58;
      const [toX,toY]=vacant(x+dx,y+dy,diam*.495);
      const o=this.offsets[id]??=[toX-x,toY-y];
      const kx=toX-x-o[0],ky=toY-y-o[1];
      const ease=busy(x+o[0],y+o[1],diam*.5)?1:.34;
      o[0]+=kx*ease;o[1]+=ky*ease;
      const a=x+o[0],b=y+o[1];
      placed.push({x:a,y:b,r:diam*.495});
      const button=l.units[id];shift(button,a,b);
      button.classList.toggle('boosted',boosted(u,t));
      const line=l.lines[id];
      const lead=!button.hidden?'M'+point(a,b)+'L'+point(x,y)+(k===2?'L'+point(gx,gy):''):'';
      line.setAttribute('d',lead);
      if(id===this.selected&&t<u.arrive){
        path.push(point(gx,gy));
        const future=k===2?[dest(u)]:u.route.slice(Math.floor((t-u.start)/pieces[k].step)+1);
        for(const i of future)path.push(point(...s.project(i,DECK+.014)));
        const [tx,ty]=s.project(dest(u),DECK+.014);
        l.stop.setAttribute('cx',tx);l.stop.setAttribute('cy',ty);
      }
    }
    const trace=path.length?'M'+path.join('L'):'';
    l.path.setAttribute('d',trace);l.shadow.setAttribute('d',trace);
    l.path.style.stroke=teams[team(this.selected)].colour;l.stop.style.display=trace?'':'none';
  }
  pick(id){
    if(!this.active||!this.g.units[id])return;
    if(!this.spec&&driver(this.g.seats,id)!==this.self)return;
    if(id===this.selected&&this.scene.followId<0){
      const p=position(this.g.units[id],this.ui.time());
      const s=this.scene;s.orbit.clear();s.x=p.x;s.z=p.z;s.scale=Math.max(1.85,s.scale);s.dirty=true;
      return;
    }
    this.selected=id;
    if(this.scene.followId>=0)this.scene.follow(id);
    this.render();
  }
  order(i,quiet=false){
    const g=this.g;
    if(!this.active||!valid(i))return;
    if(!this.canOrder){this.scene.centre(i);return}
    if(g.phase!=='live')return this.ui.say(g.phase==='paused'?'Exercise paused':'Round over');
    const unit=this.selected,city=this.ui.state.city;
    if(kind(unit)!==2&&city.cells[i]!=='r'){
      const near=adjacent(i).filter(j=>city.cells[j]==='r');
      if(city.cells[i]==='w'||!near.length)return this.ui.say('Choose an open road or A, B or C.',true);
      const p=position(g.units[unit],this.ui.time());
      const dist=j=>Math.hypot(p.x-xOf(j),p.z-zOf(j));
      i=near.sort((a,b)=>dist(a)-dist(b))[0];
    }
    if(dest(g.units[unit])===i){
      return this.ui.say(pieces[kind(unit)].name+(g.units[unit].arrive>this.ui.time()?' heading to ':' at ')+address(i));
    }
    this.ui.send({type:'move',unit,i,round:g.round});
    if(!quiet)cue('sent');
  }
  view(){
    this.driveInput=null;
    if(!this.active)return;
    const on=this.scene.followId>=0;
    $('pocket').hidden=!on;
    $('stick').hidden=!on||!this.canOrder||this.g.phase!=='live';
    a11y($('stick'),'Drag to move the selected unit');
    if(!on)this.bounds=null;
    document.body.classList.toggle('riding',on);
    if($('fieldTip'))$('fieldTip').textContent=on?'Drag to look around. Use the pad or arrow keys to move one plot. Hold to keep moving.':'Select a unit, then tap a street or flag. Use Rally on a flag for +2 points for five seconds.';
  }
  // A gesture requests successive board moves, using the same permission
  // and connectivity checks as tapping the map. Lock the view heading until
  // the stick is released or redirected so a camera turn never steers twice.
  drive(u,v,yaw){
    const g=this.g;
    if(!this.canOrder||g.phase!=='live'||this.ui.sheet||Math.hypot(u,v)<.36){
      this.driveInput=null;return;
    }
    const t=this.ui.time(),angle=Math.atan2(u,v);
    let input=this.driveInput;
    if(!input||Math.cos(input.angle-angle)<.77){
      const dir=Math.round((yaw-angle)/(Math.PI/2));
      this.driveInput=input={dx:Math.round(Math.sin(dir*Math.PI/2)),dz:Math.round(Math.cos(dir*Math.PI/2)),angle};
    }
    const unit=g.units[this.selected];
    if(t<(this.driveAfter||0)||input.sent&&unit.arrive>t+75||input.blocked)return;
    let from=dest(unit);
    if(!input.sent&&unit.arrive>t){
      if(kind(unit.id)===2){
        const p=position(unit,t);from=cell(p.x,p.z);
      }else from=unit.route[Math.min(unit.route.length-1,Math.ceil((t-unit.start)/pieces[kind(unit.id)].step))];
    }
    const next=cell(xOf(from)+input.dx,zOf(from)+input.dz);
    if(!valid(next)||kind(unit.id)!==2&&this.ui.state.city.cells[next]!=='r'){
      input.blocked=true;
      this.ui.say(!valid(next)?'Edge of town':'No road there · Turn at a junction');
      return;
    }
    input.sent=true;this.driveAfter=t+245;
    if(next!==dest(unit))this.order(next,true);
  }
  follow(){
    if(!this.active)return;
    if(this.scene.followId>=0)this.scene.street(false);
    else this.scene.follow(this.selected);
  }
  button(cmd,id){
    const {host,state,hide,send}=this.ui,c=this.config,g=this.g;
    switch(cmd){
      case 'versus':this.open(true);break;
      case 'pickSide':this.swapRole(this.self,id<0?-1:id*3);this.open();break;
      case 'roundTime':c.duration=id;this.open();break;
      case 'placeFlags':this.edit();break;
      case 'chooseMarker':this.point=id;this.edit(false);break;
      case 'autoFlags':this.layout=autoCourse(state.city.cells);this.edit(false);break;
      case 'saveFlags':{
        hide();const auto=autoCourse(state.city.cells);
        send({type:'course',rev:this.revision,course:auto.join()===this.layout.join()?null:this.layout});
        this.open();break;
      }
      case 'flagInvite':this.returnToSetup=true;this.ui.room();break;
      case 'startFlags':case 'nextFlags':case 'swapFlags':{
        if(!host)return true;
        const again=cmd!=='startFlags';
        const seats=cmd==='swapFlags'?g.seats.slice(3).concat(g.seats.slice(0,3)):again?g.seats:c.seats;
        const rev=again?state.rev:this.revision;
        hide();send({type:'start',mode:'flags',duration:again?g.duration/1000:c.duration,
          watch:again?g.watch:c.watch,rev,seats});break;
      }
      case 'flagRoles':this.reassign();break;
      case 'applyRoles':hide();send({type:'roles',round:g.round,watch:c.watch,seats:c.seats});break;
      case 'flagHelp':this.explain();break;
      case 'mapSize':this.resizePocket($('pocket').getAttribute('aria-expanded')!=='true');break;
      case 'sendFlag':if(this.active)this.order(g.posts[id].i);break;
      case 'piece':this.pick(id);break;
      case 'observe':this.pick((this.selected+3)%6);break;
      case 'rally':if(this.active&&this.canOrder){
        send({type:'rally',unit:this.selected,round:g.round});cue('done');
      }break;
      default:return false;
    }
    return true;
  }
  keyboard(e){
    if(!this.active||e.ctrlKey||e.metaKey||e.altKey)return false;
    const letter=['KeyA','KeyB','KeyC'].indexOf(e.code);
    const id=['Digit1','Digit2','Digit3'].indexOf(e.code);
    if(letter===-1&&id===-1&&!['KeyR','KeyF'].includes(e.code))return false;
    if(e.repeat)return true;
    if(id!==-1)this.pick(team(this.selected)*3+id);
    else if(letter!==-1)this.order(this.g.posts[letter].i);
    else if(e.code==='KeyF')this.follow();
    else if(!$('rally')?.disabled)this.button('rally');
    return true;
  }
}
