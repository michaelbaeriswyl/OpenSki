import {stepRun} from '../../src/physics/run.js';
import assert from 'node:assert/strict';
import {advance,start} from '../../src/physics/physics.js';
import {collider} from '../../src/physics/collision.js';
import {full,rad} from '../../src/world/terrain.js';

const dt=1/120;
const near=(a,b,e=1e-7)=>assert.ok(Math.abs(a-b)<e,a+' differs from '+b);
const plane=(gz=0,gx=0)=>({
  height:(x,z)=>1500+(x-3000)*gx+(z-3000)*gz,
  slope:()=>({gx,gz,bearing:Math.atan2(-gx,gz)}),
  obstacle:()=>''
});
function begin(land,v,heading=0){
  return {...start(land,{x:3000,z:3000,heading}),v};
}
function tick(land,s,n,input={}){
  for(let i=0;i<n;i++)advance(land,full,s,{turn:0,brake:false,tuck:false,...input},dt);
  assert.ok(Number.isFinite(s.x+s.y+s.z+s.v+s.vy+s.course+s.heading+s.slip));
}
function edgeTests(){
  const flat=plane(),hill=plane(.5);
  const parked=begin(flat,0);
  tick(flat,parked,120,{turn:1});
  near(parked.v,0);near(parked.travel,0);
  assert.ok(parked.heading>35*rad&&parked.heading<65*rad,'no controlled stationary pivot');
  const slow=begin(hill,6),fast=begin(hill,26);
  for(const s of [slow,fast])tick(hill,s,90,{turn:1});
  assert.ok(fast.heading>fast.course&&fast.course>0);
  assert.ok(fast.skid>.5&&slow.skid<.1);
  assert.ok(fast.slip>slow.slip+.1);
  const coast={...fast};
  tick(hill,fast,120);
  assert.ok(Math.abs(fast.slip)<.01,'momentum did not realign');
  tick(hill,coast,120,{brake:true});
  assert.ok(coast.v<fast.v-6);
  const stop=begin(flat,18);
  for(let i=0;i<480;i++){
    const v=stop.v;
    tick(flat,stop,1,{turn:1,brake:true});
    assert.ok(stop.v<=v,'braking added energy');
  }
  near(stop.v,0);
  // Locking an edge while braking must not leave kinetic friction at rest.
  const easy=plane(Math.tan(Math.PI/12)),restart=begin(easy,20);
  tick(easy,restart,60,{turn:1});
  tick(easy,restart,180,{turn:1,brake:true});
  tick(easy,restart,480,{brake:true});
  near(restart.v,0);
  const {heading,travel}=restart;
  assert.ok(Math.cos(heading)<0,'braking turn must stop pointing uphill');
  tick(easy,restart,720);
  near(restart.heading,heading);near(restart.travel,travel);
  tick(easy,restart,180,{turn:-1});
  tick(easy,restart,720);
  assert.ok(restart.v>6,'stalled after turning back downhill');
  const downhill=begin(easy,0);
  tick(easy,downhill,120,{brake:true});
  tick(easy,downhill,720);
  assert.ok(downhill.v>6,'stalled after brake release facing downhill');
  const uphill=begin(hill,0,Math.PI);
  tick(hill,uphill,600,{turn:1});
  assert.ok(uphill.travel>1,'uphill drop got stuck');
}

function glideTests(){
  // Independent solution of dv/dt=A-Bv² for a constant grade, including
  // the integrated path length. Check every sample through acceleration.
  let speed=0,distance=0;
  for(const deg of [8,15,25,35])for(const packed of [0,1]){
    const angle=deg*Math.PI/180,land={...plane(Math.tan(angle)),packed:()=>packed};
    const a=9.81*Math.sin(angle)-.36+.14*packed,b=.009-.00135*packed;
    const s=begin(land,0);
    for(let i=1;i<=960;i++){
      tick(land,s,1);
      const u=i*dt*Math.sqrt(a*b);
      speed=Math.max(speed,Math.abs(s.v-Math.sqrt(a/b)*Math.tanh(u)));
      distance=Math.max(distance,Math.abs(s.travel-Math.log(Math.cosh(u))/b));
    }
  }
  console.log('Glide peak speed and distance errors',speed,'m/s',distance,'m');
  assert.ok(speed<.0001&&distance<.0002,'glide acceleration bias');

  // Check the entire trajectory rather than only the final position
  // where opposing turn errors can cancel.
  const hill=plane(Math.tan(25*Math.PI/180));
  for(const sport of ['ski','board']){
    const a={...begin(hill,10),sport},b={...a};
    let gap=0,yaw=0;
    for(let i=0;i<240;i++){
      const input={turn:i<60?1:i<180?-1:1,tuck:false,brake:false};
      advance(hill,full,a,input,1/60);
      for(let j=0;j<4;j++)advance(hill,full,b,input,1/240);
      gap=Math.max(gap,Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z));
      yaw=Math.max(yaw,Math.abs(a.heading-b.heading)*180/Math.PI);
    }
    console.log(sport,'linked turns, peak 60 vs 240 Hz deviation',gap,'m',yaw,'degrees');
    assert.ok(!a.end&&!b.end&&a.travel>30&&b.travel>30);
    assert.ok(gap<.05&&yaw<.25,'inconsistent linked turns');
  }
}

