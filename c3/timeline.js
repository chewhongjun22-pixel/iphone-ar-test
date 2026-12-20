import {clamp,frameIndex,raceHistory,stamp,timeWindow} from './history.js';
import {paintStrip,targetAt} from './strip.js';
export {BayHistory} from './history.js';

const setText=(el,text)=>{if(el.textContent!==text)el.textContent=text};
const text=(name,value)=>{const el=document.createElement(name);el.textContent=value;return el};
const viewports=()=>matchMedia('(min-width:900px) and (min-height:670px)');

export function raceTimeline(parent,gates,colors,inspect,exit){
  let series;
  const display=timeline(parent,{
    expandLive:false,
    seek(ms,event){inspect(frameIndex(series.samples,ms),event?.pilot)},
    exit
  });
  return {
    update(state,frames,reset){
      series=raceHistory(state,frames,gates,colors);
      display.update(series,reset);
    },
    cursor(index){display.cursor(index==null?null:series.samples[index])},
    online:display.online
  };
}

export function timeline(parent,{seek,exit,expandLive=true}){
  const root=document.createElement('section');
  root.className='timeline';root.setAttribute('aria-label','Timeline');
  // Only static markup goes through innerHTML. Names, events and all other
  // room-supplied strings are text nodes.
  root.innerHTML=`
    <div class="tl-head">
      <button type="button" id="tlFold" aria-expanded="false" aria-controls="tlPlot">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 4h5m5 0h6M2 10h10m5 0h1M2 16h2m5 0h9"/><circle cx="9.5" cy="4" r="1.5"/><circle cx="14.5" cy="10" r="1.5"/><circle cx="6.5" cy="16" r="1.5"/></svg>
        Timeline<i></i>
      </button>
      <span class="tl-state"></span>
      <span class="tl-count"></span>
      <div class="tl-tools">
        <button type="button" id="tlKey" aria-expanded="false" aria-controls="tlDrawer">Key</button>
        <button type="button" id="tlList" aria-expanded="false" aria-controls="tlDrawer">List<i></i></button>
        <div class="tl-scale" role="group" aria-label="Time window">
          <button type="button" data-span="15000" aria-pressed="false">15 s</button>
          <button type="button" data-span="30000" aria-pressed="false">30 s</button>
          <button type="button" data-span="0" aria-pressed="true">All</button>
        </div>
      </div>
    </div>
    <canvas id="tlPlot" role="slider" tabindex="0" aria-label="Inspect time on map" aria-orientation="horizontal" hidden></canvas>
    <div class="tl-hint" hidden></div>
    <section id="tlDrawer" hidden>
      <div><strong></strong><button type="button" aria-label="Close timeline details">×</button></div>
      <div class="tl-items"></div>
    </section>`;
  parent.append(root);
  // A failed link can still expose a CSSStyleSheet with no rules. Avoid
  // leaving an unstyled toolbar over the game in that case.
  if(!getComputedStyle(root).getPropertyValue('--tl-ink')){
    root.remove();
    throw Error('Timeline stylesheet unavailable');
  }
  const $=query=>root.querySelector(query),fold=$('#tlFold'),canvas=$('canvas');
  const state=$('.tl-state'),count=$('.tl-count'),hint=$('.tl-hint'),drawer=$('#tlDrawer'),items=$('.tl-items');
  const key=$('#tlKey'),list=$('#tlList'),scale=$('.tl-scale');
  const wide=viewports();
  let choice,open=false,span=0,position=null,plot,data,frame,drag,popup,group,view,prior,connected=true;
  const windowFor=()=>view||timeWindow(data.end,span,position);
  const available=at=>data.first!=null&&at>=data.first&&at<=data.end;
  function close(){
    drawer.hidden=hint.hidden=true;group=popup=prior=null;
    if(items.childElementCount)items.replaceChildren();
    key.setAttribute('aria-expanded','false');list.setAttribute('aria-expanded','false');
  }
  function expand(next){
    if(open===next)return;
    open=next;root.classList.toggle('expanded',open);
    fold.setAttribute('aria-expanded',open);canvas.hidden=!open;
    if(!open){close();drag=null}
    schedule();
  }
  function adapt(){expand(choice??(wide.matches&&!!(expandLive&&data?.live||data?.final)))}
  fold.onclick=()=>{choice=!open;adapt()};
  wide.onchange=()=>{choice=undefined;adapt()};
  function schedule(){
    if(!frame&&open)frame=requestAnimationFrame(paint);
  }
  function paint(){
    frame=0;
    if(!data||!open||!root.clientWidth)return;
    const win=windowFor();
    const events=data.events.filter(e=>e.at>=win.from&&e.at<=win.to);
    plot=paintStrip(canvas,{...data,connected},win,position);
    const delayed=data.first==null||data.first>500;
    const status=position!=null?'Replay':data.live?(connected?'Live':'Offline'):data.final?'Final':'Ready';
    root.dataset.state=status;
    setText(state,status);
    const summary=events.length+' event'+(events.length===1?'':'s')+(span?' in '+span/1000+' s':'');
    const note=delayed&&data.end?(data.first==null?'No map recorded':'Map from '+stamp(data.first,1)):data.subject;
    setText(count,summary+'  ·  '+note);
    canvas.setAttribute('aria-disabled',data.first==null);
    canvas.setAttribute('aria-valuemin',(data.first??0)/1000);
    canvas.setAttribute('aria-valuemax',data.end/1000);
    canvas.setAttribute('aria-valuenow',(position??data.end)/1000);
    canvas.setAttribute('aria-valuetext',status+' '+stamp(position??data.end,1)+', '+summary);
    if(popup)renderDrawer(events);
  }
  const resize=new ResizeObserver(schedule);
  resize.observe(root);
  document.fonts.ready.then(schedule);

  function openDrawer(mode,entries){
    close();popup=mode;group=entries;
    drawer.hidden=false;
    (mode==='key'?key:list).setAttribute('aria-expanded','true');
    items.scrollTop=0;schedule();
  }
  function renderDrawer(events){
    const selected=group||events;
    const token=popup==='key'?popup:[popup,selected.length,selected[0]?.id,selected.at(-1)?.id,data.first,data.final].join('/');
    if(prior===token)return;
    prior=token;
    const nodes=[],current=new Map([...items.querySelectorAll('button')].map(b=>[b.dataset.event,b]));
    // A spectator reading older splits shouldn't lose their place when
    // the live room prepends events. Keep their row and keyboard focus.
    const top=items.getBoundingClientRect().top;
    const anchor=items.scrollTop>0?[...current.values()].find(el=>el.getBoundingClientRect().bottom>top):null;
    const oldY=anchor?.getBoundingClientRect().top;
    const heading=drawer.querySelector('strong');
    if(popup==='key'){
      heading.textContent='Timeline key';
      for(const [shape,name] of data.key){
        const row=document.createElement('p'),glyph=document.createElement('i');
        glyph.className=shape;row.append(glyph,name);nodes.push(row);
      }
      nodes.push(text('p','Grey bars show the number of '+(data.unit==='frames'?'recorded map frames':'events')+' in each interval.'));
      const keys=matchMedia('(pointer:coarse)').matches?'':' Use the arrow keys for one-second steps.';
      nodes.push(text('p','Tap a mark or drag the timeline to review the map.'+keys));
    }else{
      heading.textContent=group?'Events at '+stamp(group[0].at,1)+
        (group.at(-1).at===group[0].at?'':' – '+stamp(group.at(-1).at,1)):'Events · '+selected.length;
      if(!selected.length)nodes.push(text('p',data.events.length?'No events in this window.':data.empty));
      if(data.first==null&&data.end)nodes.push(text('p','No positions were recorded on this screen.'));
      else if(data.first>500)nodes.push(text('p','Map recording starts at '+stamp(data.first,1)+'.'));
      for(const event of [...selected].reverse()){
        let btn=current.get(String(event.id));
        if(!btn){
          btn=document.createElement('button');
          const glyph=document.createElement('i');
          glyph.className=event.shape;glyph.style.color=event.color;
          btn.type='button';btn.dataset.event=event.id;
          btn.append(text('span',stamp(event.at,2)),glyph,text('b',event.title));
          btn.onclick=()=>{close();jump(event.at,event);canvas.focus({preventScroll:true})};
        }
        btn.disabled=!available(event.at);
        nodes.push(btn);
      }
    }
    const keep=new Set(nodes);
    for(const node of [...items.children])if(!keep.has(node))node.remove();
    nodes.forEach((node,i)=>{
      if(items.children[i]!==node)items.insertBefore(node,items.children[i]||null);
    });
    if(anchor?.isConnected)items.scrollTop+=anchor.getBoundingClientRect().top-oldY;
  }
  drawer.querySelector('button').onclick=()=>{const button=popup==='key'?key:list;close();button.focus()};
  key.onclick=()=>popup==='key'?close():openDrawer('key');
  list.onclick=()=>popup==='list'?close():openDrawer('list');
  scale.onclick=e=>{
    const button=e.target.closest('[data-span]');
    if(!button)return;
    span=Number(button.dataset.span);view=null;close();
    for(const b of scale.children)b.setAttribute('aria-pressed',b===button);
    schedule();
  };
  document.addEventListener('pointerdown',e=>{if(popup&&!root.contains(e.target))close()});
  root.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    if(popup){const button=popup==='key'?key:list;close();button.focus()}
    else if(position!=null)exit();
    else {choice=false;adapt();fold.focus()}
    e.stopPropagation();
  });
  function jump(at,event){
    if(data?.first==null)return;
    seek(clamp(at,data.first,data.end),event);
  }
  canvas.onkeydown=e=>{
    if(data?.first==null)return;
    const at=position??data.end;
    const targets={ArrowLeft:at-1000,ArrowRight:at+1000,ArrowDown:at-1000,ArrowUp:at+1000,
      PageDown:at-10000,PageUp:at+10000,Home:data.first,End:data.end};
    if(!Object.hasOwn(targets,e.key))return;
    e.preventDefault();e.stopPropagation();view=null;
    if(e.key==='End'){
      if(position!=null)exit();
    }else if(position!=null||targets[e.key]<data.end)jump(targets[e.key]);
  };
  function pointer(e){
    const rect=canvas.getBoundingClientRect();
    const x=e.clientX-rect.left,y=(e.clientY-rect.top)*plot.h/rect.height;
    const hit=targetAt(plot,x,y),at=hit.at;
    const item=hit.items?.[0];
    const note=hit.count!=null?hit.count+' '+data.unit:hit.items?.length>1?hit.items.length+' events':item?.title;
    const time=hit.count!=null?stamp(hit.start,1)+' – '+stamp(hit.stop,1):stamp(at,2);
    hint.textContent=at>data.end?'Ahead of play':time+(note?'  ·  '+note:'')+(!available(at)?'  ·  No map recorded':'');
    hint.style.left=clamp(x,0,rect.width)+'px';hint.hidden=false;
    const half=hint.offsetWidth/2+6;
    hint.style.left=clamp(x,half,rect.width-half)+'px';
    return hit;
  }
  canvas.onpointerdown=e=>{
    if(!plot||e.button!==0||drag)return;
    close();canvas.setPointerCapture(e.pointerId);
    const hit=pointer(e);
    drag={id:e.pointerId,start:e.clientX,hit,moved:false};
    view={from:plot.from,to:plot.to};
  };
  canvas.onpointermove=e=>{
    if(!plot||popup||drag&&drag.id!==e.pointerId)return;
    if(!drag){if(e.pointerType!=='touch')pointer(e);return}
    if(Math.abs(e.clientX-drag.start)>3)drag.moved=true;
    if(drag.moved){
      const rect=canvas.getBoundingClientRect();
      const f=clamp((e.clientX-rect.left-plot.left)/(plot.right-plot.left),0,1);
      const at=Math.round(plot.from+f*(plot.to-plot.from));
      hint.hidden=true;
      jump(at);
    }
  };
  canvas.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    const {moved,hit}=drag;
    drag=null;hint.hidden=true;
    if(!moved&&hit.items?.length>1)openDrawer('group',hit.items);
    else if(!moved&&available(hit.at))jump(hit.at,hit.items?.[0]);
    if(position==null)view=null;
  };
  canvas.onpointerleave=()=>{hint.hidden=true};
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(drag?.id===e.pointerId){drag=null;hint.hidden=true;view=null;schedule()}
  };
  return {
    update(series,reset=false){
      if(reset){
        close();position=null;drag=view=null;
        if(!series.live&&!series.final)choice=undefined;
      }
      data=series;adapt();schedule();
    },
    cursor(ms){
      if(!drag&&(ms==null||view&&(ms<view.from||ms>view.to)))view=null;
      position=ms;schedule();
    },
    online(value){connected=value;schedule()}
  };
}
