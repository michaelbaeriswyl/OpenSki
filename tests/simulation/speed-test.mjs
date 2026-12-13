import assert from 'node:assert/strict';
import {topLift} from '../../src/world/pistes.js';
import {full} from '../../src/world/terrain.js';
import {alpineAir} from '../../src/physics/air.js';
import {startSpeed,stepSpeed} from '../../src/physics/speed.js';

export function checkSpeed(land){
  const dt=1/120;
  const pilot=drop=>({...startSpeed(land,drop),wind:alpineAir(13)});

  // Compare a short boost with holding W through each glide at Kaiseregg.
  for(const held of [false,true]){
    const s=pilot(topLift);
    stepSpeed(land,full,s,{jump:true},dt);
    assert.ok(!s.launched&&!s.air&&!s.travel,'jump started the wing without a boost');
    let takeoff=0,peak=0,landings=0;
    for(let i=0;i<36*120;i++){
      const {air,v}=s;
      stepSpeed(land,full,s,{tuck:held||i<12},dt);
      assert.ok(!s.end&&!s.crashes&&!s.walk,'interrupted Speed Flyer descent');
      assert.ok(Math.abs(s.v-v)<.9,'momentum reset');
      if(!air&&s.air){
        assert.ok(s.launched&&s.inflation===1&&s.v>10.8);
        if(!landings)assert.ok(s.t>3&&s.t<7,'unexpected takeoff time');
        takeoff=s.t;
        peak=0;
      }
      peak=Math.max(peak,s.air);
      if(air&&!s.air){
        assert.ok(s.touchdown&&s.landing>0&&s.compress>0,'missing touchdown');
        assert.ok(s.t-takeoff>.65&&peak>.4&&peak<12,'unexpected glide');
        landings++;
      }
    }
    assert.ok(landings>=(held?3:2)&&s.travel>(held?745:530),'short descent');
  }

  // A canopy impact above the skis must stop the flight at first contact.
  for(const [x,z,kind] of [[4248,3983,'Tree'],[3256,2355,'Building']]){
    const s=pilot({x,z,heading:land.slope(x,z).bearing});
    for(let i=0;i<40*120&&!s.end&&!s.fall;i++)stepSpeed(land,full,s,{tuck:i<12},dt);
    assert.equal(s.end,kind);
    assert.ok(s.air>4,'expected an airborne impact');
    const hit=[s.x,s.z,s.air,s.t];
    for(let i=0;i<120;i++)stepSpeed(land,full,s,{tuck:true},dt);
    assert.deepEqual([s.x,s.z,s.air,s.t],hit,'terminal impact moved');
  }
  console.log('Speed Flyer takeoffs, landings and airborne impacts passed');
}
