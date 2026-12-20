// Reproducible solo checks, no renderer, sockets or production activity.
// node scripts/balance-check.mjs [runs] [easy|normal|hard|event] [marina|reach]
import {cpu,dispatch,state,step,progress,POWER,LAST,hands} from '../web/baylight/game.js';
import {gustAt,docks} from '../web/baylight/festival.js';

const runs=Number(process.argv[2]||300);
const random=seed=>{
  let s=(seed*2654435761)>>>0;
  return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296};
};
const moving=g=>g.drones.filter(d=>d.start<=g.tick);
const firstOpen=g=>g.lanes.findIndex(b=>b.hp);
const boosted=(g,lane)=>g.lanes[lane].boost>g.tick||g.lanes[lane].stations&&gustAt(g.tick,g.lanes[lane].gusts);
const attackers={
  random:({play,pick,paths})=>play(hands[0][pick(5)],paths===1?0:pick(paths)),
  ...Object.fromEntries(['Dart','Swarm','Atlas'].map((name,card)=>[name,({g,play})=>{
    const lane=firstOpen(g);play(8,lane);play(card,lane);
  }])),
  combo:({g,play,show})=>{
    const lane=firstOpen(g);
    play(8,lane);
    const atlas=moving(g).some(d=>d.lane===lane&&d.card===2&&(show||progress(d,g.tick)<.67));
    play(atlas&&!boosted(g,lane)&&g.charge[0]>=300?6:2,lane);
  },
  gusts:({g,play})=>{
    play(8);
    const weather=g.lanes[0].gusts;
    if(gustAt(g.tick,weather)||gustAt(g.tick+15,weather)||g.tick>LAST-60)
      play(2)||play(1)||play(0);
  }
};
const defenders={
  idle:()=>{},
  random:({play,pick,show})=>play(hands[1][pick(5)],pick(show?4:3)),
  shield:({g,play,show})=>{
    const d=moving(g)[0];
    if(!d)return;
    const target=show?docks.findIndex(p=>p.at>progress(d,g.tick)+.015):d.lane;
    if(target>=0)play(5,target);
  },
  focused:({g,play,show})=>{
    const units=moving(g),lead=units[0];
    if(!show){
      const empty=g.lanes.findIndex(b=>b.hp&&!b.pulse);
      if(empty!==-1)play(3,empty);
      else if(lead)play(5,lead.lane);
      return;
    }
    if(g.power[1]===POWER){
      const hits=docks.map(p=>units.filter(d=>Math.abs(progress(d,g.tick)-p.at)<=.23).length);
      const count=Math.max(...hits);
      if(count>=2&&play(9,hits.indexOf(count)))return;
    }
    const f=lead?Math.max(...units.map(d=>progress(d,g.tick))):0;
    if(f>.5&&f<.85&&play(5,3))return;
    for(const [card,pad] of [[4,1],[3,2]]){
      const t=g.lanes[0].stations[pad];
      if((!t||t.level<2||t.until-g.tick<=25)&&play(card,pad))return;
    }
  },
  // Look at the board every half-second. Shield a heavy unit, use
  // area damage for groups and spread towers along an occupied route.
  counter:({g,play,show})=>{
    if(g.tick%5)return;
    const units=moving(g),first=units[0];
    if(!first)return;
    const lane=first.lane,b=g.lanes[lane],f=progress(first,g.tick);
    const group=units.filter(d=>d.lane===lane).length>1;
    const near=show?docks.findIndex(p=>p.at>=f-.08):lane;
    if(group&&play(9,near))return;
    if((first.card===2||f>.52)&&play(5,show?3:lane))return;
    if(show){
      for(let i=near;i>=0&&i<4;i++){
        if(b.stations[i]){if(play(7,i))return;continue}
        if(play(group?4:3,i))return;
      }
    }else{
      if((b.prism||b.pulse)&&play(7,lane))return;
      play(group?4:3,lane);
    }
  }
};
export function simulate(map,team,difficulty,policy,seed){
  const show=map==='marina',g=state(map,difficulty?seed:undefined),orders=[],rng=random(seed+1);
  const play=(card,dest=0)=>g.next.me>g.tick?false:
    !dispatch(g,orders,'me',team,card,show?0:dest,show&&team?dest:undefined);
  const input={g,play,pick:n=>Math.floor(rng()*n),paths:g.lanes.length,show};
  while(g.winner===null&&g.tick<LAST+200){
    step(g);
    cpu(g,orders,1-team,seed,difficulty);
    if(g.winner===null)(team?defenders:attackers)[policy](input);
  }
  if(g.winner===null)throw Error('Unresolved match');
  return g;
}
export function measure(map,team,level,policy,count=runs){
  let wins=0;
  const ends=[];
  for(let seed=1;seed<=count;seed++){
    const g=simulate(map,team,level,policy,seed);
    wins+=g.winner===team;
    ends.push(g.tick/10);
  }
  ends.sort((a,b)=>a-b);
  return {wins,percent:Math.round(100*wins/count),median:ends[count>>1],fastest:ends[0]};
}
if(import.meta.main){
  for(const map of process.argv[4]?[process.argv[4]]:['marina','reach']){
    for(const level of process.argv[3]?[process.argv[3]]:['easy','normal','hard']){
      for(const team of [0,1]){
        const results={};
        for(const policy of Object.keys(team?defenders:attackers)){
          if(policy==='gusts'&&map!=='marina')continue;
          const r=measure(map,team,level==='event'?undefined:level,policy);
          results[policy]=policy==='idle'?r.median+'s':r.percent+'%';
        }
        console.log(map,level,team?'defend':'attack',JSON.stringify(results));
      }
    }
  }
}
