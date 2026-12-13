import assert from 'node:assert/strict';
import * as T from 'three';
import {makeBoard} from '../../src/athletes/board.js';
import {makeRider} from '../../src/athletes/rider.js';
import {makeWing} from '../../src/athletes/wing.js';
import {start} from '../../src/physics/physics.js';
import {rad} from '../../src/world/terrain.js';

export function checkPosture(){
  const mount=new T.Group(),land={height:()=>1200};
  const pose=makeBoard(mount,null,null,land);
  checkFit(mount);
  const body=mount.getObjectByName('shell'),helmet=mount.getObjectByName('helmet');
  const knees=mount.getObjectsByProperty('name','thigh');
  const vec=()=>new T.Vector3();
  const rows={};
  for(const [key,config] of Object.entries({
    toeTuck:{edge:1,tuck:1},heelTuck:{edge:-1,tuck:1},airTurn:{edge:1,air:.8,tuck:.8},
    glide:{},cruise:{v:14},toeRide:{v:14,edge:.8},heelRide:{v:14,edge:-.8},toe:{edge:.8},heel:{edge:-.8},brake:{brake:1},pump:{pole:1,stroke:.25},
    extend:{pole:1,stroke:.75},tuck:{tuck:1},jump:{air:.8},landing:{landing:1}
  })){
    const state={...start(land,{x:3000,z:3000,heading:0}),sport:'board',...config};
    pose(state,0);mount.updateMatrixWorld();
    const tilt=Math.acos(new T.Vector3(0,1,0).transformDirection(body.matrixWorld).y)/rad;
    const head=helmet.getWorldPosition(vec()).y;
    const flex=knees.map((k,i)=>{
      const shin=mount.getObjectsByProperty('name','shin')[i];
      const v=k.position.clone().sub(shin.position),u=new T.Vector3(0,1,0).transformDirection(k.matrix);
      return v.angleTo(u)/rad;
    });
    assert.ok(Math.min(...flex)>14,key+' locked leg '+flex);
    rows[key]={head:+head.toFixed(3),tilt:+tilt.toFixed(1),flex:+Math.max(...flex).toFixed(1),hips:+body.position.y.toFixed(3)};
  }
  console.table(rows);
  for(const [name,{tilt,head,flex}] of Object.entries(rows)){
    assert.ok(head>1.41&&tilt<23&&flex>=15&&flex<75,name+' folded or locked');
  }
  assert.ok(rows.glide.head>1.55&&rows.glide.tilt<10);
  assert.ok(rows.glide.flex<32&&rows.cruise.flex<35,'deep default crouch');
  for(const name of ['toeRide','heelRide'])assert.ok(rows[name].flex<51&&rows[name].flex>rows.cruise.flex+8,name);
  for(const name of ['toe','heel','landing','brake','jump']){
    const amount=rows.glide.hips-rows[name].hips;
    assert.ok(amount>.035&&amount<.10,name+' compression');
  }
  assert.ok(rows.extend.hips-rows.pump.hips>.075&&rows.tuck.tilt>rows.glide.tilt+8);
}

// Use the touring outfit as a control. The sleeve, cuff, knee and hip
// junctions stay in place while the middle of each pant panel fills out.
function checkFit(board){
  const ski=new T.Group(),wing=new T.Group();
  makeRider(ski);makeWing(wing);
  for(const name of ['shin','thigh','upper']){
    const parts=o=>o.getObjectsByProperty('name',name);
    const legs=parts(board);
    assert.equal(legs.length,2);
    for(const [side,part] of legs.entries()){
      const base=parts(ski)[side].geometry,cloth=part.geometry;
      const a=base.attributes.position,b=cloth.attributes.position;
      assert.deepEqual(parts(wing)[side].geometry.attributes.position.array,a.array,'different touring fit');
      assert.deepEqual(cloth.index.array,base.index.array,'extra triangles');
      if(name==='upper'){assert.deepEqual(a.array,b.array);continue}
      let sum=0,count=0;
      for(let j=0;j<a.count;j++){
        const y=a.getY(j);
        assert.equal(b.getY(j),y);
        const radius=m=>Math.hypot(m.getX(j),m.getZ(j));
        if(y<0||y>1&&name==='shin')assert.equal(radius(a),radius(b),'loose cuff or knee');
        if(y>1&&name==='thigh'){
          const r=Math.hypot(b.getX(j),b.getZ(j)+(side?1:-1)*.046);
          assert.ok(r>radius(a)*.54&&r<radius(a)*.56,'waistband fit');
        }
        if(y>.25&&y<.67){sum+=radius(b)-radius(a);count++}
      }
      const mm=sum*1000/count;
      assert.ok(mm>12&&mm<22,'unexpected volume at '+name);
      if(!side)console.log(name,'mean extra radius',mm.toFixed(2),'mm');
    }
  }
}
