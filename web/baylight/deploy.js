import {cards,hands,names,padNames,towerPad,denied} from './game.js';
import {el,txt,show,tag,chime,notice} from './ui.js';
import {isShow,docks,dockName,tools,validPad,placementError,emptyZone} from './festival.js';
import {drawCard} from './art.js';
import {clamp} from './reach.js';

// A one-line explanation in the existing tray keeps the map unobstructed.
const tips=[
  'One light in 4 seconds',
  'Four drones · One light each',
  'Heavy unit · Pair with Skiff',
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
  let press,current,choice;
  const picker=el('dockPicker');
  const padButtons=docks.map((dock,i)=>{
    const b=tag('button');
    b.dataset.pad=i;
    b.append(tag('b','P'+(i+1)),tag('span',dock.name));
    b.onpointerenter=b.onfocus=()=>locate(i);
    b.onpointerleave=b.onblur=()=>{if(choice?.pad===i)locate()};
    b.onclick=()=>place(i);
    picker.insertBefore(b,el('dockCancel'));
    return b;
  });
  function locate(pad){
    if(!choice||!current)return;
    const {game,me}=current,{card}=choice;
    choice.pad=pad;
    let open=0;
    for(const [i,b] of padButtons.entries()){
      const why=denied(game,me.id,me.team,card,0,i);
      const tower=game.lanes[0].stations[i];
      const hint=why||(tower?.card===card?'Upgrade':tools[card].hint);
      if(!why)open|=1<<i;
      if(b.title!==hint){
        b.title=hint;b.setAttribute('aria-disabled',String(!!why));
        b.setAttribute('aria-label',cards[card].name+' · '+dockName(i)+' · '+hint);
        // A phone cannot hover a disabled dock. Keep the full explanation
        // for taps and assistive tech, and show the reason in the picker.
        const reason=why===emptyZone?'No target':tower&&cards[card].period?
          tower.card===card?'Max level':cards[tower.card].name+' here':
          game.charge[me.team]<cards[card].cost*100?'Charge':'Wait';
        txt(b.lastChild,why?reason:tower?.card===card?'Upgrade':docks[i].name);
      }
    }
    const key=open+'/'+pad;
    if(choice.key===key)return;
    choice.key=key;
    draw.preview({card,team:1,lane:0,pad,choosing:true,open,valid:validPad(pad)&&!!(open&(1<<pad))});
  }
  function clearChoice(){
    if(!choice)return;
    const {slot,before}=choice;
    choice=null;
    hand.children[slot].removeAttribute('aria-pressed');
    delete coach.dataset.hint;txt(coach,before);
    show('dockPicker',false);
    document.body.classList.remove('placing');
    draw.preview(null);
  }
  function select(slot,keyboard=false){
    if(!current||press)return;
    const {me,game}=current;
    if(!(isShow(game)&&me.team===1))return play(slot);
    const same=choice?.slot===slot;
    clearChoice();
    if(same)return;
    const card=hands[me.team][slot];
    const errors=docks.map((_,i)=>denied(game,me.id,1,card,0,i));
    const why=placementError(errors);
    if(why)return notice(why);
    choice={slot,card,before:coach.textContent};
    coach.dataset.hint='';
    txt(coach,cards[card].name+' · Pick a dock'+(tools[card].life?' · '+tools[card].life/10+'s':''));
    hand.children[slot].setAttribute('aria-pressed','true');
    notice('');show('dockPicker',true);
    document.body.classList.add('placing');
    locate();
    if(keyboard)padButtons[errors.findIndex(x=>!x)].focus({preventScroll:true});
  }
  function place(pad){
    if(!choice||!current||!validPad(pad))return;
    const {game,me}=current,{slot,card}=choice;
    const why=denied(game,me.id,1,card,0,pad);
    if(why)return notice(why);
    const restore=picker.contains(document.activeElement);
    clearChoice();
    if(restore)hand.children[slot].focus({preventScroll:true});
    play(slot,0,pad);
  }
  el('dockCancel').onclick=clearChoice;
  function cancel(){
    clearChoice();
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
    const label=!target?'':isShow(game)?team?dockName(target.pad):'Stage':
      names[lane]+(c.period?' · '+padNames[towerPad(game.lanes[lane],c,target.pad)]:'');
    const key=[label,why,press.cancelZone].join('/');
    if(press.key!==key){
      press.key=key;
      ghost.dataset.state=valid?'ready':target?'blocked':'free';
      txt(ghost.lastElementChild,why||label||(press.cancelZone?'Release to cancel':
        isShow(game)?team?'Drop on a dock':'Drop on the route':'Drop on a path'));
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
    const {slot,drag,button,target,why,wasChosen}=press;
    cancel();
    if(drag){
      if(why)notice(why);
      else if(target)play(slot,target.lane,target.pad);
    }else if(!wasChosen&&button.contains(document.elementFromPoint(e.clientX,e.clientY)))select(slot);
  }
  for(const [slot,button] of [...hand.children].entries()){
    button.onpointerdown=e=>{
      if(e.button||!e.isPrimary||press||!current||draw.busy())return;
      const team=current.me.team;
      press={button,slot,team,card:hands[team][slot],x:e.clientX,y:e.clientY,id:e.pointerId,finger:e.pointerType==='touch'};
      press.wasChosen=choice?.slot===slot;
      clearChoice();
      press.before=coach.textContent;
      coach.dataset.hint='';
      txt(coach,isShow(current.game)&&team?cards[press.card].name+' · '+tools[press.card].hint:tips[press.card]);
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove=move;button.onpointerup=up;
    button.onpointercancel=button.onlostpointercapture=e=>{if(press?.id===e.pointerId)cancel()};
    // Native keyboard and assistive-tool activation generates a zero-detail
    // click. Pointer releases (including cancelled drags) are handled above.
    button.onclick=e=>{if(e.detail===0&&!press&&current)select(slot,true)};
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
    select,place,
    get active(){return !!press},
    update(next){
      current=next;
      if(!current||press&&current.me.team!==press.team||choice&&(!isShow(current.game)||!current.me.team))cancel();
      else if(press?.drag)aim();
      else if(choice)locate(choice.pad);
    }
  };
}
