import assert from 'node:assert/strict';
import {Scene,Vector3,Line3,Matrix4,Color} from 'three';
import {markers} from '../../src/rendering/markers.js';
import {pistes,colors,halfWidth,segments} from '../../src/world/pistes.js';

// Read the instances actually sent to Three.js at overlapping viewpoints.
// Keep this distance oracle independent of the placement and groom texture.
export function checkMarkers(land,measure=false){
  const scene=new Scene(),update=markers(scene,land);
  const [stems,caps]=scene.children;
  const lines=[],positions=new Map();
  segments(([x,z],[u,v],run)=>{
    if(x!==u||z!==v)lines.push({run,line:new Line3(new Vector3(x,0,z),new Vector3(u,0,v))});
  });
  const matrix=new Matrix4(),tip=new Matrix4(),color=new Color(),cap=new Color();
  for(const {line} of lines){
    for(const {x,z} of [line.start,line.end]){
      update(x,z);
      assert.equal(stems.count,caps.count);
      for(let i=0;i<stems.count;i++){
        stems.getMatrixAt(i,matrix);caps.getMatrixAt(i,tip);
        assert.ok(matrix.equals(tip),'detached marker cap');
        const p=new Vector3().setFromMatrixPosition(matrix);
        stems.getColorAt(i,color);
        caps.getColorAt(i,cap);
        cap.multiply(caps.material.color);
        for(const c of ['r','g','b']){
          assert.ok(Math.abs(cap[c]-.72*color[c])<1e-6,'cap must be a darker shade of its pole');
        }
        positions.set(p.x+','+p.z,{p,grade:color.getHexString()});
      }
    }
  }
  const counts={easy:0,intermediate:0,expert:0};
  const near=new Vector3(),reports=[];
  for(const {p,grade} of positions.values()){
    const {x,y,z}=p;
    const type=Object.keys(colors).find(k=>colors[k]==='#'+grade);
    assert.ok(type,'unexpected difficulty color');counts[type]++;
    assert.ok(Math.abs(y-land.height(x,z))<.003,'marker above or below surface');
    assert.ok(!land.lake(x,z)&&!land.obstacle(x,z),'guide intersects scenery');
    p.y=0;
    let gap=Infinity,own=Infinity;
    for(const {run,line} of lines){
      const dist=p.distanceTo(line.closestPointToPoint(p,true,near));
      gap=Math.min(dist,gap);
      if(run.grade===type)own=Math.min(own,dist);
    }
    const pack=land.packed(x,z);
    reports.push({x,z,type,gap,own,pack});
  }
  const central=reports.filter(r=>r.gap<3&&r.pack>.95);
  const interior=reports.filter(r=>r.gap<halfWidth||r.pack>.5);
  const worst=reports.toSorted((a,b)=>a.gap-b.gap)[0];
  console.log('Piste markers', {total:positions.size,counts,central:central.length,
    interior:interior.length,closest:worst.gap,maximumPacking:Math.max(...reports.map(r=>r.pack))});
  if(measure)return reports;
  assert.equal(positions.size,stems.instanceMatrix.count,'incomplete marker survey or duplicates');
  assert.equal(interior.length,0,'guide inside combined run '+JSON.stringify(interior[0]));
  for(const {x,z,own,gap} of reports){
    assert.ok(own<=halfWidth+1.01,'guide stranded far from own route');
    assert.ok(gap>=halfWidth+.116,'cap overhangs a route');
    for(let i=0;i<8;i++){
      const angle=i*Math.PI/4;
      assert.ok(land.packed(x+.116*Math.cos(angle),z+.116*Math.sin(angle))<.5,
        'cap projects onto groomed interior');
    }
  }
  assert.ok(positions.size>=580,'lost too many course guides');
  for(const [grade,before] of Object.entries({easy:428,intermediate:237,expert:22}))
    assert.ok(counts[grade]>=.85*before,'lost guides on '+grade);
  for(const [i,a] of reports.entries())for(let j=0;j<i;j++){
    const b=reports[j];
    assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>4,'overlapping course guides');
  }
}
