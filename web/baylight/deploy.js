import {cards,hands,names,padNames,towerPad,denied} from './game.js';
import {el,txt,show,chime,notice} from './ui.js';
import {drawCard} from './art.js';
import {clamp} from './reach.js';

// A one-line explanation in the existing tray keeps the map unobstructed.
const tips=[
  'One light in 4 seconds',
  'Four drones · One light each',
  'Nine layers · Carries three lights',
  'One at a time · Rebuild to upgrade',
  'Tags a group · Rebuild to upgrade',
  'Saves the next three lights',
  'Double speed for 2 seconds',
  'Freezes units while towers work',
  'Three free runners · One light each',
  'Strips three layers from each unit'
];
// A card owns its pointer from press to release. Only the final drop crosses
// the network. No camera turn or change of focus is needed to try a path.
export function deployment(draw,play){
  const hand=el('hand'),ghost=el('dragPiece'),field=el('field');
  const coach=el('coach');
  let press,current;
  function cancel(){
    if(!press)return;
    const {button,id,drag}=press;
    if(coach.hasAttribute('data-hint')){
      txt(coach,press.before);delete coach.dataset.hint;
    }
    press=null;
    if(button.hasPointerCapture(id))button.releasePointerCapture(id);
    if(!drag)return;
    button.classList.remove('lifted');
    document.body.classList.remove('deploying');
    show('dragPiece',false);
    draw.preview(null);
  }
  function aim(){
    const {x,y,card,team}=press,{game,me}=current;
    const target=draw.target(x,y,card,press.target);
    const lane=target?.lane;
    const why=target?denied(game,me.id,team,card,lane,target.pad):'';
    const c=cards[card],valid=!!target&&!why;
    const prev=press.target;
    if(valid&&(lane!==prev?.lane||target.pad!==prev?.pad||press.why))chime('lock');
    press.target=target;press.why=why;
    const label=target?names[lane]+(c.period?' · '+padNames[towerPad(game.lanes[lane],c,target.pad)]:''):'';
    const key=[label,why,press.cancelZone].join('/');
    if(press.key!==key){
      press.key=key;
      ghost.dataset.state=valid?'ready':target?'blocked':'free';
      txt(ghost.lastElementChild,why||label||(press.cancelZone?'Release to cancel':'Drop on a path'));
      draw.preview({card,team,lane,pad:target?.pad,valid});
    }
  }
  function move(e){
    if(!press||press.id!==e.pointerId)return;
    const {clientX:x,clientY:y}=e;
    if(!press.drag){
      if(Math.hypot(x-press.x,y-press.y)<(press.finger?10:5))return;
      press.drag=true;press.tray=hand.getBoundingClientRect();
      const {button,card,team}=press;
      button.classList.add('lifted');
      ghost.className=team?'def':'atk';
      ghost.classList.toggle('finger',press.finger);
      document.body.classList.add('deploying');
      drawCard(ghost.firstElementChild,card);
      notice('');show('dragPiece',true);
    }
    press.x=x;press.y=y;
    const tray=press.tray;
    press.cancelZone=x>=tray.left&&x<=tray.right&&y>=tray.top&&y<=tray.bottom;
    // Keep the piece above the fingertip. Hit-testing is under the finger.
    const left=clamp(x,48,innerWidth-48);
    ghost.style.setProperty('--label-shift',Math.round(clamp(left,78,innerWidth-78)-left)+'px');
    const top=Math.max(press.finger?84:40,y-(press.finger?32:14));
    ghost.style.transform='translate3d('+Math.round(left)+'px,'+Math.round(top)+'px,0) translate(-50%,-100%)';
    aim();
  }
  function up(e){
    if(!press||press.id!==e.pointerId)return;
    move(e);
    const {slot,drag,button,target,why}=press;
    cancel();
    if(drag){
      if(why)notice(why);
      else if(target)play(slot,target.lane,target.pad);
    }else if(button.contains(document.elementFromPoint(e.clientX,e.clientY)))play(slot);
  }
  for(const [slot,button] of [...hand.children].entries()){
    button.onpointerdown=e=>{
      if(e.button||!e.isPrimary||press||!current||draw.busy())return;
      const team=current.me.team;
      press={button,slot,team,card:hands[team][slot],x:e.clientX,y:e.clientY,id:e.pointerId,finger:e.pointerType==='touch'};
      press.before=coach.textContent;
      coach.dataset.hint='';
      txt(coach,tips[press.card]);
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove=move;button.onpointerup=up;
    button.onpointercancel=button.onlostpointercapture=e=>{if(press?.id===e.pointerId)cancel()};
    // Native keyboard and assistive-tool activation generates a zero-detail
    // click. Pointer releases (including cancelled drags) are handled above.
    button.onclick=e=>{if(e.detail===0&&!press&&current)play(slot)};
    button.oncontextmenu=e=>e.preventDefault();
    button.ondragstart=()=>false;
  }
  addEventListener('pointerdown',e=>{
    if(press&&press.id!==e.pointerId){cancel();e.stopPropagation();e.preventDefault()}
  },true);
  addEventListener('keydown',e=>{if(e.key==='Escape')cancel()});
  addEventListener('blur',cancel);
  addEventListener('pagehide',cancel);
  addEventListener('resize',cancel);
  document.addEventListener('visibilitychange',cancel);
  const resize=new ResizeObserver(()=>{if(press?.drag)cancel()});
  resize.observe(field);
  return {
    get active(){return !!press},
    update(next){
      current=next;
      if(!current||press&&current.me.team!==press.team)cancel();
      else if(press?.drag)aim();
    }
  };
}
