// node --test tests/handling.mjs
// These are reproducible simulation inputs. The sample rates do not measure
// browser frame rates, phone performance or a physical transmitter.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Flight, ChaseRig, distance } from '../public/js/flight.js';

const rates = [30, 60, 120];
const neutral = { forward: 0, strafe: 0, lift: 0, yaw: 0 };
const field = { around: () => ({ floor: 0, ceiling: Infinity }) };
const create = gentle => new Flight('tag', {}, field, { gentle });
const close = (value, expected, tolerance, label) =>
  assert.ok(Math.abs(value - expected) <= tolerance, label + ': ' + value + ' vs ' + expected);

function hold(flight, hz, seconds, input = {}) {
  const sticks = { ...neutral, ...input };
  for (let i = 0; i < Math.round(seconds * hz); i++) flight.step(1 / hz, sticks);
}

test('web stick travel is radial, drift-free, and bounded through reversals and braking',()=>{
  for(const gentle of [false,true])for(const hz of rates){
    const make=()=>new Flight('tag',{},field,{gentle,pilotControls:true});
    const f=make(),v=gentle?42:68;
    hold(f,hz,.5,{forward:.06,strafe:.06,lift:-.08,yaw:.08});
    assert.equal(f.speed,0);
    assert.equal(f.yaw,0);
    hold(f,hz,.1,{forward:1});
    close(f.speed,gentle?5.67:11.9,.01,'launch');
    hold(f,hz,1.9,{forward:1});
    close(f.speed,v,.025,'cruise');
    const diag=make();
    hold(diag,hz,2,{forward:.8,strafe:.6});
    close(diag.speed,f.speed,.0001,'diagonal speed');
    close(diag.v.x/-diag.v.z,.75,.0001,'diagonal bearing');
    const reverse=make();
    hold(reverse,hz,1.5,{forward:1});
    hold(reverse,hz,.1,{forward:-1});
    assert.ok(reverse.v.z<0,'counterstick first slows the existing motion');
    assert.ok(reverse.pitch<0,'bank into braking thrust');
    hold(reverse,hz,1.5,{forward:-1});
    assert.ok(reverse.v.z>v*.98);
    const z=f.p.z;
    hold(f,hz,.1);
    assert.ok(f.pitch<0);
    hold(f,hz,1.4);
    close(z-f.p.z,gentle?4.33:7.92,.08,'distance to hover');
    assert.equal(f.speed,0);
    close(f.pitch,0,.001,'level in hover');
    hold(f,hz,1,{yaw:1});
    const angle=f.yaw;
    hold(f,hz,1);
    close((angle-f.yaw)*180/Math.PI,gentle?2.96:5.01,.02,'yaw after release');
    assert.equal(f.turn,0);
  }
});

test('Line up holds the centre of a roof a kilometre away and yields to manual yaw',()=>{
  for(const hz of rates){
    const roof={x:-938,y:315,z:-81,radius:40,hold:1.5,points:200};
    const f=new Flight('delivery',{delivery:[roof]},field,{pilotControls:true});
    Object.assign(f.p,{x:125,y:315,z:1});
    f.yaw=0;
    f.face();
    hold(f,hz,2);
    assert.equal(f.align,false);
    close(f.yaw,f.bearing(roof),.00001,'settled bearing');
    let min=Infinity;
    for(let n=0;n<hz*18;n++){
      f.step(1/hz,{...neutral,forward:1});
      min=Math.min(min,f.range);
    }
    assert.ok(min<1.2,'cross-track error '+min);
    f.face();
    hold(f,hz,.1,{yaw:1});
    assert.equal(f.align,false);
    assert.ok(f.turn<0);
  }
});

test('web vertical and horizontal inputs brake independently, even on takeover',()=>{
  for(const hz of rates){
    const a=new Flight('tag',{},field,{pilotControls:true});
    const b=new Flight('tag',{},field,{pilotControls:true});
    for(const f of [a,b]){
      f.v.y=-18;
      hold(f,hz,.5,{lift:1,forward:1});
      assert.ok(f.p.y>130&&f.v.y>26);
    }
    hold(a,hz,1,{lift:1});
    hold(b,hz,1);
    close(a.p.z,b.p.z,.0001,'vertical input cannot extend horizontal braking');
    assert.ok(a.p.y>b.p.y+24);
    assert.equal(a.v.z,0);
    assert.equal(b.speed,0);
  }
});

test('tabletop translation stays on course during yaw and comes to a short, level hover',()=>{
  for(const gentle of [false,true]){
    let reference;
    for(const hz of rates){
      const f=create(gentle),origin={...f.p},travel={x:.6,z:-.8};
      hold(f,hz,2,{travel,yaw:1,lift:1});
      assert.ok(Math.abs(f.yaw)>1);
      close(f.v.x/(-f.v.z),.75,1e-6,'travel direction');
      close(Math.hypot(f.v.x,f.v.z),gentle?36:48,.2,'cruise');
      close(f.v.y,gentle?15:21,.1,'climb');
      assert.ok(Math.abs(f.pitch)+Math.abs(f.roll)>.06);
      const moving={...f.p};
      hold(f,hz,1.5,{travel:{x:0,z:0}});
      assert.ok(f.speed<.02&&Math.abs(f.roll)+Math.abs(f.pitch)<.001);
      const stop=distance(moving,f.p);
      assert.ok(stop>5&&stop<10,'braking distance '+stop);
      close((f.p.x-origin.x)/(origin.z-f.p.z),.75,1e-6,'course');
      if(reference)assert.ok(distance(reference,f.p)<.15);
      reference=f.p;
    }
  }
});