function flightTests(){
  const flat=plane(),rider=begin(flat,14);
  tick(flat,rider,1,{jump:true});
  const control={...rider};
  tick(flat,rider,36,{turn:1,tuck:true,brake:true,jump:true});
  tick(flat,control,36);
  for(const field of ['x','y','z','v','vy','air','travel','course'])near(rider[field],control[field]);
  const t=37*dt;
  near(rider.z,3000-14*t);
  near(rider.air,2.55*t-.5*9.81*t*t);
  near(.5*rider.v**2+9.81*rider.air,.5*(14**2+2.55**2));
  tick(flat,rider,26);
  near(rider.air,0);
  near(rider.impact,2.55,.001);
  // The remaining fraction of the final tick includes brake pressure.
  near(control.flat,14);
  assert.ok(rider.v<14&&rider.v>13.96);
  tick(flat,control,26);
  near(control.v,14-(63*dt-2*2.55/9.81)*(.36+.009*14**2),.001);
  near(rider.descent,2.55**2/(2*9.81),.001);

  // Land obliquely. Incoming velocity projected onto the plane gains a
  // downhill component. The normal component must leave the speed budget.
  const bank=plane(0,.5),s=begin(bank,0);
  Object.assign(s,{air:.03,flat:10,vy:-4,v:Math.hypot(10,4)});
  tick(bank,s,1);
  near(s.air,0);
  assert.ok(s.course<-.12&&s.v<Math.hypot(10,4));
  near(s.impact,Math.sqrt(4**2+2*9.81*.03)/Math.hypot(1,.5),.002);
}

