import test from 'node:test';
import assert from 'node:assert/strict';
import {BayHistory,buckets,clusters,frameIndex,interval,raceHistory,stamp,timeWindow} from '../c3/history.js';
import {targetAt} from '../c3/strip.js';
import {cpu,replay,state,step,STEP} from '../web/baylight/game.js';
import {clock} from '../web/js/session.js';

test('the elapsed ruler handles the start, live windows and review near either edge',()=>{
  assert.deepEqual(timeWindow(0,0),{from:0,to:1000});
  assert.deepEqual(timeWindow(9050,15000),{from:0,to:15000});
  assert.deepEqual(timeWindow(90000,15000),{from:75000,to:90000});
  assert.deepEqual(timeWindow(90000,30000,40000),{from:25000,to:55000});
  assert.deepEqual(timeWindow(90000,30000,100),{from:0,to:30000});
  assert.deepEqual(timeWindow(90000,30000,89900),{from:60000,to:90000});
  for(const ms of [0,4,5,10,54975,59001,59994,59995,60000,120017,239999]){
    assert.equal(stamp(ms,2),clock(ms));
  }
  const ticks=interval(8760,38760,200);
  assert.deepEqual(ticks,[10000,20000,30000]);
});

test('the track bars include both end points and only count visible samples once',()=>{
  const bins=buckets([100,1000,1000,1249,1250,1500,2000,2001],1000,2000,500);
  assert.deepEqual(bins,{size:250,counts:[3,1,1,1],max:3});
  assert.deepEqual(buckets([],0,1000,400).counts,[0,0,0,0]);
  const plot={...bins,from:1000,to:2000,left:80,right:580,axis:80,row:20,marks:[]};
  assert.deepEqual(targetAt(plot,580,76),{start:1750,stop:2000,at:2000,count:1});
  assert.equal(targetAt(plot,0,12).at,1000);
  assert.equal(targetAt(plot,590,12).at,2000);
});

test('crowded marks expose all actions and the entire label is a target',()=>{
  const events=[0,1000,1001,1002,1400,2010].map((at,id)=>({at,id}));
  const grouped=clusters(events,1000,2000,400);
  assert.deepEqual(grouped.map(g=>g.items.length),[3,1]);
  assert.deepEqual(grouped.map(g=>g.x),[0,160]);
  const marks=[{lo:75,hi:125,y:18,items:grouped[0].items}];
  const plot={from:1000,to:2000,left:80,right:480,axis:80,row:20,marks};
  assert.deepEqual(targetAt(plot,120,18),{at:1000,items:events.slice(1,4)});
  assert.deepEqual(targetAt(plot,120,38),{at:1100});
});

test('race lanes preserve seat colours, times and retirements despite a change of leader',()=>{
  const gates=[{name:'Pier'},{name:'Finish'}],colors=['orange','cyan','green'];
  const players=[
    {name:'Blue',id:'b',seat:1,splits:[1200,4095],finish:4095},
    {name:'Sun',id:'s',seat:0,splits:[901],dnf:true,retiredAt:2450},
    {name:'Park',id:'g',seat:2,splits:[],dnf:true}
  ];
  const heat={startAt:5000,now:28400,phase:'results',endAt:10000,players};
  const frames=[7900,8100,9120,10400].map(now=>({now,startAt:5000}));
  const series=raceHistory(heat,frames,gates,colors);
  assert.equal(series.end,5000);
  assert.equal(series.first,2900);
  assert.deepEqual(series.samples,[2900,3100,4120,5000]);
  assert.equal(frameIndex(series.samples,4095),2);
  assert.equal(frameIndex(series.samples,3100),1);
  assert.equal(frameIndex(series.samples,5),0);
  assert.equal(frameIndex([],0),-1);
  assert.deepEqual(series.lanes.map(l=>[l.name,l.color,l.until]),
    [['Sun','orange',2450],['Blue','cyan',4095],['Park','green',5000]]);
  assert.deepEqual(series.events.map(e=>[e.row,e.at,e.shape]),[
    [0,901,'dot'],[1,1200,'dot'],[0,2450,'square'],[1,4095,'diamond'],[2,5000,'square']
  ]);
  assert.match(series.events[3].label,/0:04\.10/);
  const late=raceHistory(heat,[],gates,colors);
  assert.deepEqual(late.samples,[]);
  assert.equal(late.first,null);
  assert.deepEqual(late.events,series.events);
  assert.equal(raceHistory({...heat,phase:'racing',now:9150},[],gates,colors).events.length,4);
});

test('C3 passes the actual festival gusts into the results replay',()=>{
  const game=state('marina'),gusts=[[105,145],[311,361],[590,650]];
  game.lanes[0].gusts=gusts;
  let received;
  const history=new BayHistory({step:STEP,replay(...args){received=args[4]}});
  history.record({map:'marina',heat:1,startAt:5000,phase:'results',game,orders:[]});
  assert.equal(received,gusts);
});

for(const map of ['marina','reach'])test(map+' preserves local playback, recovers a late join and clears on rematch',()=>{
  const game=state(map),orders=[],events=new Map();
  const info={map,heat:1,startAt:5000,phase:'playing'};
  const source=new BayHistory({step:STEP,replay,describe:(_,e)=>e.text});
  let first;
  while(game.winner===null&&game.tick<1000){
    cpu(game,orders,0,17);cpu(game,orders,1,17);
    step(game);
    for(const event of game.events)events.set(event.id,event.t*STEP);
    if(game.tick>230&&game.tick%2===0){
      const snapshot={...info,game:structuredClone(game)};
      const a=source.record(snapshot),b=source.record(snapshot);
      assert.equal(a.first,232*STEP);
      assert.equal(a.events.length,b.events.length);
      assert.equal(source.times.length,(game.tick-230)/2);
      first??=snapshot.game;
    }
  }
  assert.notEqual(game.winner,null);
  assert.equal(source.at(10),first);
  assert.equal(source.at(232*STEP+1).tick,234);
  const final={...info,phase:'results',game,orders};
  const complete=source.record(final);
  assert.equal(source.frames.length,0);
  assert.equal(complete.end,game.tick*STEP);
  assert.equal(complete.first,0);
  assert.equal(complete.events.length,events.size);
  assert.deepEqual(complete.samples,[...events.values()].sort((a,b)=>a-b));
  assert.ok(complete.events[0].at<first.tick*STEP);
  assert.equal(complete.events.at(-1).at,complete.end);
  assert.equal(complete.events.at(-1).row,3);
  assert.deepEqual(new Set(complete.events.map(e=>e.id)),new Set(events.keys()));
  assert.deepEqual(source.record(final).events,complete.events);
  const next=source.record({...info,phase:'lobby',heat:2,startAt:0,game:state(map)});
  assert.equal(next.events.length,0);
  assert.equal(source.complete,false);
  assert.equal(source.at(0),undefined);
});