test('the tabletop banks to accelerate, levels out and leans back to brake',()=>{
  const f=create(false),travel={x:0,z:-1};
  hold(f,60,.15,{travel});
  const tilt=f.pitch;
  hold(f,60,1.3,{travel});
  assert.ok(tilt>f.pitch&&f.pitch>0);
  hold(f,60,.15,{travel:{x:0,z:0}});
  assert.ok(f.pitch<0);
  hold(f,60,2,{travel:{x:0,z:0}});
  close(f.pitch,0,.0001,'level');
});

test('Blocked altitude controls explain the roof, overhead deck and flight limits',()=>{
  for(const [floor,ceiling,alt,lift,hint] of [
    [65,Infinity,71,-1,/roof/],
    [0,193,187,1,/deck/],
    [0,Infinity,10,-1,/Minimum/],
    [0,Infinity,380,1,/Maximum/],
  ]){
    const f=new Flight('delivery',{delivery:[{name:'Pier',x:50,y:18,z:20,radius:20,hold:1}]},
      {around:()=>({floor,ceiling})});
    f.p.y=alt;
    hold(f,60,.3,{lift});
    assert.equal(f.p.y,alt);
    assert.match(f.guidance().hint,hint);
    hold(f,60,.8);
    assert.doesNotMatch(f.guidance().hint,hint);
  }
});

test('Chase camera does not flicker into and out of cockpit view along a wall',()=>{
  const flight=create(false),rig=new ChaseRig();
  let wall=14;
  flight.field={around:(x,z)=>({floor:z>=flight.p.z+wall?200:0,ceiling:Infinity})};
  const sample=()=>rig.sample(flight,1/30,0,50,33,false);
  sample();
  assert.equal(rig.obstructed,true);
  wall=18;
  for(let i=0;i<30;i++)sample();
  assert.ok(rig.fraction*50>11);
  assert.equal(rig.obstructed,true);
  wall=30;
  for(let i=0;i<12;i++)sample();
  assert.equal(rig.obstructed,false);
});

for (const gentle of [false, true]) {
  const mode = gentle ? 'Gentle' : 'Standard';
  const horizontal = gentle ? 42 : 68;
  const vertical = gentle ? 21 : 32;
  const dead = gentle ? .10 : .05;

  test(mode + ' stick sweep, braking and yaw inertia at 30, 60 and 120 Hz', t => {
    const traces = rates.map(hz => {
      const f = create(gentle);
      const run = (s, input) => hold(f, hz, s, input);
      const spawn = { ...f.p };
      run(.5, { forward: dead, yaw: -dead, strafe: dead, lift: -dead });
      assert.deepEqual(f.p, spawn);
      assert.equal(f.yaw, 0);

      // Step inputs at 25%, 60% and 100%, then release at cruise speed.
      run(.5, { forward: .25 });
      const quarter = f.speed;
      run(.5, { forward: .6 });
      const cruise = f.speed;
      run(1, { forward: 1 });
      const full = f.speed;
      close(quarter, gentle ? 4 : 10, .25, 'quarter-stick response');
      close(cruise, gentle ? 17.3 : 32.7, .3, 'partial-stick response');
      close(full, horizontal, .25, 'full-stick response');
      const releaseZ = f.p.z;
      run(.5);
      const coast = releaseZ - f.p.z;
      close(coast, gentle ? 4 : 8, .2, 'braking travel in metres');
      assert.ok(f.speed < 1.4, 'must decelerate to a near hover');

      run(1, { yaw: 1 });
      const yaw = f.yaw;
      run(.5);
      const lag = yaw - f.yaw;
      close(lag, gentle ? .13 : .18, .01, 'rotation after release in radians');
      close(f.yaw, gentle ? -1.24 : -2.1, .005, 'settled yaw');
      assert.ok(Math.abs(f.turn) < .02, 'yaw must settle');
      t.diagnostic(hz + ' Hz, ' + full.toFixed(2) + ' m/s, ' + coast.toFixed(2) +
        ' m coast, ' + lag.toFixed(3) + ' rad residual yaw');
      return { quarter, cruise, full, coast, lag };
    });

    for (const key of Object.keys(traces[0])) {
      const samples = traces.map(row => row[key]);
      assert.ok(Math.max(...samples) - Math.min(...samples) < (key === 'coast' ? .11 : .005),
        key + ' depends too strongly on frame rate');
    }
  });

  test(mode + ' normalises diagonal speed, caps lift and limits time jumps', () => {
    for (const hz of rates) {
      const f = create(gentle);
      hold(f, hz, 2, { forward: 1, strafe: 1, lift: 1 });
      close(Math.hypot(f.v.x, f.v.z), horizontal, .01, 'horizontal speed');
      close(f.v.y, vertical, .01, 'vertical speed');
      assert.ok(f.v.x > 0 && f.v.z < 0);
      const before = { ...f.p };
      f.step(10, neutral); // A backgrounded tab should not catch up all ten seconds.
      assert.ok(distance(f.p, before) < 8);
    }
  });
}

