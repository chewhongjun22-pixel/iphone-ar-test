// Use only the room's official elapsed times, in milliseconds. A heat
// can stay open for 45 seconds after its first finisher, or have none.
export function finishSummary(players){
  const finishers=players.filter(p=>p.finish!=null&&!p.dnf);
  const time=finishers.length?Math.min(...finishers.map(p=>p.finish)):null;
  const winners=finishers.filter(p=>p.finish===time).map(p=>p.name);
  return {time,winners};
}

// Distinguish a photo finish from a true tie even when the normal
// hundredths display would put both pilots on the same time.
export function seconds(ms){
  if(ms>0&&ms<10)return (ms/1000).toFixed(3)+' s';
  return (Math.round(ms/10)/100).toFixed(2)+' s';
}
export function margin(p,{time,winners}){
  if(p.finish==null||p.dnf||time==null)return '';
  if(p.finish===time)return winners.length>1?'Joint first':'Winner';
  return '+'+seconds(p.finish-time);
}

// Splits in the protocol are cumulative. Compare the same stretch of
// course, and only call a fastest leg once a second pilot has flown it.
export function latestLeg(players){
  const gate=players.map(p=>p.splits.length).sort((a,b)=>b-a)[1];
  if(!gate)return null;
  let time=Infinity,names=[];
  for(const p of players){
    if(p.splits.length<gate)continue;
    const elapsed=p.splits[gate-1]-(p.splits[gate-2]??0);
    if(elapsed<time){time=elapsed;names=[]}
    if(elapsed===time)names.push(p.name);
  }
  return {gate,time,names};
}
