// Crossing UI. All game changes go through the same command path for a
// private game and a shared room. Only drafts, input and camera are local.
import {W,H,xOf,zOf,cell,address,valid,clamp} from './city.js';
import {icon,esc,button,mini} from './icons.js';
import {DECK} from './model.js';
import {clock} from './engine.js';
import {diagram,editCourse} from './courses.js';
import {autoCourse} from './flags.js';
import {cue} from './audio.js';
import {effects,markers,readyTime,capacity,refill,charges,readyIn,runnerAt,roleOf,seatsFor,
  builtTime,liveGate,courseFor,crossingIssue,routeBudget,spotIssue,target,done,paces} from './crossing.js';

const $=id=>document.getElementById(id);
const set=(id,value)=>{const n=$(id);if(n&&n.textContent!==value)n.textContent=value};
const num=t=>Math.max(0,t/1000).toFixed(1)+'s';
const active=(el,on)=>el.setAttribute('aria-pressed',String(on));
const kinds=Object.keys(effects);
const roles=['Runner','Defender','Observer'];
const glyphs=['runner','shield','follow'];
const labels=['Any two checkpoints, then the exit.','Delay the runner until time runs out.','Watch the course or follow the runner.'];
const nameOf=(list,id)=>id?(list.find(p=>p.id===id)?.name||'Disconnected'):'Computer';
const rolesText=(people,seats)=>seats.map((id,n)=>'<span>'+icon(glyphs[n])+esc(nameOf(people,id))+'</span>').join('');
const ink=(title,kind)=>'<span class="crossInk '+kind+'">'+icon(kind)+title+'</span>';
const outcome=g=>g.winner===null?'Round stopped':roles[g.winner]+' wins';
const ids=people=>people.map(p=>p.id);
const tag=n=>'data-id="'+n+'"';
const bySeat=(people,seats)=>'<div class="crossSeats">'+seats.map((id,n)=>
  '<label>'+ink(roles[n],glyphs[n])+'<select data-cross-seat="'+n+'">'+
  [...people,{id:null,name:'Computer'}].map(p=>'<option value="'+(p.id||'')+'" '+(id===p.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+
  '</select></label>').join('')+'</div>';
const trail=events=>events.slice(-6).reverse().map(e=>'<div class="runLogRow"><time>'+clock(e.at-readyTime)+'</time>'+
  icon(({mark:'check',pass:'pass',place:'grid',finish:'finish'})[e.kind]||e.kind)+esc(e.text)+'</div>').join('');
const px=i=>(i%W+.5)*20,pz=i=>(Math.floor(i/W)+.5)*20;

export class CrossingUI{
  constructor(ui){
    this.ui=ui;this.pace='normal';this.seats=['director',null];this.tool='ice';
  }
  get g(){return this.ui.state.game}
  get active(){return this.g?.mode==='crossing'}
  get role(){return this.active?roleOf(this.g,this.ui.id):-1}
  get scene(){return this.ui.scene}
  resetSeats(){
    const people=this.ui.state.people;
    const other=people.find(p=>p.id!==this.ui.id)?.id||null;
    this.seats=this.preferred===2?[other,people.filter(p=>!p.host)[1]?.id||null]:
      this.preferred===1?[other,this.ui.id]:[this.ui.id,other];
  }
  open(reset=false){
    const {host,online,editor,state}=this.ui,{city,people}=state;
    if(reset)this.resetSeats();
    this.seats=seatsFor(ids(people),this.seats);
    this.revision=state.rev;
    const course=courseFor(city),issue=crossingIssue(city,course);
    const prepared=city.defences?.length||0;
    const role=this.seats.indexOf(this.ui.id),side=role<0?2:role;
    const choose=online?bySeat(people,this.seats)+'<small>'+(people.length<2?'Invite a friend or start with the computer.':'Everyone else can watch.')+'</small>':
      '<div class="sideChoice">'+['Run','Defend','Watch'].map((title,n)=>button('runRole',title,glyphs[n],['lion','orchid','watch'][n],
        tag(n)+' aria-pressed="'+(side===n)+'"')).join('')+'</div>';
    const setup=host?choose+
      '<div class="label">Timer<div class="seg pace">'+Object.entries(paces).map(([id,opt],i)=>
        button('runPace','<span>'+opt.name+'</span>'+(issue?'':'<b>'+clock(routeBudget(city.cells,course,id,prepared).seconds*1000)+'</b>'),'','',
          tag(i)+' aria-pressed="'+(this.pace===id)+'"')).join('')+'</div></div>':
      '<p>The director chooses the runner and defender. You can watch from the table or follow the runner.</p>';
    const help='<p class="crossRules">'+ink('Runner','runner')+' Reach two checkpoints and the exit. Use two passes to skip delays.</p>'+
      '<p class="crossRules">'+ink('Defender','shield')+' Place temporary tiles on streets. Win if time runs out.</p>';
    const actions=online?button('inviteRun','Invite','invite')+button('playRun','Start round','play','primary'):
      button('playRun',role<0?'Watch AI':'Play vs AI',role<0?'follow':'play')+button('inviteRun','Invite a friend','invite','primary');
    this.ui.show('crossing','Crossing',
      '<div class="matchSetup crossSetup"><section><div class="miniTerrain">'+diagram(city,course,-1,true)+'</div>'+
      '<div class="between"><b>'+esc(city.name)+'</b>'+(editor?button('editRun','Set course','edit','link'):'')+'</div>'+
      (issue?'<p class="note warn">'+issue+'</p>':'<div class="courseKey"><span>S · Start</span><span>A B C · Pick two</span><span>E · Exit</span></div>')+
      (prepared?'<div class="between planKey"><span>'+city.defences.map(p=>ink(effects[p.kind].name,p.kind)).join(' ')+'</span>'+
        '<b title="Extra time for the runner">+'+prepared*builtTime+'s</b>'+(editor?button('defendCity','Edit','edit','link','aria-label="Edit defences"'):'')+'</div>':
        editor?button('defendCity','Prepare defences','shield','link'):'')+
      '</section><section>'+setup+help+'</section></div>'+
      '<div class="row playRow">'+(host&&!issue?actions:button('dismiss',host?'Keep building':'Back to town','city','primary'))+'</div>');
  }
  edit(reset=true){
    const {city,rev}=this.ui.state;
    if(reset){this.layout=courseFor(city).slice();this.point=0;this.revision=rev}
    editCourse(this.ui,this.layout,this.point,crossingIssue(city,this.layout),true,()=>this.edit(false));
  }
  reassign(reset=true){
    const {people}=this.ui.state;
    if(reset)this.seats=seatsFor(ids(people),this.g.seats);
    this.ui.show('runSeats','Change roles',bySeat(people,this.seats)+
      '<p>Choose a player or computer for each role. The clock, runner and tiles stay where they are.</p>'+
      button('applyRunSeats','Apply changes','check','primary'));
  }
  change(el){
    if(el.dataset.crossSeat===undefined)return false;
    const n=Number(el.dataset.crossSeat),id=el.value||null;
    if(id&&this.seats[1-n]===id)this.seats[1-n]=this.seats[n];
    this.seats[n]=id;
    if(this.active)this.reassign(false);else this.open();
    return true;
  }
  explain(){
    this.ui.show('runHelp','How to play Crossing',
      '<p>'+ink('Runner','runner')+' Tap a street or choose A, B or C. Visit any two, then select Exit. Change your route at any time. In Follow, drag to look and use the stick or arrow keys to move.</p>'+
      '<p>Use a <b>Pass</b> to clear a delay now, or save one for the next tile by arming it. Tap again to cancel. You get two per round.</p>'+
      '<p>'+ink('Defender','shield')+' Choose a tile and tap a dotted street. Keep the runner from reaching the exit before time runs out. You start with two charges and regain one every six seconds.</p>'+
      '<div class="crossFacts">'+kinds.map(k=>'<div>'+ink(effects[k].name,k)+'<p>'+effects[k].tip+'</p></div>').join('')+'</div>'+
      '<p>One live gate at a time. Freeze and Slow expire after 12 seconds. The start, checkpoints, exit and current step stay clear.</p>'+
      '<p>In the builder, Defence lets you prepare one of each tile on roads or bridges. Prepared tiles wait for the runner. Each adds '+builtTime+' seconds to the round and resets on replay.</p>'+
      '<small>Keyboard · A B C and E choose destinations · Space uses a pass · 1–3 choose tiles · F toggles Follow</small>'+
      button('dismiss','Got it','check','primary'));
  }
  summary(){
    const g=this.g,{host,state}=this.ui;
    const elapsed=clock(g.ms-readyTime),left=clock(g.duration-Math.max(g.ms,readyTime));
    const desc=g.winner===null?'Stopped by the director.':g.winner===0?'Reached the exit with '+left+' left.':
      done(g)?'Time ran out before the exit.':'Time ran out before both checkpoints.';
    this.ui.show('summary',outcome(g),'<div class="between"><b>'+esc(state.city.name)+'</b><small>'+elapsed+' played</small></div>'+
      '<p>'+desc+'</p><div class="runNames">'+rolesText(state.people,g.seats)+'</div>'+
      '<div class="result runResult"><span><small>Checkpoints</small><b>'+g.marks.length+'/2</b></span>'+
      '<span><small>Passes used</small><b>'+g.skips+'</b></span><span><small>Tiles placed</small><b>'+g.used+'</b></span>'+
      '<span><small>Delays caused</small><b>'+g.hits+'</b></span></div>'+
      '<details><summary>Last events</summary>'+trail(g.events)+'</details>'+
      (host?'<div class="row">'+button('edit','Edit town','hammer')+button('switchRun','Switch roles','swap')+'</div>'+
        button('againRun','Play again','play','primary'):'<p>The director can start another round.</p>'));
  }
  onChange(old,prev,changed){
    const {state,host,sheet}=this.ui,g=this.g;
    const users=ids(prev.people).join()!==ids(state.people).join();
    if(!this.active){
      if(old?.mode==='crossing')this.clear();
      if(sheet==='crossing'&&(changed||users))this.open(users);
      if(sheet==='runCourse'&&this.revision!==state.rev){
        this.open();this.ui.warn('The town changed. Check the course before continuing.');
      }
      return;
    }
    const fresh=old?.mode!=='crossing'||old.round!==g.round;
    if(fresh){
      if(sheet&&sheet!=='summary')this.ui.hide();
      this.build();
    }else if(g.phase==='live'){
      if(g.marks.length!==old.marks.length)cue('done');
      else if(g.skips!==old.skips)cue('sent');
      else if(g.hits!==old.hits)cue('clear');
      else if(g.used!==old.used)cue('build');
      else if(g.started!==old.started)cue('sent');
    }
    if(sheet==='runSeats'&&(g.phase!=='paused'||!host))this.ui.hide();
    else if(sheet==='runSeats'&&users)this.reassign();
    if(g.phase==='paused'&&old?.phase==='live'&&g.seats.some(id=>id&&!state.people.some(p=>p.id===id)))
      this.ui.say(host?'Player disconnected. Wait or change roles.':'Player disconnected. Round paused.');
    this.render();
  }
  clear(){
    this.key='';this.labels=null;this.driveInput=null;this.returnToSetup=false;
    document.body.classList.remove('crossGame','flagGame','riding');
    for(const id of ['squad','matchPins','matchHUD','pocket']){
      $(id).hidden=true;$(id).replaceChildren();
    }
    $('squad').className='';$('squad').setAttribute('aria-label','Attack and Defend controls');
    $('street').innerHTML=icon('street')+'<span>Street</span>';
    $('street').setAttribute('aria-label','Street view');$('street').title='Street view';
    $('stick').setAttribute('aria-label','Drag to walk');
    $('map').setAttribute('aria-label','City table. Drag to rotate, pinch or scroll to zoom. Select a building then tap a plot.');
  }
  build(){
    this.key='';this.driveInput=null;this.tool='ice';this.padsKey=null;this.bounds=null;
    document.body.classList.add('flagGame','crossGame');
    for(const id of ['matchPins','matchHUD','squad'])$(id).hidden=false;
    $('squad').setAttribute('aria-label','Crossing controls');
    $('street').innerHTML=icon('follow')+'<span>Follow</span>';
    $('street').title='Follow the runner';$('street').setAttribute('aria-label','Follow the runner');
    $('stick').setAttribute('aria-label','Move the runner');
    $('matchHUD').innerHTML='<div class="crossTop"><time id="runClock"></time><span id="runProgress"></span>'+
      '<span id="runTarget"></span></div><div class="timeLine"><i id="runTimeLeft"></i></div>';
    const pins=$('matchPins');
    pins.innerHTML='<svg class="unitRoutes" aria-hidden="true"><path class="routeShadow"/><path class="routeLine"/><path id="streetDots"/>'+
      '<circle class="stopDot" r="4"/>'+[1,2,3,4].map(()=>'<path class="runLeader"/>').join('')+'</svg>'+
      '<div id="runSpot">'+icon('runner')+'</div><div id="pads"></div>'+
      [1,2,3,4].map(n=>button('runMark',n===4?icon('finish'):markers[n],'','runMarker',tag(n)+' aria-label="'+
        (n===4?'Exit':'Checkpoint '+markers[n])+' at '+address(this.g.course[n])+'"')).join('');
    const pocket=$('pocket');
    pocket.innerHTML=diagram(this.ui.state.city,this.g.course,-1,true,false).replace('</svg>',
      '<path stroke="#ffbc79" stroke-width="6" opacity=".89" fill="none" id="miniRunPath"/>'+
      '<g id="miniRunPads"/><path id="miniRunner" d="M0 -22 16 15 0 9 -16 15Z" fill="#ff993f" stroke="#081c22" stroke-width="4" stroke-linejoin="round"/></svg>');
    this.labels={markers:[...pins.querySelectorAll('.runMarker')],lines:[...pins.querySelectorAll('.runLeader')],
      shadow:pins.querySelector('.routeShadow'),path:pins.querySelector('.routeLine'),stop:pins.querySelector('.stopDot')};
    this.resizePocket(false);
  }
  render(){
    const g=this.g,{people}=this.ui.state,role=this.role,host=this.ui.host;
    const key=[role,g.phase,g.seats.join(),ids(people).join()].join('/');
    const end=g.phase==='ended',paused=g.phase==='paused';
    if(key!==this.key){
      this.key=key;
      const n=role<0?2:role;
      const actions=end?button('debrief','Result','flag','primary'):host?
        mini(paused?'resume':'pause',paused?'play':'pause',paused?'Resume':'Pause')+
        (paused&&this.ui.online?mini('rolesRun','people','Change roles'):'')+
        mini('end','end','End round'):'';
      const moves='<div class="runMoves">'+[1,2,3,4].map(i=>button('runMark',i===4?'Exit':markers[i],'','moveTo',tag(i))).join('')+
        button('passRun','<span>Pass</span><b id="passCount"></b>','pass','usePass','id="passRun"')+'</div>';
      const tiles='<div class="runTiles">'+kinds.map((k,i)=>button('runTile','<span>'+effects[k].name+'</span><small>'+
        ['6.5s','3.5s','3 steps'][i]+'</small>',k,'tileButton '+k,tag(i)+' title="'+effects[k].tip+'"')).join('')+'</div>';
      const warning=paused&&g.seats.some(id=>id&&!people.some(p=>p.id===id));
      const panel=$('squad');panel.className=['runner','shield','watch'][n];
      panel.innerHTML='<div class="runHeader"><h2>'+icon(glyphs[n])+roles[n]+'</h2>'+
        '<span id="inventory"></span><div class="matchAdmin">'+mini('howRun','help','How to play')+actions+'</div></div>'+
        '<div class="objective">'+labels[n]+'</div>'+
        '<div id="runHint" role="status"></div>'+
        (end||n===2?'':n?tiles:moves)+
        (warning?'<div class="offlineHint">Waiting for a player. '+(host?'Change roles to continue.':'')+'</div>':'')+
        '<div class="runDetail"><p id="runTip"></p><div class="runNames">'+rolesText(people,g.seats)+'</div>'+
        '<h3>Round log</h3><div id="crossEvents"></div></div>';
      this.shortcuts=[...panel.querySelectorAll('.moveTo')];
      this.buttons=[...panel.querySelectorAll('.tileButton')];
      $('map').setAttribute('aria-label',labels[n]+' Drag to rotate. Scroll or pinch to zoom.');
      this.view();
    }
    const pads=g.pads.map(p=>p.at+'/'+p.i).join();
    if(this.padsKey!==pads){
      this.padsKey=pads;
      $('pads').innerHTML=g.pads.map(p=>'<span class="crossPad '+p.kind+(p.built&&p.at===0?' prepared':'')+'" title="'+effects[p.kind].name+' · '+address(p.i)+'">'+icon(p.kind)+'</span>').join('');
      this.labels.pads=[...$('pads').children];
      $('miniRunPads').innerHTML=g.pads.map(p=>'<rect x="'+(px(p.i)-9)+'" y="'+(pz(p.i)-9)+'" width="18" height="18" rx="4" stroke="#132129" stroke-width="4" fill="'+effects[p.kind].colour+'"/>').join('');
    }
    const events=$('crossEvents'),log=trail(g.events);
    if(events.dataset.log!==log){
      events.dataset.log=log;events.innerHTML=log||'<p>Waiting for the first move.</p>';
    }
    for(const [index,b] of this.labels.markers.entries()){
      const n=index+1,got=g.marks.includes(n),exit=n===4,opened=exit&&done(g);
      b.classList.toggle('runGot',got);b.classList.toggle('readyExit',opened);
      b.classList.toggle('runSpare',done(g)&&!exit&&!got);
      b.classList.toggle('runTo',g.route.length>1&&target(g)===g.course[n]);
      b.disabled=role!==0||g.phase!=='live';
      const shortcut=this.shortcuts[index];
      if(shortcut){
        shortcut.disabled=g.phase!=='live'||exit&&!done(g);
        shortcut.classList.toggle('runGot',got);shortcut.classList.toggle('readyExit',opened);
        active(shortcut,g.route.length>1&&target(g)===g.course[n]);
      }
    }
    if($('passRun')){
      active($('passRun'),g.armed);
      $('passRun').disabled=g.phase!=='live'||!g.passes;
      set('passCount',String(g.passes));
    }
    for(const [n,b] of this.buttons.entries()){
      active(b,kinds[n]===this.tool);b.disabled=g.phase!=='live';
    }
    this.scene.dirty=true;
    this.panel(this.ui.time());
  }
  panel(t){
    if(!this.active||!this.labels||!this.key)return;
    const g=this.g,role=this.role,remaining=g.duration-Math.max(readyTime,t);
    const ready=t<readyTime,live=g.phase==='live',end=g.phase==='ended';
    const p=runnerAt(g,t),wait=readyIn(g,t);
    const to=target(g),label=markers[g.course.indexOf(to)]||address(to);
    const delay=g.wait?effects[g.wait.kind].name+' · '+num(g.wait.until-t):
      g.slow?'Slow · '+g.slow+(g.slow===1?' step':' steps'):'';
    set('runClock',end?'End':!live?'Paused':ready?'Go in '+Math.ceil((readyTime-t)/1000):clock(remaining));
    $('runClock').classList.toggle('lastSeconds',remaining<=10000);
    set('runProgress',g.marks.length+' / 2');
    const recent=g.events.at(-1);
    const feedback=live&&role!==0?(g.wait?.kind||(g.slow?'slow':
      recent?.kind==='pass'&&t-recent.at<1550?'pass':'')):'';
    const message=feedback==='pass'?'Pass used':feedback?delay:'';
    set('runTarget',end?g.winner===null?'Stopped':roles[g.winner]:message||(done(g)?'Exit open':'Checkpoints'));
    if($('runTarget').dataset.effect!==feedback)$('runTarget').dataset.effect=feedback;
    $('runTarget').classList.toggle('open',done(g));
    $('runTimeLeft').style.transform='scaleX('+remaining/(g.duration-readyTime)+')';
    let hint='',inventory='',detail='';
    if(role===0){
      hint=delay?delay+(g.passes?' · Use Pass':''):g.armed?'Pass ready · Tap to cancel':
        p.going?'Moving to '+label+' · '+address(p.here):ready&&g.route.length>1?'Ready for '+label:
        done(g)?'Exit open · Tap Exit':g.marks.length?'Pick one more checkpoint':
        g.moves?'Choose A, B or C':'Choose A, B or C to start';
      inventory=g.armed?'Armed':address(p.here);
      detail='Tap a street to change course. Use a pass during a delay, or arm one for the next tile.';
    }else if(role===1){
      const charge=charges(g,t);
      inventory=charge+' / '+capacity;
      const gate=this.tool==='gate'&&liveGate(g);
      hint=this.scene.walk?'Return to Table to place tiles':wait>0?'Ready in '+num(wait):
        gate?'Gate active · Pick another tile':'Tap a dotted street to place '+effects[this.tool].name;
      detail=effects[this.tool].tip+' One charge returns every '+refill/1000+'s.';
      if(delay)detail+=' Runner · '+delay+'.';
    }else{
      inventory=address(p.here);hint=delay||labels[2];
      detail='The runner needs two checkpoints and the exit before time runs out.';
    }
    set('runHint',live?hint:end?outcome(g):'Round paused');
    $('runHint').classList.toggle('runDelay',live&&!!delay&&role===0);
    set('inventory',end?'':inventory);set('runTip',detail);
    for(const [n,b] of this.labels.pads.entries()){
      const item=g.pads[n];
      b.style.setProperty('--left',item.built&&item.at===0?'360deg':clamp((item.until-t)/effects[item.kind].life,0,1)*360+'deg');
    }
  }
  resizePocket(on){
    const map=$('pocket');map.setAttribute('aria-expanded',String(on));
    const title=on?'Shrink live map':'Enlarge live map';
    map.setAttribute('aria-label',title);map.title=title;
  }
  view(){
    this.driveInput=null;this.bounds=null;
    if(!this.active)return;
    const on=this.scene.followId>=0;
    $('pocket').hidden=!on;
    $('stick').hidden=!on||this.role!==0||this.g.phase!=='live';
    document.body.classList.toggle('riding',on);
  }
  follow(){
    if(!this.active)return;
    if(this.scene.followId>=0)this.scene.street(false);else this.scene.follow(0);
  }
  draw(t,cameraMoved=true){
    if(!this.active||!this.labels)return;
    const s=this.scene,g=this.g,l=this.labels,p=runnerAt(g,t);
    const route=g.route.slice(p.k+1);
    if(s.walk){
      const x=(p.x+W*.5)*20,y=(p.z+H*.5)*20;
      $('miniRunner').setAttribute('transform','translate('+x+' '+y+') rotate('+(180-(s.followYaw||0)*180/Math.PI)+')');
      $('miniRunPath').setAttribute('d','M'+x+' '+y+route.map(i=>'L'+px(i)+' '+pz(i)).join(''));
      return;
    }
    if(this.bounds?.width!==s.w||this.bounds?.height!==s.h||this.bounds?.grid!==s.overhead){
      const {left,top}=$('field').getBoundingClientRect();
      const boxes=['matchHUD','camera','view'].map(id=>$(id).getBoundingClientRect()).filter(b=>b.width)
        .map(b=>[b.left-left-4,b.top-top-4,b.right-left+4,b.bottom-top+4]);
      this.bounds={width:s.w,height:s.h,grid:s.overhead,boxes};
    }
    const position=(el,x,y)=>{
      el.hidden=x<0||x>s.w||y<0||y>s.h;
      if(!el.hidden)el.style.transform='translate3d('+x.toFixed(1)+'px,'+y.toFixed(1)+'px,0)';
    };
    const point=(x,y)=>x.toFixed(1)+' '+y.toFixed(1);
    if(cameraMoved||!l.roads){
      l.roads=[];
      for(const i of g.streets)l.roads[i]=s.project(i,DECK+.017);
    }
    const tile=i=>l.roads[i];
    const [x,y]=s.screen({x:p.x,y:DECK+.021,z:p.z});
    position($('runSpot'),x,y);
    $('runSpot').classList.toggle('protected',g.armed);
    const path=route.length?'M'+point(x,y)+route.map(i=>'L'+point(...tile(i))).join(''):'';
    l.path.setAttribute('d',path);l.shadow.setAttribute('d',path);
    // Only the runner and its route move continuously. Refresh the board
    // when the camera or state changes and the dots at each step boundary.
    if(!cameraMoved&&l.here===p.here&&l.next===p.next)return;
    l.here=p.here;l.next=p.next;
    l.stop.style.display=path?'':'none';
    if(path){
      const [a,b]=tile(target(g));l.stop.setAttribute('cx',a);l.stop.setAttribute('cy',b);
    }
    for(const [n,item] of g.pads.entries())position(l.pads[n],...tile(item.i));
    // Draw on the road centres so the defender never needs to infer which
    // road an icon above a roof refers to. The dots do not eat drag events.
    const show=this.role===1&&g.phase==='live';
    const dots=show?g.streets.filter(i=>i!==p.here&&i!==p.next&&!g.course.includes(i)&&!g.pads.some(a=>a.i===i))
      .map(i=>'M'+point(...tile(i))+'h.01').join(''):'';
    $('streetDots').setAttribute('d',dots);
    if(!cameraMoved)return;
    const size=s.w<610||s.h<420?15:19,placed=[];
    for(const [n,b] of l.markers.entries()){
      const [a,h]=tile(g.course[n+1]),line=l.lines[n];
      if(a<0||a>s.w||h<0||h>s.h){b.hidden=true;line.setAttribute('d','');continue}
      let u=a,v=h-size-9;
      // Prefer the nearest gap off the streets. Keep the same label positions
      // for both players even as the runner moves and new tiles appear.
      const free=(x,y)=>x>=size+2&&x<=s.w-size-2&&y>=size+2&&y<=s.h-size-2&&
        !this.bounds.boxes.some(([l,t,r,d])=>x+size>l&&x-size<r&&y+size>t&&y-size<d)&&
        !placed.some(([ox,oy])=>Math.abs(ox-x)<2*size+3&&Math.abs(oy-y)<2*size+3);
      const onRoad=(x,y)=>l.roads.some(([rx,ry])=>Math.abs(rx-x)<size+7&&Math.abs(ry-y)<size+7);
      let fallback;
      seek: for(let dist=size+9;dist<=118;dist+=size){
        for(const off of [0,2,-2,4,1,-1,3,-3]){
          const j=a+Math.sin(off*Math.PI/4)*dist,k=h-Math.cos(off*Math.PI/4)*dist;
          if(!free(j,k))continue;
          if(!onRoad(j,k)){u=j;v=k;break seek}
          if(!fallback){fallback=true;u=j;v=k}
        }
      }
      placed.push([u,v]);position(b,u,v);
      line.setAttribute('d','M'+point(a,h)+'L'+point(u,v));
    }
  }
  order(i,quiet=false){
    if(!this.active||!valid(i)||this.g.phase!=='live')return;
    const g=this.g,t=this.ui.time(),role=this.role;
    if(role<0){this.scene.centre(i);return}
    if(role===1){
      const issue=spotIssue(g,i,this.tool,t);
      if(issue)return this.ui.say(issue);
      this.ui.send({type:'tile',kind:this.tool,i,round:g.round});return;
    }
    if(!g.streets.includes(i))return this.ui.say('Choose a connected street or a checkpoint.');
    if(target(g)===i)return;
    if(i===g.course[4]&&!done(g)&&!quiet)this.ui.say('Collect two checkpoints to open the exit.');
    this.ui.send({type:'runTo',i,round:g.round});
    if(!quiet)cue('sent');
  }
  drive(u,v,yaw){
    if(this.role!==0||this.g.phase!=='live'||this.ui.sheet||Math.hypot(u,v)<.36){
      this.driveInput=null;return;
    }
    const t=this.ui.time(),g=this.g,angle=Math.atan2(u,v);
    let input=this.driveInput;
    if(!input||Math.cos(input.angle-angle)<.77){
      const dir=Math.round((yaw-angle)/(Math.PI/2));
      this.driveInput=input={dx:Math.round(Math.sin(dir*Math.PI/2)),dz:Math.round(Math.cos(dir*Math.PI/2)),angle};
    }
    if(input.stop||t<(input.after||0)||g.wait?.kind==='ice')return;
    const p=runnerAt(g,t),from=p.going?p.next:p.here;
    if(input.sent!==undefined&&input.sent!==p.here){
      if(g.wait||!p.going||p.next!==input.sent||t<g.depart+(p.k+1)*g.step-75)return;
    }
    const next=cell(xOf(from)+input.dx,zOf(from)+input.dz);
    if(!g.streets.includes(next)){
      input.stop=true;this.ui.say('No street there · Try another direction');return;
    }
    input.sent=next;input.after=t+285;
    this.order(next,true);
  }
  button(cmd,id){
    const {host,hide,send,state,sheet}=this.ui,g=this.g;
    if(sheet==='runCourse'){
      if(cmd==='chooseMarker'){this.point=id;this.edit(false);return true}
      if(cmd==='autoFlags'){this.layout=autoCourse(state.city.cells);this.edit(false);return true}
      if(cmd==='saveFlags'){
        hide();const auto=autoCourse(state.city.cells);
        send({type:'crossingCourse',rev:this.revision,course:auto.join()===this.layout.join()?null:this.layout});
        this.open();return true;
      }
    }
    switch(cmd){
      case 'crossing':this.open(true);break;
      case 'editRun':this.edit();break;
      case 'runRole':this.preferred=id;this.open(true);break;
      case 'runPace':this.pace=Object.keys(paces)[id];this.open();break;
      case 'inviteRun':this.returnToSetup=true;this.ui.room();break;
      case 'rolesRun':this.reassign();break;
      case 'applyRunSeats':hide();send({type:'runSeats',round:g.round,seats:this.seats});break;
      case 'playRun':case 'againRun':case 'switchRun':{
        if(!host)return true;
        const again=cmd!=='playRun';
        const seats=again?seatsFor(ids(state.people),g.seats):this.seats;
        hide();send({type:'start',mode:'crossing',seats:cmd==='switchRun'?seats.reverse():seats,
          rev:again?state.rev:this.revision,pace:again?g.pace:this.pace});break;
      }
      case 'runMark':this.order(g.course[id]);break;
      case 'runTile':
        this.tool=kinds[id];
        if(this.scene.walk)this.scene.street(false);
        this.render();break;
      case 'passRun':
        if(this.role===0&&g.phase==='live'&&g.passes)send({type:'pass',round:g.round});
        break;
      case 'howRun':this.explain();break;
      case 'mapSize':if(!this.active)return false;this.resizePocket($('pocket').getAttribute('aria-expanded')!=='true');break;
      default:return false;
    }
    return true;
  }
  keyboard(e){
    if(!this.active||e.altKey||e.ctrlKey||e.metaKey)return false;
    const mark=['KeyA','KeyB','KeyC','KeyE'].indexOf(e.code);
    const tile=['Digit1','Digit2','Digit3'].indexOf(e.code);
    if(e.repeat)return false;
    if(e.code==='KeyF')this.follow();
    else if(this.role===0&&mark>=0&&!(this.scene.walk&&e.code==='KeyA'))this.order(this.g.course[mark+1]);
    else if(this.role===0&&e.code==='Space'&&!e.target.closest('button'))this.button('passRun');
    else if(this.role===1&&tile>=0)this.button('runTile',tile);
    else return false;
    return true;
  }
}
