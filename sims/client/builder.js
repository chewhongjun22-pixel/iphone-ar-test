import {address,defenceKinds,road} from './city.js';
import {courseFor,effects,openStreets} from './crossing.js';
import {icon} from './icons.js';
import {DECK} from './model.js';

const $=id=>document.getElementById(id);
const piece=(id,label,attrs)=>'<button '+attrs+'><span class="model">'+icon(id)+'</span>'+label+'</button>';
export const preparing=tool=>tool.startsWith('defence:');
export const firstPiece=city=>defenceKinds.find(k=>!city.defences?.some(p=>p.kind===k))||defenceKinds[0];

export function defenceButton(){
  $('defenceTools').innerHTML=piece('undo','Build','data-do="build" aria-label="Back to build tools"')+
    '<span class="sep"></span>'+defenceKinds.map(k=>piece(k,effects[k].name+'<small hidden></small>',
      'data-do="prepare" class="'+k+'" data-effect="'+k+'" title="'+effects[k].tip+'"')).join('')+
    piece('erase','Remove','data-do="prepare" data-effect="remove" aria-label="Remove a defence"')+
    '<span class="sep"></span>'+piece('play','Play','data-do="crossing" aria-label="Play Crossing"');
  return piece('shield','Defence<small hidden></small>','data-do="defendCity" id="openDefence" aria-label="Defence" title="Prepare Crossing defences"');
}

export function buildHint(city,tool,available){
  const kind=tool.slice(8),item=city.defences?.find(p=>p.kind===kind);
  if(kind==='remove')return city.defences?.length?'Tap a defence to remove it':'No defences placed';
  if(!available)return [...city.cells].some(road)?'Connect more roads to the start':'Choose Build and lay a road first';
  const tip={gate:'Blocks for 6.5s',ice:'Pauses for 3.5s',slow:'Slows 3 steps'}[kind];
  return '<b>'+tip+'</b> · Tap a dot to '+(item?'move':'place');
}

// These markers are projected on the same plane as the picking targets.
// The host and co-planners see exactly the same saved layout between rounds.
export class BuildOverlay{
  key='';
  free=new Set();
  occupied=new Set();
  marks=[];
  sync(city,tool,visible,host){
    const layer=$('defenceLayer'),editing=preparing(tool);
    const list=city.defences||[];
    if($('openDefence')){
      const count=$('openDefence').querySelector('small');
      count.hidden=!list.length;count.textContent=list.length;
      $('defenceTools').querySelector('[data-do=crossing]').hidden=!host;
      for(const b of $('defenceTools').querySelectorAll('[data-effect]')){
        const kind=b.dataset.effect,where=list.find(p=>p.kind===kind);
        b.setAttribute('aria-pressed',String(tool==='defence:'+kind));
        if(kind==='remove')continue;
        const place=b.querySelector('small');
        place.hidden=!where;place.textContent=where?address(where.i):'';
        b.setAttribute('aria-label',effects[kind].name+(where?' at '+place.textContent:''));
      }
    }
    layer.hidden=!visible||!editing&&!list.length;
    if(layer.hidden){this.key='';return}
    const key=JSON.stringify([tool,list,editing&&city.cells,editing&&city.crossing]);
    if(this.key===key)return;
    this.key=key;
    const course=editing?courseFor(city):[];
    const streets=course.length?openStreets(city.cells,course[0]):Array.from(city.cells,(k,i)=>road(k)?i:-1).filter(i=>i>=0);
    this.occupied=new Set(list.map(p=>p.i));
    this.free=new Set(streets.filter(i=>!course.includes(i)&&!this.occupied.has(i)));
    const dots=editing&&tool!=='defence:remove';
    layer.innerHTML=(dots?'<svg width="100%" height="100%"><path id="buildDots" stroke-linecap="round"/></svg>':'')+
      course.map((i,j)=>'<span class="buildMark" data-plot="'+i+'">'+['S','A','B','C','E'][j]+'</span>').join('')+
      list.map(p=>'<span class="crossPad prepared '+p.kind+'" data-plot="'+p.i+'">'+icon(p.kind)+'</span>').join('');
    this.dots=$('buildDots');
    this.marks=Array.from(layer.querySelectorAll('[data-plot]'));
  }
  valid(tool,i){return (tool==='defence:remove'?this.occupied:this.free).has(i)}
  project(scene){
    if($('defenceLayer').hidden||scene.walk)return;
    if(this.dots){
      let path='';
      for(const i of this.free){
        const [x,y]=scene.project(i,DECK+.016);
        if(x>0&&x<scene.w&&y>0&&y<scene.h)path+='M'+Math.round(x)+' '+Math.round(y)+'h.01';
      }
      this.dots.setAttribute('d',path);
    }
    for(const node of this.marks){
      const [x,y]=scene.project(+node.dataset.plot,DECK+.016);
      node.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0)';
    }
  }
}
