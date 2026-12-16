// A shared street diagram and accessible position picker for both board games.
import {W,H,adjacent,address,valid,road,bridge,sea,closedRoad} from './city.js';
import {effects} from './crossing.js';
import {teams} from './flags.js';
import {button} from './icons.js';

export function diagram(city,course,selected=-1,crossing=false,prepared=crossing){
  const scale=20,px=i=>(i%W+.5)*scale,pz=i=>(Math.floor(i/W)+.5)*scale;
  const paths=[],lots=[],bad=[],decks=[];
  for(let i=0;i<city.cells.length;i++){
    const k=city.cells[i],x=px(i),z=pz(i);
    if(sea(k))lots.push('<rect x="'+(x-10)+'" y="'+(z-10)+'" width="20.2" height="20.2" fill="#28667e"/>');
    if(road(k)){
      paths.push('M'+x+' '+z+'h.1');
      for(const j of adjacent(i))if(road(city.cells[j])){
        const segment='M'+x+' '+z+'L'+px(j)+' '+pz(j);
        if(i<j)paths.push(segment);
        if(bridge(k))decks.push(segment);
      }
    }else if(closedRoad(k))bad.push('M'+(x-4)+' '+(z-4)+'l8 8m0 -8l-8 8');
    else if(k==='f')lots.push('<circle cx="'+x+'" cy="'+z+'" r="8" fill="#39534a"/>');
    else if(k!=='.'&&!sea(k))lots.push('<rect x="'+(x-7)+'" y="'+(z-7)+'" width="14" height="14" rx="1" fill="'+('uvq'.includes(k)?'#75928d':'#486160')+'"/>');
  }
  const spots=prepared?(city.defences||[]).map(p=>'<path transform="translate('+px(p.i)+' '+pz(p.i)+')" d="M0 -12 12 0 0 12 -12 0Z" fill="'+effects[p.kind].colour+'" stroke="#122226" stroke-width="3"/>').join(''):'';
  const markers=course.map((i,j)=>{
    const col=crossing?(j===0?'#ffaf65':j===4?'#78f5cd':'#e6fffa'):
      j===0?teams[0].colour:j===4?teams[1].colour:'#ecf9ed';
    return '<g transform="translate('+px(i)+' '+pz(i)+')">'+
      (selected===j?'<circle r="18" stroke="#fff" fill="none" stroke-width="2"/>':'')+
      '<rect x="-13" y="-13" width="26" height="26" rx="'+(j>0&&j<4?13:5)+'" fill="'+col+'" stroke="#12231e" stroke-width="2"/>'+
      '<text y="5" text-anchor="middle" fill="#0a2723" font-size="15" font-weight="bold">'+(crossing?'SABCE':'LABCO')[j]+'</text></g>';
  }).join('');
  return '<svg class="courseMap" viewBox="-7 -7 '+(W*scale+14)+' '+(H*scale+14)+'" aria-hidden="true">'+
    lots.join('')+'<path d="'+paths.join('')+'" fill="none" stroke-width="11" stroke-linecap="round" stroke="#b6d0bf"/>'+
    '<path d="'+decks.join('')+'" stroke-width="7" stroke="#ffcf85"/>'+
    '<path d="'+bad.join('')+'" stroke-width="3" stroke="#ff9964"/>'+spots+markers+'</svg>';
}

export function editCourse(ui,layout,p,issue,crossing,place){
  const {city}=ui.state;
  const names=crossing?['Start','Checkpoint A','Checkpoint B','Checkpoint C','Exit']:
    ['Lion start','Flag A','Flag B','Flag C','Orchid start'];
  const short=crossing?['Start','A','B','C','Exit']:['Lion','A','B','C','Orchid'];
  const ready=layout.length===5,roads=Array.from(city.cells,(c,i)=>road(c)?i:-1).filter(valid);
  ui.show(crossing?'runCourse':'course',crossing?'Set the course':'Set flags & starts',
    '<div class="markerChoices">'+names.map((name,i)=>button('chooseMarker',short[i],'',i===0?'lion':i===4?'orchid':'',
      'aria-label="'+name+'" data-id="'+i+'" aria-pressed="'+(p===i)+'"')).join('')+'</div>'+
    '<button class="miniTerrain pickMap" type="button" aria-label="Set marker on map" '+(!ready?'disabled':'')+'>'+diagram(city,layout,p,crossing)+'</button>'+
    (ready?'<label class="relocate">'+names[p]+'<select id="flagLot">'+roads.map(i=>'<option value="'+i+'" '+(layout[p]===i?'selected':'')+'>'+address(i)+'</option>').join('')+'</select></label>':'')+
    '<p class="note '+(issue?'warn':'')+'">'+(issue||'Select a marker above, then tap an open road. All five positions must connect.')+'</p>'+
    '<div class="row">'+button('autoFlags','Auto place','undo')+button('saveFlags','Save layout','check','primary',issue?'disabled':'')+'</div>');
  const map=document.querySelector('.pickMap');
  map.onclick=e=>{
    const svg=map.firstChild,pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const distance=i=>Math.hypot(pt.x-(i%W+.5)*20,pt.y-(Math.floor(i/W)+.5)*20);
    const nearest=roads.sort((a,b)=>distance(a)-distance(b))[0];
    if(!valid(nearest)||distance(nearest)>19)return ui.warn('Tap one of the light streets.');
    set(nearest);
  };
  document.getElementById('flagLot')?.addEventListener('change',event=>set(Number(event.currentTarget.value)));
  function set(i){
    const old=layout.indexOf(i);
    if(old>=0&&old!==p)layout[old]=layout[p];
    layout[p]=i;place();
  }
}
