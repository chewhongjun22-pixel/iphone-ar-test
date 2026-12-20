// Names match cinema.js. Save names instead of positions so reordering a
// flyover can't give someone a different set of stamps. All artwork is local.
// The five shared discoveries follow ios/Skyport/SkyportApp.swift and SKYPORT.md.
const landmarks=new Map([
  // https://www.arup.com/globalassets/downloads/insights/a/arups-innovation-legacy/arup-innovation-legacy.pdf#page=28
  ['Helix Bridge',['Helix','DNA inspired the two steel spirals around the walkway.',
    'M2 17h20M2 13C7 -2 17 28 22 8M2 8c5 20 15-10 20 5M5 17v3m14-3v3']],
  ['Singapore Flyer',['Flyer','The wheel rises 165 metres, about as high as a 42-storey building.',
    'M20 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 2v8m-8 0h16M6 4l12 12M18 4 6 16M7 22l5-12 5 12']],
  ['Gardens by the Bay',['Gardens','Solar panels on some Supertrees help power the night lights.',
    'M3 5q9-4 18 0-9 6-7 16h-4Q12 11 3 5ZM3 5q9 5 18 0M9 7l3 7 3-7']],
  ['SkyPark',['SkyPark','The rooftop pool stretches 150 metres across the SkyPark.',
    'M2 5q10-3 20 0l-3 3H4ZM5 8 4 20m8-12v12m7-12 1 12M2 20h20']],
  // https://www.marinabaysands.com/guides/exceptional-experiences/marina-bay-sands-architecture.html
  ['ArtScience Museum',['ArtScience','Rain from the lotus-shaped roof feeds a 35-metre waterfall inside.',
    'M2 9q2 11 10 11T22 9l-5 2-1-6-4 5-4-6-1 8ZM7 12l5 8 5-9']],
  // https://www.esplanade.com/visit/explore-and-discover/esplanade-for-tourists
  ['Esplanade',['Esplanade','Over 7,000 aluminium sunshades give the domes their durian spikes.',
    'M2 18Q4-2 14 18ZM10 11q9-10 12 7h-8M5 11l5 7m0-7-5 7m10-9 5 9m-1-7-4 7']],
  ['Merlion Park',['Merlion','The Merlion’s fish body recalls Singapore’s beginnings as a fishing village.',
    'M3 13c1-5 5-4 7-2L8 8l4-3 4 1 2-3 2 5-1 6-5 4-4-3 5-3M2 20q3-3 7 0t7 0 6 0']],
  // National Heritage Board, Singapore River Walk, p. 39
  // https://www.roots.gov.sg/-/media/Roots/Files/singapore-river-walk/nhb_singpaore-river-walk_2018.pdf#page=39
  ['Raffles Place',['Raffles Place','Until 1886, people came to this square to bid on horses.',
    'M2 20h20M4 20V9h5v11m0-11V5l6-3v18m0-9h5v9M12 7v2m0 3v2']],
  // https://www.fullertonhotels.com/the-fullerton-heritage-singapore/properties/clifford-pier
  ['Fullerton Bay',['Fullerton','Red lanterns once guided boats to shore here at Clifford Pier.',
    'M2 15V7l10-4 10 4v8M2 8h20M5 15v-2a3 3 0 0 1 6 0v2m2 0v-2a3 3 0 0 1 6 0v2M2 19q3-2 7 0t7 0 6 0']]
]);
const key='map.stamps.v1';
function icon(path){
  const svgTag=tag=>document.createElementNS?.('http://www.w3.org/2000/svg',tag)??document.createElement(tag);
  const svg=svgTag('svg'),line=svgTag('path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  line.setAttribute('d',path);
  svg.append(line);
  return svg;
}

export function createTourStamps(stops,storage){
  const dock=document.getElementById('mapDock'),pins=document.getElementById('mapPins');
  const tools=dock?.querySelector('.mapTools');
  if(!tools||!pins)return {visit(){},project(){},hit(){return 0}};
  const make=tag=>document.createElement(tag);
  const toggle=make('button'),caption=make('span'),count=make('span');
  const sheet=make('div'),fact=make('p'),book=make('ol');
  toggle.type='button';
  toggle.id='mapStamps';
  caption.textContent='Stamps';
  toggle.append(icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M11 11h1v6m-1 0h3M12 7v.5'),caption,count);
  tools.append(toggle);
  sheet.id='mapStampBook';
  fact.id='mapFact';
  fact.setAttribute('aria-live','polite');
  fact.setAttribute('aria-atomic','true');
  book.setAttribute('role','list');
  book.setAttribute('aria-label','Landmark stamps');
  sheet.append(fact,book);
  dock.append(sheet);
  toggle.setAttribute('aria-controls',sheet.id);
  function expand(open){
    sheet.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.title=open?'Hide facts and stamps':'Show facts and stamps';
    if(open)toggle.setAttribute('aria-describedby',fact.id);
    else toggle.removeAttribute('aria-describedby');
  }
  toggle.onclick=()=>expand(sheet.hidden);
  expand(false);

  const items=[];
  for(const [index,site] of stops.entries()){
    if(!index||!landmarks.has(site.name))continue;
    const [short,detail,path]=landmarks.get(site.name);
    const stamp=make('li'),label=make('span');
    stamp.append(icon(path));
    book.append(stamp);
    label.className='mapPinLabel';
    label.textContent=site.name;
    label.dataset.short=short;
    pins.append(label);
    items.push({site,index,stamp,label,detail});
  }
  const found=new Set();
  try{
    const saved=JSON.parse(storage.read(key));
    if(Array.isArray(saved))for(const {site} of items)if(saved.includes(site.name))found.add(site.name);
  }catch{} // Invalid or blocked storage leaves the book usable for this session.
  const labels=overviewLabels(items,tools,dock);
  function visit(index){
    const selected=items.find(item=>item.index===index);
    if(selected&&!found.has(selected.site.name)){
      found.add(selected.site.name);
      try{storage.save(key,JSON.stringify([...found]))}catch{}
    }
    for(const item of items){
      const {site,stamp}=item,collected=found.has(site.name);
      site.pin.classList.toggle('stamped',collected);
      stamp.classList.toggle('collected',collected);
      stamp.classList.toggle('current',item===selected);
      if(item===selected)stamp.setAttribute('aria-current','location');
      else stamp.removeAttribute('aria-current');
      stamp.title=site.name+(collected?' · Collected':' · Uncollected');
      stamp.setAttribute('aria-label',stamp.title);
    }
    count.textContent=found.size+'/'+items.length;
    toggle.setAttribute('aria-label','Stamps and landmark facts, '+found.size+' of '+items.length+' collected');
    const message=selected?.detail??(found.size===items.length?'You’ve collected every Marina Bay stamp.':
      'Tap a pin or use the arrows to collect a stamp and discover a fact.');
    if(fact.textContent!==message)fact.textContent=message;
    labels.show(index===0,found);
  }
  return {visit,project:labels.project,hit:labels.hit};
}

// Keep the canvas in charge of taps, drags and pinches. The boxes measured
// here are also the hit targets used by selectPin, after its 24px pin test.
function overviewLabels(items,tools,dock){
  let active=false,dirty=true,lastPanel,obstacles=[],order=[];
  const toast=document.getElementById('toast');
  function measure(){
    for(const item of items){
      item.w=item.label.offsetWidth;
      item.h=item.label.offsetHeight;
    }
    obstacles=[tools,dock,toast].filter(el=>el&&!el.hidden).map(el=>el.getBoundingClientRect());
    dirty=true;
  }
  if(globalThis.ResizeObserver){
    const observer=new ResizeObserver(measure);
    for(const el of [tools,dock,toast,...items.map(item=>item.label)])if(el)observer.observe(el);
  }
  function hide(item){
    if(item.box)item.label.style.visibility='hidden';
    item.box=null;
  }
  function show(on,found){
    active=on;
    if(!on){for(const item of items)hide(item);return}
    // Give unvisited places first choice of space, in a stable order.
    order=[...items].sort((a,b)=>Number(found.has(a.site.name))-Number(found.has(b.site.name)));
    dirty=true;
  }
  function project(panel){
    if(!active)return;
    if(!panel){for(const item of items)hide(item);lastPanel=null;return}
    if(panel!==lastPanel){lastPanel=panel;measure()}
    let cx=0,cy=0,n=0;
    for(const item of items){
      const {x,y,pin}=item.site;
      const visible=!pin.hidden&&Number.isFinite(x)&&Number.isFinite(y);
      const px=Math.round(x),py=Math.round(y);
      if(visible!==item.visible||visible&&(item.x!==px||item.y!==py))dirty=true;
      item.visible=visible;item.x=px;item.y=py;
      if(visible){cx+=px;cy+=py;n++}
    }
    if(!dirty)return;
    dirty=false;
    cx/=n||1;cy/=n||1;
    const compact=panel.w<600||panel.h<=540;
    const limit=compact?4:items.length;
    const top=panel.y-panel.height/2,bottom=panel.y+panel.height/2;
    const placed=[];
    for(const item of order){
      const {x,y,w,h,label}=item;
      if(!item.visible||!w||!h||placed.length>=limit||x<7||x>panel.w-7||y<top||y>bottom){hide(item);continue}
      const side=x<cx?'left':'right',end=y<cy?'above':'below';
      const options=Math.abs(x-cx)>Math.abs(y-cy)?[side,end]:[end,side];
      // Reuse the last direction while it fits to avoid flicker during a turn.
      const sides=new Set([item.box?.side,...options,'above','below','left','right']);
      let box;
      for(const dir of sides){
        if(!dir)continue;
        const left=dir==='left'?x-w-25:dir==='right'?x+25:x-Math.round(w/2);
        const t=dir==='above'?y-h-25:dir==='below'?y+25:y-Math.round(h/2);
        const right=left+w,b=t+h;
        if(left<10||right>panel.w-10||t<top||b>bottom)continue;
        const overlaps=r=>left<r.right+7&&right>r.left-7&&t<r.bottom+7&&b>r.top-7;
        if(obstacles.some(overlaps)||placed.some(overlaps))continue;
        if(items.some(p=>p.visible&&p.x>left-25&&p.x<right+25&&p.y>t-25&&p.y<b+25))continue;
        box={left,right,top:t,bottom:b,side:dir};
        break;
      }
      if(!box){hide(item);continue}
      placed.push(box);
      if(!item.box)label.style.visibility='visible';
      if(item.box?.side!==box.side)label.dataset.side=box.side;
      if(item.box?.left!==box.left||item.box?.top!==box.top)
        label.style.transform='translate('+box.left+'px,'+box.top+'px)';
      item.box=box;
    }
  }
  function hit(x,y){
    for(const {box,index} of items){
      if(box&&x>=box.left&&x<=box.right&&y>=box.top&&y<=box.bottom)return index;
    }
    return 0;
  }
  return {show,project,hit};
}
