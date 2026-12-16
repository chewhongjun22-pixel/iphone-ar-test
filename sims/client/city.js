// A city file is just a name and a row-major tile string. No executable content,
// camera position, transient exercise state or multiplayer credentials.
export const W = 21, H = 17, N = W * H, CX = W >> 1, CZ = H >> 1;
export const tiles = {
  '.': 'Meadow', '~': 'Water', f: 'Woodland', r: 'Road', b: 'Bridge',
  h: 'Homes', t: 'Towers', p: 'Park', m: 'Hospital', d: 'Depot', q: 'HQ',
  l: 'Lighthouse', k: 'Port', x: 'Clear'
};
export const palette = ['r','h','t','p','m','d','q','k','f','.','~','l','x'];
export const road = c => c === 'r' || c === 'b';
export const sea = c => c === '~' || c === 'b';
export const venue = c => c === 'h' || c === 't' || c === 'k';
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
  if (!name || typeof cells!=='string' || cells.length!==N || !/^[.~frbhtpmdqlk]+$/.test(cells)) throw Error('Choose a valid Sims city file.');
  return {name,cells};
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
  if (kind==='~' || kind==='.') return kind;
  return sea(before)?before:kind;
}
export function paint(city,kind,indices) {
  if (!palette.includes(kind) || !Array.isArray(indices) || indices.length>N || !indices.every(valid)) throw Error('Invalid building or location.');
  const board=[...city.cells];
  for(const i of indices) board[i]=placed(board[i],kind);
  return {...city,cells:board.join('')};
}
export const presets = [
  ['Port Haven','Harbour city with two bridges'],
  ['Greenbank','River valley with a single crossing'],
  ['Open coast','Empty island for a custom city'],
  ['Blank grid','Flat land from edge to edge']
];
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