function sweepTests(land){
  const trees=[];
  trees[0]={x:7,z:7,y:0,h:10};
  const a=Math.PI/4;
  const huts=[{x:21,z:7,c:Math.cos(a),s:Math.sin(a),w:5,d:3,y:5}];
  const sweep=collider(huts,[[14,7]],trees,(x,z)=>x===31&&z===7,()=>0);
  const hit=sweep(1,7,32,0,0,0);
  assert.equal(hit.kind,'Tree');
  near(hit.fraction,(7-.78-1)/32);
  assert.equal(sweep(10,7,17,0,0,0).kind,'Lift tower');
  assert.equal(sweep(27,7,-20,0,0,0).kind,'Building');
  assert.equal(sweep(31,5.9,-2,2,0,0).kind,'Lake');
  assert.equal(sweep(1,7,35,0,15,0),undefined);
  assert.equal(sweep(7,7,0,0,12,-5).kind,'Tree');
  near(sweep(7,7,0,0,12,-5).fraction,.4);
  assert.equal(sweep(1,7.781,10,0,0,0),undefined);
  for(let i=0;i<40;i++){
    const z=7-.778,x=6.75+i*.25/40;
    assert.equal(sweep(x,z,.25,0,0,0).kind,'Tree');
  }
  const tree=land.trees.find(t=>t&&land.obstacle(t.x,t.z)==='Tree');
  assert.equal(land.sweep(tree.x,tree.z-1,0,2,tree.y,0).kind,'Tree');
  assert.equal(land.sweep(4034.6,3458.9,0,2,land.height(4034.6,3459.9),0).kind,'Lift tower');
  const [x,z]=land.buildings[0];
  assert.equal(land.sweep(x,z,0,0,land.height(x,z),0).kind,'Building');
  assert.equal(land.sweep(1960,2780,0,0,1045,0),undefined);
  // Cross every dry/wet cell edge by 6 cm on each side. The rendered
  // triangulated surface and the wet cell center can differ in elevation.
  let crossings=0;
  for(let i=0;i<land.water.length;i++){
    if(!land.water[i])continue;
    const x=2*(i%3000)+1,z=2*Math.floor(i/3000)+1;
    for(const [a,b] of [[0,1],[0,-1],[1,0],[-1,0]]){
      if(land.lake(x+2*a,z+2*b))continue;
      const u=x+1.06*a,v=z+1.06*b,y=land.height(u,v),dx=-a*.12,dz=-b*.12;
      const contact=land.sweep(u,v,dx,dz,y,land.height(u+dx,v+dz)-y,true);
      assert.notEqual(contact?.kind,'Lake','ice blocked shoreline');
      crossings++;
    }
  }
  assert.ok(crossings>2000);
  console.log('Grounded shoreline crossings passed',crossings);
  // An earlier selection edge must win over a collision behind it.
  const flat={...plane(),sweep},s=start(flat,{x:7,z:6.1,heading:Math.PI});
  s.v=30;s.y=0;flat.height=()=>0;
  advance(flat,[0,0,10,6.15],s,{turn:0,tuck:false,brake:false},dt);
  assert.equal(s.end,'Area boundary');near(s.z,6.15);
}
function pushTests(){
  const flat=plane(),s=begin(flat,0);
  let cycles=0;
  for(let i=0;i<300;i++){
    const last=s.stroke;
    tick(flat,s,1,{tuck:true});
    if(last>s.stroke)cycles++;
  }
  assert.ok(cycles>=2&&s.v>4&&s.travel>5,'double pole start');
  tick(flat,s,1,{tuck:true,brake:true});near(s.thrust,0);
  tick(flat,s,120);assert.ok(s.pole<1e-6);
  const fast=begin(flat,13);
  tick(flat,fast,120,{tuck:true});
  near(fast.pole,0);near(fast.thrust,0);assert.ok(fast.tuck>.95);
}
function uphillTests(){
  const steep=plane(.75);
  for(const angle of [90,135,180,225,270])for(const v of [0,.02]){
    const skier={...begin(steep,v,angle*rad),sport:'ski'};
    tick(steep,skier,600);
    near(skier.heading,angle*rad);near(skier.course,angle*rad);
    near(skier.v,0);near(skier.travel,0,.001);
  }
  // Releasing forward during a stalled push must also cancel the assist.
  const interrupted=begin(steep,0,Math.PI);
  tick(steep,interrupted,135,{tuck:true});
  const {heading}=interrupted;
  assert.ok(heading<Math.PI&&heading>Math.PI/2);
  tick(steep,interrupted,600);
  near(interrupted.heading,heading);near(interrupted.v,0);
  for(const sport of ['ski','board']){
    const gentle=plane(.09),rider={...begin(gentle,0,Math.PI),sport};
    tick(gentle,rider,360,{tuck:true});
    near(rider.heading,Math.PI);
    assert.ok(rider.travel>1,'allow a gentle uphill push');
    for(const slope of [6,10,15,20,25,30,35,40]){
      const hill=plane(Math.tan(slope*rad));
      for(const angle of [0,45,90,120,150,180,210,240,270,315]){
        const s={...begin(hill,5,angle*rad),sport};
        tick(hill,s,240,{brake:true});
        near(s.v,0);
        const from=s.travel;
        tick(hill,s,600,{tuck:true});
        assert.ok(s.travel-from>1,`${sport} stuck on ${slope}° facing ${angle}°`);
      }
    }
  }
}
function recoveryTests(land){
  for(const sport of ['ski','board']){
    const rider={...start(land,{x:2378,z:2500,heading:-Math.PI/2}),sport,v:10};
    assert.ok(!land.lake(rider.x,rider.z));
    for(let i=0;i<720;i++)stepRun(land,full,rider,{turn:0,tuck:true,brake:false},dt);
    assert.ok(land.lake(rider.x,rider.z)&&rider.travel>20&&!rider.crashes&&!rider.end,'ride onto ice');
    const skating={...start(land,{x:1960,z:2780,heading:0}),sport};
    tick(land,skating,600,{tuck:true});
    assert.ok(skating.travel>5&&skating.v>2&&!skating.end,'start on ice');
    tick(land,skating,300,{brake:true});near(skating.v,0);
  }
  for(const [x,z,deg,v,jump,kind] of [[2750,3040,300,0,240,'Tree']]){
    const s={...start(land,{x,z,heading:deg*Math.PI/180}),v};
    let depth=0,hit=0;
    for(let i=0;i<1200;i++){
      stepRun(land,full,s,{turn:0,tuck:false,brake:false,jump:i===jump},dt);
      assert.equal(s.end,'');
      if(s.fall){
        assert.equal(s.fall.kind,kind);hit=s.travel;
        depth=Math.max(depth,s.tumble);
      }else if(s.crashes)assert.equal(land.obstacle(s.x,s.z),'');
    }
    assert.equal(s.crashes,1);near(s.t,10);
    assert.ok(hit>5&&depth>.95&&!s.fall&&s.travel>hit+3,kind+' recovery');
  }
}
export function checkPhysics(land){
  pushTests();uphillTests();recoveryTests(land);
  edgeTests();glideTests();brakeRate();flightTests();sweepTests(land);
  console.log('Momentum, grip, skid recovery, ballistic energy, landing and swept contact passed');
}

// Compare a held brake and a tap, covering both rising and falling pressure.
function brakeRate(){
  for(const sport of ['ski','board'])for(const packed of [0,1]){
    const land={...plane(.35),packed:()=>packed};
    const a={...begin(land,17),sport},b={...a};
    let gap=0,dv=0;
    for(let i=0;i<180;i++){
      const control={turn:0,tuck:false,brake:i>=24&&i<66||i>=121&&i<132};
      advance(land,full,a,control,1/60);
      for(let j=0;j<4;j++)advance(land,full,b,control,1/240);
      gap=Math.max(gap,Math.abs(a.travel-b.travel));
      dv=Math.max(dv,Math.abs(a.v-b.v));
    }
    console.log(sport,packed,'brake 60 vs 240 Hz, peak distance and speed differences',gap,dv);
    assert.ok(gap<.0004&&dv<.0002,'braking depends on tick rate');
  }
}