for (const hz of rates) {
  test('First flight at ' + hz + ' Hz requires lift, deliberate yaw, approach and a neutral hover', () => {
    const f = new Flight('lesson', {}, field);
    const run = (s, input) => hold(f, hz, s, input);
    const start = { ...f.p };
    f.face();
    run(1, { lift: -1, yaw: 1, forward: 1 });
    assert.deepEqual(f.p, start);
    assert.equal(f.stage, 0);
    assert.equal(f.yaw, 0, 'face assistance must not bypass the exercise');

    run(2, { lift: 1, yaw: 1 });
    assert.equal(f.p.y, 150);
    assert.equal(f.stage, 1);
    assert.equal(f.yaw, 0, 'held yaw must first return to neutral');
    run(.1);
    run(1, { yaw: -1 });
    assert.equal(f.stage, 1, 'turning left must not complete a right turn');
    run(1, { yaw: 1, forward: 1 });
    assert.equal(f.stage, 2);
    assert.equal(f.p.z, start.z, 'held forward must first return to neutral');
    close(f.yaw, f.bearing(f.goal), .001, 'aligned with the hover buoy');

    run(.1);
    run(2, { forward: 1 });
    run(1);
    assert.ok(!f.complete && distance(f.p, f.goal) > f.goal.radius);
    run(4, { forward: 1 });
    assert.ok(!f.complete && distance(f.p, f.goal) <= f.goal.radius);
    assert.equal(f.speed, 0, 'soft stop at the buoy');
    run(.5);
    run(.1, { strafe: 1 }); // An interrupted hold must start over.
    run(.5);
    assert.ok(!f.complete);
    run(.2);
    assert.ok(f.complete);
    assert.equal(f.guidance().progress, 1);
    assert.equal(f.score, 0, 'training gives no mission points');
  });

  test('Chase camera at ' + hz + ' Hz clears walls and overhead decks, then eases out', () => {
    const f = create(false);
    const rig = new ChaseRig();
    const sample = (reduced = false) => rig.sample(f, 1 / hz, 0, 43, 15, reduced);
    // A thin edge catches just the right shoulder of the virtual camera.
    f.field = { around: (x, z) => ({ floor: x > f.p.x + 1 && z > f.p.z + 20 ? 180 : 0, ceiling: Infinity }) };
    const blocked = sample();
    assert.ok(blocked > .3 && blocked * 43 < 20, 'retract on the first obstructed frame');
    f.field = field;
    let previous = blocked;
    for (let i = 0; i < 2 * hz; i++) {
      const current = sample();
      assert.ok(current > previous && current - previous < .1 && current <= 1);
      if (i + 1 === hz / 2) close(current, .92, .01, 'half-second boom recovery');
      previous = current;
    }
    assert.ok(previous > .999);
    f.field = { around: () => ({ floor: 0, ceiling: f.p.y + 8 }) };
    assert.ok(sample(true) < .4, 'reduced motion must still clear the deck');
    rig.reset();
    assert.equal(rig.fraction, 1);
  });

  test('Camera anticipation and field of view at ' + hz + ' Hz respect reduced motion', () => {
    const f = create(false);
    hold(f, hz, 2, { forward: 1, strafe: 1, lift: 1 });
    const position = { ...f.p };
    const rig = new ChaseRig();
    const sample = (reduced = false) => rig.sample(f, 1 / hz, f.yaw, 53, 15, reduced);
    const effects = () => [rig.leadX, rig.leadY, rig.leadZ, rig.fovKick];

    sample();
    assert.ok(rig.fovKick > 0 && rig.fovKick < .8, 'avoid an abrupt FOV jump');
    for (let i = 1; i < hz / 2; i++) sample();
    close(rig.fovKick, 4.13, .02, 'half-second FOV kick in degrees');
    for (let i = 0; i < hz; i++) sample();
    assert.ok(rig.leadX > 0 && rig.leadY > 0 && rig.leadZ < 0);
    assert.ok(rig.fovKick > 4.49 && rig.fovKick <= 4.5);
    assert.deepEqual(f.p, position, 'camera sampling must not move the pilot');

    sample(true);
    assert.deepEqual(effects(), [0, 0, 0, 0]);
    sample();
    assert.ok(rig.fovKick > 0);
    rig.reset();
    assert.deepEqual(effects(), [0, 0, 0, 0]);
    sample(true);
    assert.deepEqual(effects(), [0, 0, 0, 0]);
  });
}
