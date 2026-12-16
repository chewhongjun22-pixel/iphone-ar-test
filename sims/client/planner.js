// Shared briefing, programme editor and after-action report. All markup is
// derived from validated task ids, addresses and the authoritative room state.
import {tasks,address,titleOf,maxSerials,intervals,windows,block,adjustable,floorRange,valid,levels,paved,bridge,closedRoad,walkwayAxis,walkway,streetEdit} from './city.js';
import {crews,clock,job,accessTime,siteLabel,programme} from './engine.js';
import {button,icon,mini,esc} from './icons.js';

const serialId=n=>'data-id="'+n+'"';
const select=(name,id,items,current)=>`<label>${name}<select id="${id}">${items.map(([key,text])=>`<option value="${key}" ${key===current?'selected':''}>${text}</option>`).join('')}</select></label>`;
const place=(city,i)=>titleOf(city,city.cells[i])+' · '+address(i);
export function planPanel(city,plan,selected,canEdit,isHost,connected,total,canWalk){
  const {rows,issue,duration}=plan;
  const who=isHost?'Director':canEdit?'Co-planner':'Player';
  return `<div class="between planHead"><div><div class="tag">${who} · Planning</div><h2>Exercise plan</h2></div>
    ${mini('plan','close','Collapse plan')}</div>
    <div class="pstats"><span>${icon('time')}${clock(duration)}</span><span>${icon('flag')}${rows.length} ${rows.length===1?'serial':'serials'}</span>
    ${button('report',connected+'/'+total+' linked','network','plain','title="City report"')}</div>
    ${issue?`<p class="note warn">${issue}</p>`:''}
    <div class="serialList">${rows.map(row=>{
      const {n,i,at,task,crew,best,problem}=row;
      const current=selected===n,attr=serialId(n),colour=crews[crew].colour;
      const edit=button('changeSerial','Edit','settings','outline',attr);
      const tools=canEdit?`${edit}${mini('earlier','up','Move serial earlier',attr+(n===1?' disabled':''))}${mini('later','down','Move serial later',attr+(n===rows.length?' disabled':''))}`:'';
      return `<article class="serial${problem?' invalid':''}${current?' chosen':''}" style="--accent:${colour}">
        ${button('serial',`<span class="stationNo">${n}</span><span class="taskName">${tasks[task].name}<small>${siteLabel(row)} · ${titleOf(city,city.cells[i])} · ${crews[crew].name}</small></span><time>${clock(at)}</time>`,'','serialSelect',attr+' aria-expanded="'+current+'"')}
        ${current?`<div class="serialDetail"><p>${problem||`${titleOf(city,crew)} ${address(best.from)} · ${Math.ceil(best.time/1000)}s by road${row.level>1?' + '+Math.ceil(accessTime(row)/1000)+'s upstairs':''}<br>Report by ${clock(row.due)}${best.depart>at?' · Wait for crew to return':''}`}</p>
          <div class="row">${mini('locate','home','Centre on station',attr)}${canWalk?mini('walkSite','street','Inspect street at station',attr):''}${tools}</div></div>`:''}
        </article>`;
    }).join('')}</div>
    ${!rows.length?`<div class="emptyPlan">${icon('city')}<h3>Lay out the town</h3><p>Place a crew base and a training site beside the same road. Add a serial to give a team its first task.</p></div>`:''}
    <div class="plannerActions">
      ${canEdit?button('addSerial','Add serial','plus','outline',rows.length>=maxSerials?'disabled':''):''}
      ${button('brief','View briefing','plan','plain')}
    </div>
    <small class="plannerNote">${canEdit?'Select a block to edit it, a road to plan a closure or a serial to see its route.':'Choose a serial to preview its location and route.'}</small>`;
}
export function serialForm(city,draft,options,problem) {
  const {index,i,task,window,gap,level}=draft;
  const exists=index<city.plan.length;
  const crew=tasks[task].crew;
  return `<div class="between"><span class="tag">Serial ${index+1}</span><b>${valid(i)?place(city,i):'Choose a site'}</b></div>
    ${select('Activity','activity',Object.entries(tasks).map(([k,t])=>[k,t.name+' · '+crews[t.crew].name]),task)}
    <div class="row timing">
    ${index?select('Gap from prior start','gap',intervals.map(t=>[t,t?t+' seconds':'Same time']),gap):'<div class="label">Start time<b>0:00</b></div>'}
    ${select('Report within','reportWindow',windows.map(t=>[t,t+' seconds']),window)}
    </div>
    <div class="row lotRow">${select('Training site','lot',[[-1,'Choose a site'],...options.map(n=>[n,address(n)+' · '+titleOf(city,city.cells[n])])],i)}
    ${valid(i)&&(levels(city,i)>1||level>1)?select('Floor','level',Array.from({length:Math.max(levels(city,i),level)},(_,n)=>[n+1,'L'+(n+1)+(n>=levels(city,i)?' ×':'')]),level):''}</div>
    ${button('pickSite',valid(i)?'Move on map':'Pick on map','pin','outline',options.length?'':'disabled')}
    <p class="note ${problem?'warn':''}">${problem||`${crews[crew].name} leave from ${titleOf(city,crew)}. ${tasks[task].report} after arrival.`}</p>
    <div class="row">${exists?button('deleteSerial','Remove','','danger'):button('dismiss','Cancel')}${button('keepSerial',exists?'Save changes':'Add to plan','check','primary',!valid(i)?'disabled':'')}</div>`;
}
export function streetImpact(city,i,closed){
  const original=programme(city),updated=programme(streetEdit(city,i,closed,0));
  if(!updated.rows.length)return 'Crew vehicles use open roads. Add a serial to check travel times.';
  if(updated.issue)return updated.issue;
  const changes=[];
  for(const row of updated.rows){
    const old=original.rows[row.n-1];
    if(old.problem)changes.push('Serial '+row.n+' can now run.');
    else if(old.best.arrive!==row.best.arrive){
      // Preview the difference between arrivals, not an extra countdown
      // second for a fractional change.
      const delta=row.best.arrive-old.best.arrive;
      const seconds=Math.round(Math.abs(delta)/10)/100;
      changes.push('Serial '+row.n+' · '+seconds+'s '+(delta>0?'later':'earlier'));
    }
  }
  return changes.join(' · ')||'All serials reachable. No change to travel times.';
}
export function buildingForm(city,i) {
  if(paved(city.cells[i])){
    const span=Number(city.mods[i]),closed=closedRoad(city.cells[i]),pair=walkwayAxis(city,i)!==-1,deck=bridge(city.cells[i]);
    return `<div class="tag">${deck?'Bridge':'Street'} ${address(i)}</div>
      ${select('Vehicle access','access',[[0,'Open to crews'],[1,'Closed for the exercise']],Number(closed))}
      <p id="impact" class="note" role="status">${streetImpact(city,i,closed)}</p>
      ${pair||span?select('Elevated walkway','span',[[0,span?'Automatic':walkway(city,i)>=0?'Automatic · covered':'Automatic · none'],[1,'None'],...(pair||span===2?[[2,'Covered link']]:[])],span):''}
      <p>${deck?'Close the bridge to remove this route. Reopen it to restore the crossing.':pair?'The walkway joins the two blocks above the road. Vehicles stay on the street.':'Place a block on each side to add a covered walkway.'}</p>
      ${city.defences?.some(p=>p.i===i)?'<p class="note">Closing this tile also removes its Crossing defence.</p>':''}
      <div class="row">${button('dismiss','Cancel')}${button('keepStreet','Apply','check','primary')}</div>`;
  }
  const {turn,floors}=block(city,i),[min,max]=floorRange(city.cells[i]);
  const count=Array.from({length:max-min+1},(_,j)=>[min+j,min+j+' storeys']);
  return `<div class="tag">Block ${address(i)}</div>
    ${adjustable(city.cells[i])?select('Building height','floors',count,floors):''}
    ${select('Entrance orientation','turn',[[0,'Face nearest road'],[1,'Quarter turn left'],[2,'Turn around'],[3,'Quarter turn right']],turn)}
    <p>Facing is relative to the adjoining road. An exposed block with no road faces south by default.</p>
    <div class="row">${button('dismiss','Cancel')}${button('keepBlock','Apply','check','primary')}</div>`;
}
export function reviews(people){
  const players=people.filter(p=>!p.host),count=players.filter(p=>p.reviewed).length;
  if(!players.length)return '';
  const waiting=players.filter(p=>!p.reviewed).map(p=>esc(p.name));
  return `<p class="briefStatus" role="status">${count} / ${players.length} briefed${waiting.length?'<small>To review · '+waiting.join(', ')+'</small>':''}</p>`;
}
export function briefing(state,plan,player) {
  const {city,people}=state;
  return `<div class="between"><b>${esc(city.name)}</b><span class="tag">${clock(plan.duration)}</span></div>
    <p>Send each section when its serial opens. After arrival, confirm the task before its deadline. The crew returns to base after the report.</p>
    ${player?`<b>${player.crew?'Your team · '+crews[player.crew].name:'You can dispatch all crews.'}</b>`:reviews(people)}
    ${plan.issue?`<p class="note warn">${plan.issue}</p>`:''}
    <div class="briefList">${plan.rows.map(r=>{
      const assigned=people.filter(p=>!p.host&&(!p.crew||p.crew===r.crew)).map(p=>esc(p.name));
      return `<div><time>${clock(r.at)}</time><span><b>${r.n}. ${tasks[r.task].name}</b><small>${titleOf(city,city.cells[r.i])} · ${siteLabel(r)} · due ${clock(r.due)}</small><small>${crews[r.crew].name} · ${assigned.join(', ')||'Director'}</small></span></div>`;
    }).join('')}</div>
    ${button('sheet','Save briefing image','export')}
    ${player&&!plan.issue?button('ackBrief',player.reviewed?'Briefing confirmed':'I’ve read the plan','check','primary',player.reviewed?'disabled':''):''}
    ${button('dismiss','Back to town','',player?'outline':'primary')}`;
}
export function afterAction(g) {
  const calls=g.calls.filter(c=>c.serial),completed=calls.filter(c=>c.status==='done');
  const onTime=completed.length===g.program.length;
  return `<div class="between"><b>${onTime?'All serials complete':'After-action review'}</b><span class="tag">${completed.length} / ${g.program.length} planned</span></div>
    <div class="briefList debrief">${g.program.map(s=>{
      const c=calls.find(a=>a.serial===s.n),done=!!c?.report;
      const detail=done?esc(c.report.name)+' reported at '+clock(c.report.at)+' · '+Math.floor((c.due-c.report.at)/1000)+'s spare':c?.reason||'Not started';
      return `<div><time class="${done?'yes':'no'}">${done?'Done':c?'Missed':'Skipped'}</time><span><b>${s.n}. ${tasks[s.task].name} · ${siteLabel(s)}</b>
        <small>${c?.trip?esc(c.trip.name)+' sent at '+clock(c.trip.depart)+' · ':''}Due ${clock(s.due)}</small><small>${detail}</small></span></div>`;
    }).join('')}${g.calls.filter(c=>!c.serial).map(c=>`<div><time>Extra</time><span>${job(c)} · ${address(c.i)}<small>${c.status==='done'?'Done':'Missed'}</small></span></div>`).join('')}</div>
    ${button('sheet','Save review image','export')}`;
}
