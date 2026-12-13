import * as T from 'three';
import assert from 'node:assert/strict';
import {stationSites,terminal} from '../../src/rendering/terminals.js';
import {lifts,supports} from '../../src/world/lifts.js';

export function checkLifts(land){
  const scene=new T.Scene();
  const update=lifts(scene,land);
  const [lines,posts,trim]=scene.children;
  const vertices=lines.geometry.attributes.position;
  const frame=new T.Matrix4(),p=new T.Vector3();
  const detail=trim.geometry.attributes.position;
  let count=0,offset=0,lowest=Infinity,contacts=0;
  for(const route of land.lifts){
    const row=supports(land,route.points);
    for(let i=0;i<row.length;i++){
      const {x,z,anchors}=row[i];
      posts.getMatrixAt(count++,frame);
      p.setFromMatrixPosition(frame);
      assert.ok(p.distanceTo(new T.Vector3(x,land.height(x,z),z))<.001);
      update(x,z);
      assert.ok(trim.count>0);
      for(let j=0;j<2;j++){
        // Compare both endpoints of every short cable section with the
        // generated wheel surfaces, not just a tower centre or an anchor.
        for(const k of [0,1,1,2,2,3]){
          p.fromBufferAttribute(vertices,offset++);
          assert.ok(p.distanceTo(anchors[j][k])<.001);
          p.applyMatrix4(frame.clone().invert());
          let nearest=Infinity;
          for(let v=0;v<detail.count;v++){
            if(Math.abs(detail.getX(v)-p.x)>.075)continue;
            nearest=Math.min(nearest,Math.hypot(detail.getY(v)-p.y,detail.getZ(v)-p.z));
          }
          assert.ok(nearest<.001,'cable misses wheel crown');
        }
        contacts+=4;
        if(!i)continue;
        p.fromBufferAttribute(vertices,offset);
        assert.ok(p.distanceTo(row[i-1].anchors[j].at(-1))<.001);
        for(let k=0;k<32;k++){
          p.fromBufferAttribute(vertices,offset++);
          const clearance=p.y-land.height(p.x,p.z);
          lowest=Math.min(lowest,clearance);
          assert.ok(clearance>2);
        }
        assert.ok(p.distanceTo(anchors[j][0])<.001);
      }
    }
  }
  const sites=stationSites(land);
  assert.deepEqual([...sites.keys()].sort(),[435,587,592,603]);
  for(const [id,site] of sites){
    const model=terminal(site);
    model.updateMatrixWorld();
    const axis=new T.Vector3(0,0,1).applyQuaternion(model.quaternion);
    const route=land.lifts.find(l=>l.name===site.name);
    const [u,v]=route.points.at(site.upper?-2:1);
    const expected=new T.Vector3(u-site.x,0,v-site.z).normalize();
    assert.ok(axis.dot(expected)>.99999,'terminal faces away from cable');
    assert.ok(site.grip,'missing suspended chair at '+id);
    const grip=model.localToWorld(site.grip.clone());
    let distance=Infinity;
    for(let i=0;i<vertices.count;i++)distance=Math.min(distance,grip.distanceTo(p.fromBufferAttribute(vertices,i)));
    assert.ok(distance<.001&&grip.y-land.height(grip.x,grip.z)>6.99,'chair misses cable or snow clearance');
    assert.equal(site.feet.length,4,'needs bearings on both sides');
    const vertices3D=model.geometry.attributes.position;
    for(const foot of site.feet){
      const point=model.localToWorld(new T.Vector3(foot.x,foot.y,foot.z));
      const ray=new T.Ray(point.clone().add(new T.Vector3(0,20,0)),new T.Vector3(0,-1,0));
      const contacts=land.roofs[id].faces.map(face=>ray.intersectTriangle(
        ...face.map(([x,z,y])=>new T.Vector3(x,y,z)),false,new T.Vector3())).filter(Boolean);
      assert.ok(contacts.some(q=>q.distanceTo(point)<.001),'bearing misses surveyed roof');
      let bottom=Infinity,top=-Infinity;
      for(let j=0;j<vertices3D.count;j++){
        p.fromBufferAttribute(vertices3D,j);
        if(Math.abs(Math.abs(p.x-foot.x)-.31)>.001||Math.abs(Math.abs(p.z-foot.z)-.265)>.001)continue;
        bottom=Math.min(bottom,p.y);top=Math.max(top,p.y);
      }
      assert.ok(bottom<foot.y&&top>=site.roof-.001,'unsupported deck');
    }
    model.geometry.computeBoundingBox();
    const bounds=model.geometry.boundingBox;
    assert.ok(bounds.min.y<site.roof&&bounds.max.y>11.25,'machinery not seated on roof');
  }
  assert.equal(count,47);assert.equal(posts.count,count);
  assert.equal(vertices.count,offset);
  console.log('Lift supports and cable endpoints passed',count,'supports,',contacts,'roller contacts, minimum sampled ground clearance',lowest.toFixed(2),'m');
}
