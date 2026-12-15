import {HEALTH,STEP,LAST,CAP,POWER,hands,names,padNames,sides,bots,cards,wave,waves,denied,highlights} from './game.js';
import {el,txt,show,tag,label,teamBadge} from './ui.js';
import {drawCard} from './art.js';

export function stamp(tick){
  const s=Math.max(0,Math.floor(tick*STEP/1000));
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
const who=(s,id)=>s.players.find(p=>p.id===id)?.name||(id==='cpu0'?bots[0]:id==='cpu1'?bots[1]:'');
const unit=(node,amount)=>{
  const width=amount*100/CAP+'%';
  const bar=node.querySelector('.meter i');
  if(bar.style.width!==width)bar.style.width=width;
  txt(node.querySelector('b'),Math.floor(amount/100));
};
export function scoreboard(g,playing,reviewing,results){
  txt('flipped',g.score.claimed);
  txt('held',3-g.score.claimed);
  txt('clock',stamp(results?g.tick:Math.ceil((LAST-g.tick)/10)*10));
  txt('wave',reviewing?'Replay':results?'Round time':playing&&g.tick>=LAST?'Final rush':'Wave '+(wave(g.tick)+1)+' / 3');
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
      const activity=p.focus<0?'Watching':names[p.focus];
      list.push([p.team,p.name,p.id===id,final||reviewing?value+' pts':active&&p.online?activity:presence,!p.online?'away':lobby&&p.ready?'ok':'',
      !id&&!final&&!reviewing&&p.online&&p.view?p.id:null]);
    }
    if(s.auto[side]||lobby&&s.players.length===1&&s.players[0].team!==side||
        (active||final)&&g.stats['cpu'+side]){
      list.push([side,bots[side]+' · CPU',false,final||reviewing?(g.stats['cpu'+side]?.points||0)+' pts':lobby?'Ready':s.auto[side]?'Playing':'Standby','']);
    }
  }
  const target=el('roster'),key=JSON.stringify(list);
  txt('legend',final||reviewing?'Scored / saved':active?'Selected beacon':s.players.length+' of 5 players');
  if(target.dataset.rows===key)return;
  target.dataset.rows=key;
  target.replaceChildren(...list.map(([side,name,me,status,cls,view])=>{
    const row=tag('li'),role=teamBadge(side);
    role.setAttribute('aria-label',sides[side]);role.title=sides[side];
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
  txt('waitingTitle',me?sides[me.team]+' team':empty?'Invite players':'Ready check');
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
  const key='review/'+s.heat+'/'+s.game.tick+'/'+s.game.serial;
  if(target.dataset.event===key)return;
  target.dataset.event=key;
  txt('feedTitle','Round highlights');
  const list=highlights(s.orders,s.game.tick);
  target.replaceChildren(...list.map(e=>{
    const row=tag('li'),button=tag('button'),desc=tag('span');
    const name=who(s,e.actor);
    desc.append(tag('b',names[e.lane]+' · '+stamp(e.t)),tag('small',name+' · '+e.text));
    button.append(teamBadge(e.team),desc,tag('span','Replay'));
    button.setAttribute('aria-label','Replay '+desc.textContent);
    button.onclick=()=>onJump(e);
    row.append(button);
    return row;
  }));
  if(!list.length)target.append(tag('li','No units reached a beacon or tower.'));
}
export function feed(s,g){
  txt('feedTitle','Match log');
  const target=el('events'),first=g.events[0];
  const key=JSON.stringify([s.heat,first?.id,first?.text,first?.actor]);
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
    line.append(text+(event.count>1?' × '+event.count:'')+(event.lane>=0?' · '+names[event.lane]:''));
    if(event.pad!==undefined)line.append(' · '+padNames[event.pad]);
    row.append(line,tag('time',stamp(event.t)));
    return row;
  }));
  if(!first)target.append(tag('li','Waiting for the first play…'));
  txt('ticker',first?[who(s,first.actor),first.text,names[first.lane]].filter(Boolean).join(' · '):'Turn two beacons amber or keep two blue');
}
function status(g,focus){
  const lane=g.lanes[focus];
  if(!lane.hp)return 'Flipped';
  const parts=[];
  for(const key of ['pulse','prism','shield','frost']){
    const tower=lane[key];
    if(tower)parts.push((key==='shield'?'Shield ×'+tower.left:key==='pulse'?'Pulse L'+tower.level:key==='prism'?'Prism L'+tower.level:'Frozen')+
      ' · '+Math.ceil((tower.until-g.tick)/10)+'s');
  }
  return parts.join('   ');
}
export function overview(s,g,focus){
  txt('monitor',g.tick>=LAST?'Final rush':waves[wave(g.tick)]);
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
  const info=[names[focus],a.hp?a.hp+'/'+HEALTH+' lights':'',air?air+' moving':'',status(g,focus)].filter(Boolean);
  txt('laneInfo',info.join(' · '));
}
export function hand(g,focus,me,pending){
  const side=me.team,role=side?'def':'atk',b=g.lanes[focus];
  const tray=el('controls');
  if(tray.dataset.side!==String(side)){
    tray.dataset.side=side;
    txt('mySide',sides[side]);
    el('mySide').className='tag '+role;
    tray.querySelector('.energy').className='energy '+role;
    [...el('hand').children].forEach((button,i)=>{
      const id=hands[side][i],card=cards[id];
      drawCard(button.querySelector('canvas'),id);
      txt(button.querySelector('em'),card.power?'★':card.cost);
      button.classList.toggle('power',!!card.power);
      button.title=card.info;
    });
  }
  txt('focusName',names[focus]);
  unit(tray,g.charge[side]);
  const load=Math.max(0,(g.next[me.id]||0)-g.tick);
  [...el('hand').children].forEach((button,i)=>{
    const id=hands[side][i],c=cards[id],tower=b[c.key];
    const why=denied(g,me.id,side,id,focus);
    const wait=c.wait?Math.max(0,b[c.key+'At']-g.tick):0;
    const power=g.power?.[side]||0;
    const title=c.period&&tower?(tower.level===1?c.name+' +':c.name+' II'):c.name;
    const hint=c.power?(power===POWER?'Free':power+' / '+POWER):
      wait?Math.ceil(wait/10)+'s':c.period&&tower?(tower.level===1?'Up ':'Lv 2 · ')+Math.ceil((tower.until-g.tick)/10)+'s':c.hint;
    txt(button.querySelector('b'),title);txt(button.querySelector('span'),hint);
    const blocked=!!(why||pending);
    // A shield on cooldown in one path can still be dragged to another.
    const usable=!pending&&(!why||g.lanes.some((_,j)=>!denied(g,me.id,side,id,j)));
    button.classList.toggle('usable',usable);
    button.classList.toggle('charged',!!c.power&&power===POWER);
    const key=[title,hint,blocked,focus,why].join('/');
    if(key!==button.dataset.label){
      button.dataset.label=key;
      button.setAttribute('aria-disabled',String(blocked));
      button.setAttribute('aria-label',title+' on '+names[focus]+', '+(c.power?'Team bonus':c.cost+' charge')+', '+hint+(why?'. '+why:''));
    }
    button.querySelector('i').style.width=c.power?power*100/POWER+'%':load?load*10+'%':'0';
  });
  const arriving=g.drones.filter(d=>d.lane===focus&&d.start<=g.tick);
  const urgent=arriving.length?' · '+arriving.length+(side?' incoming':' moving'):'';
  const first=!g.stats[me.id]?.plays;
  const ride=el('field').classList.contains('riding');
  const tryRide=arriving.length&&!document.body.classList.contains('inside');
  const ally=g.events.find(e=>e.team===side&&e.actor!==me.id&&e.key==='play'&&e.t>g.tick-19);
  const teamNote=ally&&el('coach').clientWidth>=260?ally.text+' · '+names[ally.lane]:'';
  const mine=g.events.find(e=>e.actor===me.id&&e.key==='play'&&e.t>g.tick-14);
  const hint=!b.hp?'Flipped · Choose another beacon':g.tick>=LAST&&side===0?'Final rush…':
    mine?mine.text+' · '+names[mine.lane]:
    ride?'Drag to orbit · Tap to return':
    first?'Drag a card to a path, or tap to play.':
    tryRide&&g.tick<118?'Tap a moving unit to ride along':
    g.power?.[side]===POWER?(side?'Nova ready · Burst a group':'Crew ready · Send three free bots'):
    teamNote?'Ally · '+teamNote:
    b.frost?'Frozen · '+Math.ceil((b.frost.until-g.tick)/10)+'s'+urgent:
    side&&b.shield?'Shield · '+b.shield.left+' left'+urgent:
    !side&&arriving.some(d=>d.card===2)&&g.charge[0]>=300&&b.boost<=g.tick?'Skiff can speed up Atlas':
    !side&&status(g,focus)?status(g,focus):
    tryRide?'Tap a moving unit to ride along':
    names[focus]+' · '+b.hp+' lights'+urgent;
  if(!el('coach').hasAttribute('data-hint'))txt('coach',hint);
}
export function outcome(s,host,solo){
  const g=s.game,w=g.winner;
  txt('winner',w?'Defence wins':'Attack wins');
  el('winner').className=w?'def':'atk';
  txt('duration','Wave '+(wave(g.tick)+1)+' / 3');
  const flipped=g.lanes.flatMap((b,i)=>b.hp?[]:[names[i]]);
  txt('why',w?g.reason+' through the last flight.':flipped.join(' and ')+' turned amber.');
  txt('launched',g.score.sent);
  txt('stopped',g.score.stopped);
  txt('saved',g.score.saved);
  show('again',host);show('swapAgain',host);show('pending',!host);
  label('again',s.demo?'New demo':solo?'Play again':'Rematch');
  label('swapAgain',s.demo?'Return to lobby':solo?'Try '+sides[1-s.players[0].team]:'Rematch with sides swapped',s.demo?'back':'swap');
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
