// Last Light is a fictional festival on one route. The Worker and both
// displays use route fractions and game ticks, never real-world positions.
export const scenario='last-light',lights=12;
export const docks=[
  {name:'Gate',at:.13},
  {name:'Bend',at:.37},
  {name:'Cove',at:.61},
  {name:'Pier',at:.85}
];
export const gusts=[[160,200],[380,430],[610,670]];
// Practice uses a different forecast each round. The forecast travels with
// the lane so playback and dock comparisons see exactly the same weather.
// Rooms and older recordings keep the published, fixed event schedule.
export function practiceGusts(seed){
  let n=Math.imul(seed,0x9e3779b1)>>>0;
  const roll=size=>{
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    return Math.floor(n*size/4294967296);
  };
  return gusts.map(([start],i)=>{
    const from=start-45+roll(91);
    return [from,from+32+i*5+roll(12)];
  });
}
export const gustAt=(t,schedule=gusts)=>schedule.some(([from,to])=>t>=from&&t<to);
export const nextGust=(t,schedule=gusts)=>schedule.find(([,to])=>t<to);
export const isShow=g=>g?.scenario===scenario;
export const stageName='Stage';
export const emptyZone='No pieces in range.';
export const dockName=i=>'P'+(i+1)+' '+docks[i].name;
export const firstLane=map=>map==='marina'?0:1;
export const validPad=p=>Number.isInteger(p)&&p>=0&&p<docks.length;
export const showWaves=['First wind','Downpour','Last light'];
export const roles=['Storm','Keepers'];
export const brief=[
  'Launch pieces to dim all '+lights+' lights.',
  'Use the docks to keep one light on.'
];

// Card IDs and artwork are shared with Kestrel, but each effect in the
// festival is bound to a chosen dock. No unplaced, board-wide powers.
export const tools={
  3:{life:100,radius:.19,period:[9,6],hint:'Single',info:'Tags one passing piece at a time for 10 seconds. Place again at the same dock to upgrade.'},
  4:{life:120,radius:.21,period:[17,11],hint:'Group',info:'Tags a whole cluster near the dock for 12 seconds. Place again to upgrade.'},
  5:{life:70,radius:0,hint:'Save 3',info:'Catches up to three lights as they cross this dock within 7 seconds. A piece already past it gets through.'},
  7:{life:32,radius:.18,hint:'Pause',info:'Pauses pieces near this dock for 3.2 seconds. Pair it with Pulse or Prism.'},
  9:{radius:.23,hint:'Burst',info:'Instantly clears three layers from pieces in the chosen area. Requires a piece in range.'}
};
export function inZone(card,pad,f){
  return Math.abs(f-docks[pad].at)<=tools[card].radius;
}
// A card stays available if even one of the docks accepts it.
export function placementError(errors){
  if(errors.includes(''))return '';
  return errors.find(message=>message!==emptyZone)||errors[0];
}
export const dockFor=f=>docks.reduce((best,d,i)=>Math.abs(f-d.at)<Math.abs(f-docks[best].at)?i:best,0);
export function showLane(){
  return {hp:lights,stations:docks.map(()=>null),shield:null,shieldAt:0,frost:null,frostAt:0,boost:0};
}
export function showStats(){
  return {scenario,byPad:docks.map(()=>({plays:0,saved:0,stops:0}))};
}
