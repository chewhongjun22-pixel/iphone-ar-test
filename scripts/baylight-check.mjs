// Exercise a new, isolated room using the same WebSocket messages as the phones.
// node scripts/baylight-check.mjs http://127.0.0.1:8796
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {newCode} from '../web/js/session.js';
import {PROTOCOL,replay} from '../web/baylight/game.js';
import {open,until} from './race-check.mjs';

export async function checkBaylight(origin,map='reach'){
  const code=newCode(),all=[],players=[];
  const show=map==='marina',lane=i=>show?0:i%3;
  async function connect(options,room=code){
    const c=await open(origin,room,{mode:'baylight',v:options.mode==='race'?1:PROTOCOL,...options});
    all.push(c);
    return c;
  }
  try{
    const old=await connect({role:'watch',create:true,map,v:PROTOCOL-1});
    assert.match(old.errors[0],/Reload/);
    assert.equal(old.state,null);
    const host=await connect({role:'watch',create:true,map});
    assert.equal(host.host,true,host.errors.join(', '));
    const viewer=await connect({role:'watch'});
    assert.equal(viewer.state.map,map);
    assert.equal(viewer.host,false);assert.equal(viewer.resume,undefined);
    const other=await connect({role:'watch',create:true},newCode());
    const wrong=await connect({role:'watch',mode:'race'});
    assert.match(wrong.errors[0],/Baylight/);
    assert.equal(wrong.state,null);
    const phase=(value)=>host.state.phase===value;
    const score=()=>viewer.state.game.score;
    const tick=async n=>until(()=>viewer.state.game.tick>=n,'tick '+n,14000);
    const play=async(i,card,index,pad)=>{
      const p=players[i],before=host.state.game.stats[p.id]?.plays||0;
      const move={type:'play',heat:1,seq:before+1,card,lane:lane(index),pad:show?pad:undefined};
      p.send(move);p.send(move);
      await until(()=>host.state.game.stats[p.id]?.plays===before+1,'play by '+p.me.name);
    };
    viewer.send({type:'demo'});
    await until(()=>viewer.errors.length,'deny guest demo');
    host.send({type:'demo'});
    await until(()=>phase('playing')&&host.state.game.score.sent,'CPU demonstration');
    for(const [i,name] of ['Jun','Ling','Mei','Surya','Alex'].entries()){
      const player=await connect({name,team:i%2});players.push(player);
      assert.deepEqual(player.errors,[]);
      assert.equal(player.state.phase,'lobby');
    }
    const sixth=await connect({name:'Sixth',team:0});
    assert.match(sixth.errors[0],/five/);
    assert.equal(sixth.state,null);
    assert.equal(host.state.demo,false);
    // A room host and each seat can sketch. Spectators read the same world
    // without writing to it, occupying seats or advancing the match clock.
    host.send({type:'mark',heat:1,line:[300,-171,444,-120,296,124]});
    viewer.send({type:'mark',heat:1,line:[0,0]});
    for(const [i,p] of players.entries()){
      p.send({type:'mark',heat:1,line:[i*40,110]});
      p.send({type:'view',heat:1,view:[i*40,110,90,-5]});
    }
    await until(()=>[viewer,host,...players].every(p=>p.state.marks?.length===6&&
      p.state.players.every(u=>u.view)),'six shared drawings and five views');
    assert.deepEqual(viewer.state.marks[0],{id:'watch',line:[300,-171,444,-120,296,124]});
    assert.equal(viewer.state.game.tick,0);
    for(const p of [host,...players])p.send({type:'mark',heat:1,line:[]});
    for(const p of players)p.send({type:'view',heat:1,view:null});
    await until(()=>[viewer,host,...players].every(p=>!p.state.marks.length&&
      p.state.players.every(u=>!u.view)),'return to clean map');
    const ready=async()=>{
      for(const p of players)p.send({type:'ready',ready:true});
      await until(()=>host.state.canStart,'five ready');
    };
    await ready();
    host.send({type:'start'});
    await until(()=>phase('countdown'),'countdown');
    players[2].send({type:'ready',ready:false});
    await until(()=>phase('lobby')&&host.state.players.every(p=>!p.ready),'cancelled countdown');
    await ready();
    players[0].send({type:'start'});
    await until(()=>phase('playing'),'start by first player');
    viewer.send({type:'play',seq:1,heat:1,card:3,lane:1});
    if(show){
      await Promise.all([play(1,3,0,1),play(3,4,0,2)]);
      await Promise.all([play(0,0,0),play(2,1,0)]);
    }else{
      await play(0,0,0);await play(1,3,0);
      await play(2,1,0);await play(3,4,0);
    }
    for(const [i,p] of players.entries())p.send({type:'focus',heat:1,lane:lane(i)});
    await until(()=>viewer.state.players.every((p,i)=>p.focus===lane(i)),'all five lane selections');
    assert.equal(viewer.state.game.lanes.length,show?1:3);
    await until(()=>score().stopped>=5,'defence blocked five drones');
    assert.equal(score().landed,0);
    // Return after the final human on one team drops. CPU control must cede.
    const defence=[1,3];
    for(const i of defence)players[i].close(false);
    await until(()=>host.state.auto[1],'automatic cover');
    for(const i of defence){
      const p=players[i],back=await connect({resume:p.resume});
      assert.equal(back.id,p.id);
      assert.equal(back.me.team,1);
      players[i]=back;
    }
    await until(()=>host.state.auto[1]===false&&viewer.state.players.every(p=>p.online),'returned seats');
    console.log('Demo yielded, five live seats, sixth rejected, spectator isolated, countdown cancelled, five stops and CPU handover.');
    await tick(show?147:74);
    await play(4,1,1);await play(0,0,1);
    await until(()=>show?score().landed===5:score().claimed===1,'first arrivals',10000);
    await tick(show?221:161);
    await play(2,1,2);await play(4,0,2);
    if(show)await play(0,8,0);
    await until(()=>[viewer,host,...players].every(p=>p.state.phase==='results'),'consistent outcome',12000);
    const late=await connect({role:'watch'});
    const {orders,game}=late.state;
    assert.equal(game.winner,0);
    assert.equal(game.score.claimed,show?1:2);
    assert.equal(game.score.saved,5);
    assert.equal(game.score.landed,show?12:10);
    assert.equal(orders.length,show?9:8);
    assert.deepEqual(replay(orders,game.tick,null,map),game);
    assert.equal(other.maxPilots,0);
    for(const p of [host,...players,viewer]){
      assert.deepEqual(p.state.game,game);
      assert.deepEqual(p.state.orders,orders);
      assert.doesNotMatch(JSON.stringify(p.state),/resume|token|private/);
      assert.equal(p.maxPilots,5);
      if(p!==viewer)assert.deepEqual(p.errors,[]);
    }
    viewer.send({type:'rematch'});
    await until(()=>viewer.errors.length===2,'guest rematch rejection');
    assert.equal(viewer.state.phase,'results');
    host.send({type:'rematch',swap:true});
    await until(()=>players.every((p,i)=>p.state.heat===2&&p.state.phase==='lobby'&&p.me.team!==i%2&&!p.me.ready),'swapped rematch');
    assert.ok([host,viewer,...players].every(p=>p.state.map===map));
    assert.equal(other.state.map,'reach');
    assert.equal(other.state.heat,1);
    console.log(JSON.stringify({origin,winner:game.winner,tick:game.tick,actions:orders.length,snapshots:viewer.count,...game.score}));
    console.log('All five players, C3, observer and late replay agree. Side swap reset the board.');
  }finally{for(const p of all)p.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  await checkBaylight(process.argv[2]||'http://127.0.0.1:8796',process.argv[3]);
}
