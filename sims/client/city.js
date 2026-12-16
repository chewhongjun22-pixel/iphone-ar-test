// Only authored terrain, building options and exercise serials go in a city
// file. Never pass through room credentials, player names or live results.
export const W = 21, H = 17, N = W * H, CX = W >> 1, CZ = H >> 1;
export const tiles = {
  '.': 'Meadow', '~': 'Water', f: 'Woodland', r: 'Road', b: 'Bridge',
  h: 'Homes', t: 'Towers', p: 'Park', m: 'Hospital', d: 'Depot', q: 'HQ',
  l: 'Lighthouse', k: 'Port', x: 'Clear', a:'Block', u:'High-rise',
  s:'Shops', j:'Station', y:'Square', c:'School', v:'Hall', o:'Atrium', w:'Closed road', B:'Closed bridge'
};
export const townTools=['r','b','~','a','u','s','j','c','y','v','o','q','m','d','f','.','x'];
export const palette=['r','h','t','p','m','d','q','k','f','.','~','l','x'];
export const defenceKinds=['gate','ice','slow'];
export const townNames={q:'EXCON',m:'Aid post',d:'Motor pool',a:'Mid-rise',s:'Shop row',j:'Rail stop',y:'Muster'};
export const titleOf=(city,k)=>city.theme==='town'&&townNames[k]||tiles[k];
export const townSite=k=>['a','u','s','j','y','c','v','o'].includes(k);
export const road = c => c === 'r' || c === 'b';
export const bridge = c => c === 'b' || c === 'B';
export const closedRoad = c => c === 'w' || c === 'B';
// A road closed for the exercise keeps its physical surface and entrances.
// Only drivable edges are included in the crew graph.
export const paved = c => road(c) || closedRoad(c);
export const sea = c => c === '~' || bridge(c);
export const venue = c => c === 'h' || c === 't' || c === 'k' || townSite(c);
export const facility = c => c === 'q' || c === 'm' || c === 'd';
export const valid = i => Number.isInteger(i) && i >= 0 && i < N;
export const xOf = i => i % W - CX;
export const zOf = i => Math.floor(i / W) - CZ;
export const at = (x,z) => x >= 0 && x < W && z >= 0 && z < H ? z*W+x : -1;
export const cell = (x,z) => at(Math.round(x)+CX, Math.round(z)+CZ);
export const address = i => String.fromCharCode(65 + i % W) + (1 + Math.floor(i / W));
export const clamp = (n,lo,hi) => Math.min(hi,Math.max(lo,n));
export const label = (v,n=24) => typeof v === 'string' ? v.replace(/[^ \p{L}\p{M}\p{N}.'’-]/gu,'').trim().replace(/ +/g,' ').slice(0,n) : '';
export function adjacent(i) {
  const x=i%W,z=Math.floor(i/W);
  return [at(x,z-1),at(x+1,z),at(x,z+1),at(x-1,z)].filter(valid);
}
export function readCity(value) {
  const name=label(value?.name), cells=value?.cells;
  if (!name || typeof cells!=='string' || cells.length!==N || !/^[.~frbBhtpmdqlkausjycvow]+$/.test(cells)) throw Error('Choose a valid Sims city file.');
  if(value.theme==='town') {
    const plan=cleanPlan(value.plan??[]),mods=value.mods??'0'.repeat(N);
    if(!/^[.~frbBausjycvomdqw]+$/.test(cells)||typeof mods!=='string'||mods.length!==N||
      [...mods].some((v,i)=>!validBlock(cells[i],v)))throw Error('Invalid training town layout.');
    const town={name,cells,theme:'town',plan,mods};
    if(value.course!=null){
      const course=value.course;
      if(!Array.isArray(course)||course.length!==5||new Set(course).size!==5||!course.every(valid))
        throw Error('Choose three different flags and two starting plots.');
      town.course=course.slice();
    }
    if(value.crossing!=null){
      const route=value.crossing;
      if(!Array.isArray(route)||route.length!==5||new Set(route).size!==5||!route.every(valid))
        throw Error('Choose a start, three checkpoints and an exit on different plots.');
      town.crossing=route.slice();
    }
    if(value.defences!=null){
      const list=value.defences;
      if(!Array.isArray(list)||list.length>defenceKinds.length||
        !Array.from(list).every(p=>defenceKinds.includes(p?.kind)&&valid(p.i)&&road(cells[p.i]))||
        new Set(list.map(p=>p.kind)).size!==list.length||new Set(list.map(p=>p.i)).size!==list.length)
        throw Error('Use one of each defence on different open streets or bridges.');
      if(list.length)town.defences=list.map(({kind,i})=>({kind,i}));
    }
    return town;
  }
  if(value.theme!=null||/[ausjycvowB]/.test(cells))throw Error('Unknown city type.');
  return {name,cells};
}

export const tasks={
  muster:{name:'Section muster',crew:'d',report:'Confirm headcount'},
  comms:{name:'Radio check',crew:'q',report:'Confirm contact'},
  aid:{name:'Medical handover',crew:'m',report:'Confirm handover'},
  inspect:{name:'Site inspection',crew:'q',report:'Sign off site'},
  transport:{name:'Transport drill',crew:'d',report:'Confirm boarding'},
  relay:{name:'First aid drill',crew:'m',report:'Report ready'}
};
export const intervals=[0,10,15,20,30,45,60], windows=[20,30,45,60,90], maxSerials=10;
export function cleanPlan(plan) {
  if(!Array.isArray(plan)||plan.length>maxSerials)throw Error('Choose up to ten exercise serials.');
  return Array.from(plan,(s,n)=>{
    if(!valid(s?.i)||typeof s.task!=='string'||!Object.hasOwn(tasks,s.task)||
      !intervals.includes(s.gap)||!windows.includes(s.window))throw Error('Invalid exercise serial.');
    const level=s.level??1;
    if(!Number.isInteger(level)||level<1||level>12)throw Error('Invalid training level.');
    return {i:s.i,task:s.task,gap:n?s.gap:0,window:s.window,level};
  });
}
// One character per lot keeps the entire customised town small enough
// for a single room message. Zero means the auto-facing, standard building.
const codes='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop';
export const adjustable=k=>k==='a'||k==='u'||k==='s'||k==='c';
const limits={a:[3,6],u:[7,12],s:[2,3],c:[2,5]};
export const floorRange=k=>limits[k]||[0,0];
function validBlock(k,v) {
  if(bridge(k))return v==='0';
  if(paved(k))return v==='0'||v==='1'||v==='2';
  const n=codes.indexOf(v),f=n>>2,[min,max]=floorRange(k);
  return v==='0'||(n>=0&&(townSite(k)||facility(k))&&(!f||f>=min&&f<=max));
}
// Two opposing blocks can be joined by a covered walkway. Store the
// preference so editing the adjoining buildings never leaves a floating span.
export function walkwayAxis(city,i) {
  if(!paved(city.cells[i])||bridge(city.cells[i]))return -1;
  const x=i%W,z=Math.floor(i/W),canJoin=j=>adjustable(city.cells[j]);
  if(canJoin(at(x,z-1))&&canJoin(at(x,z+1)))return 0;
  if(canJoin(at(x-1,z))&&canJoin(at(x+1,z)))return 1;
  return -1;
}
export function walkway(city,i) {
  const choice=city.mods?.[i]||'0';
  if(choice==='1'||choice==='0'&&(i%3===2||i%4===0&&i!==180))return -1;
  return walkwayAxis(city,i);
}
export function streetEdit(city,i,closed,span) {
  if(city.theme!=='town'||!valid(i)||!paved(city.cells[i])||typeof closed!=='boolean'||![0,1,2].includes(span))
    throw Error('Select a road and a valid street setting.');
  const deck=bridge(city.cells[i]);
  if(deck&&span)throw Error('Covered walkways require a road on land.');
  if(span===2&&walkwayAxis(city,i)<0&&city.mods[i]!=='2')throw Error('Place blocks on both sides first.');
  const type=deck?(closed?'B':'b'):(closed?'w':'r');
  return clearOffRoad({...city,cells:city.cells.slice(0,i)+type+city.cells.slice(i+1),
    mods:city.mods.slice(0,i)+span+city.mods.slice(i+1)});
}
export function block(city,i) {
  const n=codes.indexOf(city.mods?.[i]||'0'),k=city.cells[i];
  const floors=(n>>2)||({a:4+i%2,u:9+i%4,s:2,c:3,m:2,d:1,q:3,o:2})[k]||1;
  return {turn:n&3,floors};
}
export function levels(city,i) {
  return adjustable(city.cells[i])||city.cells[i]==='o'?block(city,i).floors:1;
}
export function customise(city,i,turn,floors) {
  const v=codes[floors*4+turn];
  if(city.theme!=='town'||!valid(i)||!(townSite(city.cells[i])||facility(city.cells[i]))||
    !Number.isInteger(turn)||turn<0||turn>3||!Number.isInteger(floors)||!validBlock(city.cells[i],v))
    throw Error('Check the block and floor count.');
  return {...city,mods:city.mods.slice(0,i)+v+city.mods.slice(i+1)};
}
export function seed(n) {
  let a=n|0;
  return () => {
    a=(Math.imul(a,1664525)+1013904223)|0;
    return (a>>>0)/4294967296;
  };
}
export function line(i,j) {
  if (!valid(i) || !valid(j)) return [];
  let x=i%W,z=Math.floor(i/W);
  const dx=j%W-x,dz=Math.floor(j/W)-z,n=Math.abs(dx)+Math.abs(dz),path=[i];
  for (let k=1;k<=n;k++) {
    if (Math.round(k*dx/n)!==x-i%W) x+=Math.sign(dx);
    else z+=Math.sign(dz);
    path.push(at(x,z));
  }
  return path;
}
export function placed(before,kind) {
  if (kind==='x') return sea(before)?'~':'.';
  if (kind==='r') return sea(before)?'b':'r';
  if (kind==='b') return ['.','f','~','r'].includes(before)?'b':before;
  if (kind==='~' || kind==='.') return kind;
  return sea(before)?before:kind;
}
// A single tap spans the water between two banks. Prefer existing road
// approaches, then the shortest span. Drag to specify individual tiles.
export function bridgeStroke(cells,indices) {
  if(indices.length!==1)return indices.some(i=>cells[i]==='~')?indices.filter(i=>cells[i]==='~'):indices;
  const i=indices[0];
  if(cells[i]!=='~')return indices;
  const choices=[];
  for(const [dx,dz] of [[1,0],[0,1]]){
    const water=[i],banks=[];
    for(const s of [-1,1]){
      let x=i%W,z=Math.floor(i/W),j;
      while(cells[j=at(x+=s*dx,z+=s*dz)]==='~')water.push(j);
      if(valid(j))banks.push(cells[j]);
    }
    if(banks.length===2)choices.push({water,connections:banks.filter(paved).length});
  }
  return choices.sort((a,b)=>b.connections-a.connections||a.water.length-b.water.length)[0]?.water||indices;
}
function clearOffRoad(next){
  if(next.defences){
    next.defences=next.defences.filter(p=>road(next.cells[p.i]));
    if(!next.defences.length)delete next.defences;
  }
  return next;
}
export function paint(city,kind,indices) {
  if (!(city.theme==='town'?townTools:palette).includes(kind) ||
      !Array.isArray(indices) || indices.length>N || !Array.from(indices).every(valid)) throw Error('Invalid building or location.');
  const board=[...city.cells];
  for(const i of kind==='b'?bridgeStroke(city.cells,indices):indices) board[i]=placed(board[i],kind);
  if(city.theme==='town')return clearOffRoad({...city,cells:board.join(''),mods:board.map((k,i)=>k===city.cells[i]?city.mods[i]:'0').join('')});
  return {...city,cells:board.join('')};
}
export const presets = [
  ['Port Haven','Harbour city with two bridges'],
  ['Greenbank','River valley with a single crossing'],
  ['Open coast','Empty island for a custom city'],
  ['Blank grid','Flat land from edge to edge'],
  ['Seraya Training Town','Urban exercise · rail stop, school and housing'],
  ['Open training ground','Build an exercise town from scratch'],
  ['Banyan Estate','Two sections working in parallel'],
  ['Selat Quay','Three bridges · canal district with Crossing defences']
];
export const trainingTown=4;
export function starter(id=0) {
  const rnd=seed(193+id), board=Array(N).fill('~');
  const put=(x,z,c)=>{const i=at(x,z);if(i>=0)board[i]=c};
  const island=(x,z,w,h)=>board.forEach((v,i)=>{
    const d=((i%W-x)/w)**2+((Math.floor(i/W)-z)/h)**2;
    if (d<.92+.16*rnd()) board[i]=rnd()<.53?'f':'.';
  });
  function roadLine(x,z,x2,z2) {
    for (const i of line(at(x,z),at(x2,z2))) board[i]=sea(board[i])?'b':'r';
  }
  function ring(x,z,u,v) {
    roadLine(x,z,u,z); roadLine(x,v,u,v); roadLine(x,z,x,v); roadLine(u,z,u,v);
  }
  if(id>=trainingTown) {
    // Invented, deliberately modular precincts. This is not the footprint
    // of an existing facility. Each lot represents roughly 24 metres.
    board.fill('.');
    for(let z=0;z<H;z++)for(let x=0;x<W;x++) {
      const edge=Math.min(x,z,W-x-1,H-z-1);
      if(edge<1||edge===1&&rnd()<.79||edge===2&&rnd()<.33)put(x,z,'f');
    }
    const plan=[];
    const station=(x,z,task,gap,window=30,level=1)=>plan.push({i:at(x,z),task,gap,window,level});
    const row=(x,z,line)=>[...line].forEach((k,j)=>put(x+j,z,k));
    if(id===4) {
      ring(3,4,17,12);
      roadLine(3,8,17,8);roadLine(8,4,8,12);roadLine(13,4,13,12);
      roadLine(6,12,6,15);roadLine(13,2,13,4);
      row(4,3,'cs..aa..v');row(14,3,'ss.a');
      row(4,5,'caoa');row(9,5,'uoau');row(14,5,'voj');
      row(4,6,'a..a');row(9,6,'a..u');row(14,6,'s.j');
      row(4,7,'..ss');row(9,7,'aoaa');row(14,7,'s.v');
      row(4,9,'qs.s');row(9,9,'aoua');row(14,9,'scc');
      row(4,10,'..fy');row(9,10,'a..s');row(14,10,'s.v');
      row(4,11,'vv..');row(9,11,'s..m');row(14,11,'.ss');
      row(7,13,'dvy');row(13,13,'a.ss');
      put(2,9,'m');put(18,6,'d');
      station(7,10,'muster',0);station(9,5,'comms',15,30,6);
      station(15,9,'aid',15,30,2);station(16,6,'transport',15);station(4,5,'inspect',15);
    }
    if(id===6) {
      ring(4,3,16,13);roadLine(10,3,10,13);roadLine(4,7,16,7);roadLine(4,10,16,10);
      row(5,4,'uaoaa');row(11,4,'cocvj');
      row(5,5,'a...u');row(11,5,'s...j');
      row(5,6,'a.ssu');row(11,6,'s.aau');
      row(5,8,'q..yy');row(11,8,'s.ssm');
      row(5,9,'aas..');row(11,9,'s...d');
      row(5,11,'cs..a');row(11,11,'u.aas');
      row(5,12,'v..ss');row(11,12,'av.ss');
      station(5,4,'comms',0,30,4);station(15,5,'transport',0);
      station(6,11,'relay',20);station(11,11,'inspect',0,30,5);
      station(9,8,'muster',20);station(13,4,'aid',0,45);
    }
    if(id===7){
      // Selat Quay. Two walkable districts and a tidal canal with three
      // crossings. All of the terrain and effects are ordinary editable lots.
      for(let z=0;z<H;z++){
        const a=z<2||z>14?7:z===5||z===6?8:9;
        const b=z<2||z>14?13:z===10||z===11?12:11;
        for(let x=a;x<=b;x++)put(x,z,'~');
      }
      ring(3,3,17,13);
      roadLine(3,8,17,8);roadLine(7,3,7,13);roadLine(14,3,14,13);
      roadLine(1,8,3,8);roadLine(17,8,19,8);
      row(3,2,'..d.');row(14,2,'ss..');
      row(4,4,'cau');row(4,5,'voa');row(4,6,'..s');row(4,7,'qss');
      row(4,9,'a.a');row(4,10,'ou.');row(4,11,'scs');row(4,12,'v.y');
      row(12,4,'s.');row(12,5,'au');row(12,7,'ss');row(15,4,'aj');
      row(15,5,'oa');row(15,6,'sc');row(15,7,'sm');
      row(15,9,'ss');row(15,10,'au');row(15,11,'oa');row(15,12,'ys');
      row(12,12,'..');put(13,10,'s');put(8,9,'s');put(8,12,'s');
      station(6,12,'muster',0);station(13,5,'comms',15,45,4);
      station(4,4,'aid',15,45,2);station(16,4,'transport',15,45);station(16,10,'inspect',15,45,3);
      const crossing=[at(3,8),at(13,3),at(12,8),at(7,13),at(17,8)];
      const defences=[{kind:'gate',i:at(10,8)},{kind:'ice',i:at(10,3)},{kind:'slow',i:at(10,13)}];
      return readCity({name:presets[id][0],cells:board.join(''),theme:'town',plan,crossing,defences});
    }
    return readCity({name:presets[id][0],cells:board.join(''),theme:'town',plan});
  }
  if(id===3) board.fill('.');
  if(id===2){
    island(9.6,8,9.8,7.8);island(15,11,4.8,4);island(3.4,6,3.5,4);
    board.forEach((c,i)=>{if(c==='f')board[i]='.'});
  }
  if(id===0) {
    island(6.5,7,6.8,6.6); island(4.2,10.8,4.2,4.3); island(9.3,5.2,3.2,5.1);
    island(16.8,8,3.9,5.8); island(17.2,11,2.7,3.6);
    for(let z=3;z<=12;z++){
      for(let x=z===12?3:2;x<=11;x++) put(x,z,'.');
      for(let x=15;x<=18&&z>=4;x++) put(x,z,'.');
      put(13,z,'~');
    }
    for(let z=9;z<=13;z++) put(12,z,'~');
    ring(3,4,11,11); roadLine(7,4,7,11); roadLine(3,7,11,7);
    roadLine(5,7,5,11); roadLine(9,4,9,7);
    ring(15,5,18,11);roadLine(11,5,15,5);roadLine(11,10,15,10);roadLine(15,8,18,8);
    roadLine(7,11,7,13);
  }
  if(id===1) {
    island(4.7,8,5.4,8.2);island(15.3,8,5.4,7.6);island(3,8,3.6,5.7);
    for(let z=3;z<=13;z++) {
      for (let x=2;x<=8;x++) put(x,z,'.');
      for (let x=12;x<=18;x++) put(x,z,'.');
      put(10,z,'~');
    }
    ring(3,4,7,12); ring(13,4,17,12);
    roadLine(3,8,17,8);roadLine(15,4,15,12);
  }
  if(id<2){
    board.forEach((c,i)=>{
      if(road(c) || sea(c) || !adjacent(i).some(j=>road(board[j]))) return;
      const central=id===0 ? Math.hypot(i%W-9,Math.floor(i/W)-5)<3.4 : i%W>12 && i%W<18;
      const dice=rnd();
      board[i]=dice<.135?'p':dice<.23?'f':dice<.29?'.':central?'t':'h';
    });
    const special=id===0 ? [
      [4,5,'q'],[8,8,'m'],[16,10,'d'],[6,12,'k'],[11,12,'k'],[7,12,'r'],
      [2,7,'p'],[6,6,'p'],[10,9,'p'],[8,9,'f'],[10,5,'t'],[8,5,'t'],
      [8,6,'t'],[10,6,'t'],[11,3,'t'],[6,4,'r'],[15,12,'p'],[16,7,'p'],
      [12,14,'l'],[11,14,'f'],[17,2,'l'],[10,12,'h'],[14,11,'h']
    ] : [[4,4,'r'],[4,5,'m'],[2,10,'q'],[16,11,'d'],[8,7,'k'],[12,9,'k'],[19,13,'l']];
    for (const [x,z,c] of special) put(x,z,c);
  }
  return readCity({name:presets[id][0],cells:board.join('')});
}

// Each building is a terminal, never a shortcut. Only actual streets and
// bridges carry traffic. Cache these small graphs by layout on the client.
export function network(cells) {
  const sources=[], targets=[];
  for(let i=0;i<N;i++) {
    if(facility(cells[i])) sources.push(i);
    if(venue(cells[i])) targets.push(i);
  }
  const routes=new Map();
  for(const start of sources) {
    const queue=[start], prev=new Int16Array(N).fill(-1);
    prev[start]=start;
    for(let n=0;n<queue.length;n++) {
      const here=queue[n];
      for(const next of adjacent(here)) {
        if(prev[next]!==-1)continue;
        if(road(cells[next])) {queue.push(next);prev[next]=here}
        else if(here!==start && venue(cells[next])) {
          prev[next]=here;
          const route=[next];let i=here;
          while(i!==start){route.push(i);i=prev[i]}
          route.push(start);
          const list=routes.get(next)||[];
          list.push({from:start,route:route.reverse(),crew:cells[start]});routes.set(next,list);
        }
      }
    }
  }
  const available=new Set(), links=new Set();
  for(const paths of routes.values()) {
    paths.sort((a,b)=>a.route.length-b.route.length || a.from-b.from);
    for(const v of paths) {available.add(v.crew);links.add(v.from)}
  }
  const population=targets.reduce((p,i)=>p+(cells[i]==='t'?460:cells[i]==='h'?84:0),0);
  return {sources,targets,routes,population,available,links};
}
