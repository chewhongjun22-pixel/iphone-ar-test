import {STEP,LAST,CAP,POWER,hands,names,padNames,bots,cards,wave,waves,denied,highlights,teamName,laneName,maxLights,withoutKeepers,compareDocks,suggestDock} from './game.js';
import {isShow,docks,dockName,tools,brief,gustAt,nextGust,showWaves,placementError} from './festival.js';
import {el,txt,show,tag,label,teamBadge} from './ui.js';
import {drawCard} from './art.js';

export function stamp(tick){
  const s=Math.max(0,Math.floor(tick*STEP/1000));
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
const precise=tick=>stamp(tick)+'.'+Math.floor(tick*STEP%1000/100);
const who=(s,id)=>s.players.find(p=>p.id===id)?.name||(id==='cpu0'?bots[0]:id==='cpu1'?bots[1]:'');
const location=(g,e)=>e.lane<0?'':isShow(g)&&e.pad!==undefined?dockName(e.pad):laneName(g,e.lane);
export function describeEvent(s,e){
  return [who(s,e.actor),e.text,location(s.game,e),e.pad!==undefined&&!isShow(s.game)?padNames[e.pad]:'']
    .filter(Boolean).join(' · ');
}
function forecast(t,weather){
  const next=nextGust(t,weather);
  return gustAt(t,weather)?'Wind ×2':next?'Gust '+Math.ceil((next[0]-t)/10)+'s':t>=LAST?'Last run':'Finale';
}
const unit=(node,amount)=>{
  const width=amount*100/CAP+'%';
  const bar=node.querySelector('.meter i');
  if(bar.style.width!==width)bar.style.width=width;
  txt(node.querySelector('b'),Math.floor(amount/100));
};
export function scoreboard(g,playing,reviewing,results){
  const show=isShow(g);
  txt('flipped',show?g.score.landed:g.score.claimed);
  txt('held',show?g.lanes[0].hp:3-g.score.claimed);
  txt('clock',stamp(results||reviewing?g.tick:Math.ceil((LAST-g.tick)/10)*10));
  txt('wave',reviewing?'Replay':results?'Round time':show?forecast(g.tick,g.lanes[0].gusts):playing&&g.tick>=LAST?'Final rush':'Wave '+(wave(g.tick)+1)+' / 3');
  el('wave').classList.toggle('gust',show&&!results&&gustAt(g.tick,g.lanes[0].gusts));
  const frac=Math.min(100,g.tick*100/LAST);
  el('elapsed').firstElementChild.style.width=frac+'%';
}
export function teamList(s,g,id,reviewing=false){
  const active=s.phase==='playing'||reviewing;
  const final=!reviewing&&s.phase==='results';
  const lobby=s.phase==='lobby';
  const list=[];
  for(const side of [0,1]){
    for(const p of s.players.filter(v=>v.team===side)){
      const value=g.stats[p.id]?.points||0;
      const presence=!p.online?(p.until?'Rejoining':'Left'):p.ready?'Ready':'Choosing';
      const activity=isShow(g)?value+(side?' saved':' dimmed'):p.focus<0?'Watching':names[p.focus];
      list.push([p.team,p.name,p.id===id,final||reviewing?value+' pts':active&&p.online?activity:presence,!p.online?'away':lobby&&p.ready?'ok':'',
      !id&&!final&&!reviewing&&p.online&&p.view?p.id:null]);
    }
    if(s.auto[side]||lobby&&s.players.length===1&&s.players[0].team!==side||
        (active||final)&&g.stats['cpu'+side]){
      list.push([side,bots[side]+' · CPU',false,final||reviewing?(g.stats['cpu'+side]?.points||0)+' pts':lobby?'Ready':s.auto[side]?'Playing':'Standby','']);
    }
  }
  const target=el('roster'),key=s.map+JSON.stringify(list);
  txt('legend',final||reviewing||active&&isShow(g)?'Scored / saved':active?'Selected beacon':s.players.length+' of 5 players');
  if(target.dataset.rows===key)return;
  target.dataset.rows=key;
  target.replaceChildren(...list.map(([side,name,me,status,cls,view])=>{
    const row=tag('li'),role=teamBadge(side);
    role.setAttribute('aria-label',teamName(g,side));role.title=teamName(g,side);
    row.append(role,tag('b',name+(me?' (you)':''),me?'me':''),tag('span',status,cls));
    if(view){
      const btn=tag('button','Follow','follow');
      btn.dataset.id=view;btn.setAttribute('aria-label','Follow '+name+' in first person');
      btn.setAttribute('aria-pressed',String(target.dataset.following===view));row.append(btn);
    }
    return row;
  }));
}
export function lobby(s,me,host){
  const empty=!s.players.length;
  txt('count',empty?'0 / 5':'Teams · '+s.players.length+'/5');
  el('crewToggle').disabled=empty;
  txt('waitingTitle',me?teamName(s.game,me.team)+(isShow(s.game)?'':' team'):empty?'Invite players':'Ready check');
  show('showBrief',isShow(s.game));
  if(isShow(s.game))txt('showBrief',me?brief[me.team]:'Last Light · A squall rolls over Marina Bay. Can the Keepers keep the festival lit?');
  show('quick',empty);
  show('demo',empty&&host);
  show('switch',!!me);
  show('checks',!empty);
  if(empty)return;
  const same=s.players.length>1&&new Set(s.players.map(p=>p.team)).size===1;
  show('ready',!!me);
  show('start',host&&(me?.ready||!me));
  el('start').disabled=!s.canStart;
  const prompt=s.canStart?host?'All ready. Start the round.':'All ready. Waiting for the host.':
    same?'Both sides need a player. One player can swap sides.':
    s.players.length===1?'Invite friends or play against the CPU.':
    me&&!me.ready?'Ready up to play. Your team shares its charge.':'Waiting for everyone to get ready.';
  txt('instruction',prompt);
  if(me){
    txt('ready',me.ready?'Not ready':'Ready');
    el('ready').classList.toggle('primary',!me.ready);
    el('ready').setAttribute('aria-pressed',String(me.ready));
  }
}
export function showHighlights(s,onJump){
  const target=el('events');
  const key='review/'+s.map+'/'+s.heat+'/'+s.game.tick+'/'+s.game.serial;
  if(target.dataset.event===key)return;
  target.dataset.event=key;
  txt('feedTitle','Round highlights');
  const list=highlights(s.orders,s.game.tick,s.map,s.game.lanes[0].gusts);
  target.replaceChildren(...list.map(e=>{
    const row=tag('li'),button=tag('button'),desc=tag('span');
    const name=who(s,e.actor);
    desc.append(tag('b',location(s.game,e)+' · '+stamp(e.t)),tag('small',name+' · '+e.text));
    button.append(teamBadge(e.team),desc,tag('span','Replay'));
    button.setAttribute('aria-label','Replay '+desc.textContent);
    button.onclick=()=>onJump(e);
    row.append(button);
    return row;
  }));
  if(!list.length)target.append(tag('li',isShow(s.game)?'No arrivals or saves.':'No units reached a beacon or tower.'));
}
export function feed(s,g){
  txt('feedTitle','Match log');
  const target=el('events'),first=g.events[0];
  const key=JSON.stringify([s.map,s.heat,first?.id,first?.text,first?.actor,first?.pad]);
  if(target.dataset.event===key)return;
  target.dataset.event=key;
  const log=[];
  for(const event of g.events){
    const previous=log.at(-1);
    if(previous&&event.key==='hit'&&previous.lane===event.lane&&previous.text===event.text&&
        previous.actor===event.actor&&previous.t-event.t<18)previous.count++;
    else log.push({...event,count:1});
  }
  target.replaceChildren(...log.slice(0,7).map(event=>{
    const row=tag('li'),line=tag('span'),speaker=who(s,event.actor);
    if(event.team!==-1)row.append(teamBadge(event.team));
    if(speaker)line.append(tag('b',speaker+' '));
    const text=speaker&&event.key!=='hit'&&event.key!=='catch'&&event.key!=='save'?
      event.text[0].toLowerCase()+event.text.slice(1):event.text;
    if(speaker&&text===event.text)line.firstChild.append('· ');
    line.append(text+(event.count>1?' × '+event.count:'')+(event.lane>=0?' · '+location(g,event):''));
    if(event.pad!==undefined&&!isShow(g))line.append(' · '+padNames[event.pad]);
    row.append(line,tag('time',stamp(event.t)));
    return row;
  }));
  if(!first)target.append(tag('li','Waiting for the first play…'));
  txt('ticker',first?[who(s,first.actor),first.text,location(g,first)].filter(Boolean).join(' · '):
    isShow(g)?'Last Light · Keep one festival light on':'Turn two beacons amber or keep two blue');
}
function status(g,focus){
  const lane=g.lanes[focus];
  if(!lane.hp)return isShow(g)?'Dark':'Flipped';
  const parts=[];
  if(lane.stations)lane.stations.forEach((tower,i)=>{
    if(tower)parts.push('P'+(i+1)+' '+cards[tower.card].name+(tower.level===2?' II':''));
  });
  for(const key of ['pulse','prism','shield','frost']){
    const tower=lane[key];
    if(tower)parts.push((lane.stations?'P'+(tower.pad+1)+' ':'')+(key==='shield'?'Shield ×'+tower.left:key==='pulse'?'Pulse L'+tower.level:key==='prism'?'Prism L'+tower.level:'Frozen')+
      ' · '+Math.ceil((tower.until-g.tick)/10)+'s');
  }
  return parts.join('   ');
}
function dockBoard(g){
  const watch=el('dockWatch'),b=g.lanes[0];
  if(!watch.children.length){
    for(const i of docks.keys()){
      const row=tag('li');
      row.append(tag('span',dockName(i)),tag('b'),tag('small'));
      watch.append(row);
    }
  }
  for(const [i,station] of b.stations.entries()){
    const node=watch.children[i],total=g.byPad[i].saved;
    const active=[];
    const time=v=>Math.max(0,Math.ceil((v.until-g.tick)/10))+'s';
    if(station)active.push(cards[station.card].name+(station.level===2?' II':'')+' '+time(station));
    if(b.shield?.pad===i)active.push('Shield ×'+b.shield.left+' '+time(b.shield));
    if(b.frost?.pad===i)active.push('Frost '+time(b.frost));
    const key=active.join(' · ')+'/'+total;
    if(node.dataset.effect===key)continue;
    node.dataset.effect=key;
    node.classList.toggle('occupied',!!active.length);
    txt(node.children[1],active.join(' · ')||'Open');
    txt(node.lastChild,total?total+' saved':'');
  }
}
export function overview(s,g,focus){
  txt('monitor',isShow(g)?showWaves[wave(g.tick)]:g.tick>=LAST?'Final rush':waves[wave(g.tick)]);
  txt('heat',s.demo?'Demo':'Round '+(s.round??s.heat));
  const banks=el('banks').children;
  for(const team of [0,1]){
    unit(banks[team],g.charge[team]);
    const bonus=banks[team].querySelector('small'),value=g.power?.[team]||0;
    const name=team?'Nova':'Crew';
    txt(bonus,'★ '+(value===POWER?name:value+'/'+POWER));
    bonus.classList.toggle('charged',value===POWER);
    bonus.title=name+(value===POWER?' ready':' · '+value+' of '+POWER+' plays');
  }
  const a=g.lanes[focus];
  const air=g.drones.filter(d=>d.lane===focus&&d.start<=g.tick).length;
  show('dockWatch',isShow(g));
  if(isShow(g))dockBoard(g);
  const info=[laneName(g,focus),a.hp?a.hp+'/'+maxLights(g)+' lights':'',air?air+' moving':'',isShow(g)?'':status(g,focus)].filter(Boolean);
  txt('laneInfo',info.join(' · '));
}
export function hand(g,focus,me,pending){
  const side=me.team,role=side?'def':'atk',b=g.lanes[focus];
  const tray=el('controls'),festival=isShow(g);
  if(tray.dataset.side!==String(side)||tray.dataset.mode!==(g.scenario||'reach')){
    tray.dataset.side=side;tray.dataset.mode=g.scenario||'reach';
    el('hand').setAttribute('aria-label',festival?side?'Tap a card, then choose a dock':'Tap a card to launch towards the stage':'Drag to a path or tap to play on the selected beacon');
    txt('mySide',teamName(g,side));
    el('mySide').className='tag '+role;
    tray.querySelector('.energy').className='energy '+role;
    [...el('hand').children].forEach((button,i)=>{
      const id=hands[side][i],card=cards[id];
      drawCard(button.querySelector('canvas'),id);
      txt(button.querySelector('em'),card.power?'★':card.cost);
      button.classList.toggle('power',!!card.power);
      button.title=festival&&side?tools[id].info:card.info;
    });
  }
  txt('focusName',festival?'Last Light':laneName(g,focus));
  unit(tray,g.charge[side]);
  const load=Math.max(0,(g.next[me.id]||0)-g.tick);
  [...el('hand').children].forEach((button,i)=>{
    const id=hands[side][i],c=cards[id],tower=b[c.key];
    const why=festival&&side?placementError(docks.map((_,p)=>denied(g,me.id,side,id,focus,p))):
      denied(g,me.id,side,id,focus);
    const wait=c.wait?Math.max(0,b[c.key+'At']-g.tick):0;
    const power=g.power?.[side]||0;
    const title=c.period&&tower?(tower.level===1?c.name+' +':c.name+' II'):c.name;
    const hint=c.power?(power===POWER?'Free':power+' / '+POWER):
      wait?Math.ceil(wait/10)+'s':c.period&&tower?(tower.level===1?'Up ':'Lv 2 · ')+Math.ceil((tower.until-g.tick)/10)+'s':festival&&side?tools[id].hint:c.hint;
    txt(button.querySelector('b'),title);txt(button.querySelector('span'),hint);
    const blocked=!!(why||pending);
    // A shield on cooldown in one path can still be dragged to another.
    const usable=!pending&&(!why||!festival&&g.lanes.some((_,j)=>!denied(g,me.id,side,id,j)));
    button.classList.toggle('usable',usable);
    button.classList.toggle('charged',!!c.power&&power===POWER);
    const key=[title,hint,blocked,focus,why,festival].join('/');
    if(key!==button.dataset.label){
      button.dataset.label=key;
      button.setAttribute('aria-disabled',String(blocked));
      button.setAttribute('aria-label',title+(festival&&side?', choose dock':' on '+laneName(g,focus))+', '+(c.power?'Team bonus':c.cost+' charge')+', '+hint+(why?'. '+why:''));
    }
    button.querySelector('i').style.width=c.power?power*100/POWER+'%':load?load*10+'%':'0';
  });
  const arriving=g.drones.filter(d=>d.lane===focus&&d.start<=g.tick);
  const urgent=arriving.length?' · '+arriving.length+(side?' incoming':' moving'):'';
  const first=!g.stats[me.id]?.plays;
  const ride=el('field').classList.contains('riding');
  const tryRide=arriving.length&&!document.body.classList.contains('inside');
  const ally=g.events.find(e=>e.team===side&&e.actor!==me.id&&e.key==='play'&&e.t>g.tick-19);
  const teamNote=ally&&el('coach').clientWidth>=260?ally.text+' · '+location(g,ally):'';
  const mine=g.events.find(e=>e.actor===me.id&&e.key==='play'&&e.t>g.tick-14);
  const hint=!b.hp?'Flipped · Choose another beacon':g.tick>=LAST&&side===0?'Final rush…':
    mine?mine.text+' · '+location(g,mine):
    ride?'Drag to orbit · Tap to return':
    first&&festival?side?'Tap a tower, then choose a dock':'Tap a piece to dim the lights':
    first?'Drag a card to a path, or tap to play.':
    festival&&gustAt(g.tick,b.gusts)?'Gust · Moving at double speed':
    g.power?.[side]===POWER?(side?'Nova ready · Burst a group':'Crew ready · Send three free bots'):
    teamNote?'Ally · '+teamNote:
    b.frost?(festival?dockName(b.frost.pad)+' frozen':'Frozen')+' · '+Math.ceil((b.frost.until-g.tick)/10)+'s'+urgent:
    side&&b.shield?'Shield · '+b.shield.left+' left'+urgent:
    side&&arriving.length>1&&!b.prism&&!b.stations?.some(v=>v?.card===4)?'Use Prism against groups':
    side&&festival&&b.stations.filter(Boolean).length<2?'Spread towers across different docks':
    side&&!festival&&g.drones.some(d=>d.lane!==focus&&d.start<=g.tick)?'Check the other paths for incoming units':
    !side&&arriving.some(d=>d.card===2)&&g.charge[0]>=300&&b.boost<=g.tick?'Skiff can speed up Atlas':
    !side&&status(g,focus)?status(g,focus):
    tryRide?'Tap a moving unit to ride along':
    laneName(g,focus)+' · '+b.hp+' lights'+urgent;
  if(!el('coach').hasAttribute('data-hint'))txt('coach',hint);
}
export function compare(s,jump){
  const dialog=el('dockReview'),pick=el('pickMove');
  const schedule=s.game.lanes[0].gusts;
  const choices=[];
  for(const [index,[t,id,card,,pad]] of s.orders.entries()){
    if(cards[card].team!==1)continue;
    choices.unshift(new Option([precise(t),cards[card].name,'P'+(pad+1),who(s,id)||'Keeper'].join(' · '),index));
  }
  if(!choices.length)return;
  pick.replaceChildren(...choices);
  const paint=()=>{
    const index=Number(pick.value);
    const rows=compareDocks(s.orders,index,schedule);
    el('alternatives').replaceChildren(...rows.map(r=>{
      const li=tag('li'),head=tag('div'),name=tag('b',dockName(r.pad));
      if(r.chosen){li.classList.add('played');name.append(tag('small','Played'))}
      const result=r.error?'Unavailable':teamName(s.game,r.winner)+' · '+(r.hp?r.hp+' lit':'dark at '+precise(r.tick));
      head.append(name,tag('span',result,r.error?'':r.winner?'def':'atk'));
      li.append(head);
      if(r.error){
        li.append(tag('small',(r.conflict===index?'':'Later play at '+precise(r.tick)+' · ')+r.error));
      }else{
        const lights=tag('div',null,'petals');
        lights.setAttribute('aria-hidden','true');
        for(let n=0;n<maxLights(s.game);n++)lights.append(tag('i',null,n<r.hp?'on':''));
        li.append(lights);
      }
      return li;
    }));
  };
  let manual=false;
  const choose=()=>{manual=true;txt('dockSuggestion','')};
  pick.onpointerdown=pick.onkeydown=choose;
  pick.onchange=()=>{choose();paint()};
  el('revisit').onclick=()=>{
    const [t,,,lane]=s.orders[Number(pick.value)];
    dialog.close();jump({t,lane});
  };
  paint();txt('dockSuggestion','');dialog.showModal();
  // Keep the picker immediately usable. Do not replace a manual choice
  // or a different round if this search completes after the user acts.
  if(s.game.winner!==0)return;
  const cancelled=()=>manual||!dialog.open||pick.onpointerdown!==choose;
  txt('dockSuggestion','Checking for a winning move…');
  suggestDock(s.orders,schedule,cancelled).then(move=>{
    if(cancelled())return;
    if(!move){txt('dockSuggestion','No single dock change keeps the stage lit.');return}
    pick.value=String(move.index);paint();
    txt('dockSuggestion','Against these launches, '+dockName(move.pad)+' keeps '+move.hp+(move.hp===1?' light':' lights')+' on.');
  }).catch(()=>{if(!cancelled())txt('dockSuggestion','')});
}
let lastRound,description;
function impact(s){
  const g=s.game;
  if(lastRound===g)return description;
  lastRound=g;
  if(!g.score.sent)return description='No storm pieces launched this round.';
  if(!g.byPad.some(p=>p.plays))return description='No effects placed. Try a Shield at the Pier.';
  const bare=withoutKeepers(s.orders,g.lanes[0].gusts);
  const best=g.byPad.reduce((a,b)=>a.saved>=b.saved?a:b);
  const at=best.saved?dockName(g.byPad.indexOf(best))+' saved '+best.saved+(best.saved===1?' light. ':' lights. '):'';
  const delayed=Math.floor((g.tick-bare.tick)/10);
  return description=at+(bare.winner===0?
    g.winner?'Without placements, the same storm wins at '+precise(bare.tick)+'.':
    delayed>0?'The Keepers bought '+delayed+' extra second'+(delayed===1?'':'s')+'.':
    g.tick===bare.tick?'The stage went dark at the same time without placements.':'The Keepers gained less than a second.':
    'Without placements, '+bare.lanes[0].hp+' of '+maxLights(g)+' would stay lit.');
}
export function outcome(s,host,solo){
  const g=s.game,w=g.winner;
  txt('winner',teamName(g,w)+(isShow(g)&&w?' win':' wins'));
  el('winner').className=w?'def':'atk';
  txt('duration',solo?(w===s.players[0].team?'★ ':'')+s.difficulty[0].toUpperCase()+s.difficulty.slice(1)+' CPU':
    isShow(g)?'Last Light':'Wave '+(wave(g.tick)+1)+' / 3');
  const flipped=g.lanes.flatMap((b,i)=>b.hp?[]:[names[i]]);
  txt('why',isShow(g)?w?g.lanes[0].hp+' of '+maxLights(g)+' lights stayed on.':'The stage went dark at '+precise(g.tick)+'.':
    w?g.reason+' through the last flight.':flipped.join(' and ')+' turned amber.');
  show('impact',isShow(g));
  show('compare',isShow(g)&&g.byPad.some(p=>p.plays));
  if(isShow(g))txt('impact',impact(s));
  txt('launched',g.score.sent);
  txt('stopped',g.score.stopped);
  txt('saved',g.score.saved);
  show('again',host);show('swapAgain',host);show('pending',!host);
  label('again',s.demo?'New demo':solo?'Play again':'Rematch');
  label('swapAgain',s.demo?'Return to lobby':solo?'Try '+teamName(g,1-s.players[0].team):'Rematch with sides swapped',s.demo?'back':'swap');
  const best=Object.entries(g.stats).filter(([id])=>{
    const owner=s.players.find(p=>p.id===id);
    return owner?.team===w||id==='cpu'+w;
  }).sort((a,b)=>b[1].points-a[1].points||b[1].flips-a[1].flips)[0];
  show('decisive',!!best?.[1].points);
  if(best){
    const [id,stats]=best;
    const metric=w?'saved':'scored';
    txt('decisive',(s.players[0]?.id==='me'&&id==='me'?'You':who(s,id))+' '+metric+' '+stats.points+(stats.points===1?' point':' points')+' in '+stats.plays+(stats.plays===1?' play.':' plays.'));
  }
}
