import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {horizon,exposure} from '../../src/rendering/sun.js';
import {forestLight} from '../../src/rendering/tree-shade.js';

export function checkHorizon(){
  // A 12 m peak, a 15 m roof covering one texel, and a separate 26 m fir.
  const dem=new Int16Array(3000*3000);
  dem[1500*3000+1500]=120;
  const roof=[[2000,2000,15],[2003,2000,15],[2000,2003,15]];
  const land={dem,roofs:[{faces:[roof]}],trees:[{x:3601,z:3601,y:0,h:26}]};
  const axes=[[1,0],[0,1],[1,1],[1,-1],[1,.5],[1,-.5],[.5,1],[-.5,1]];
  for(const [a,b] of axes)for(const sign of [1,-1]){
    const x=a*sign,z=b*sign,dir=new Vector3(-x,.25,-z).multiplyScalar(2);
    const field=horizon(land,0,dir);
    const probe=(origin,d,above=0)=>exposure(field,origin+x*d,origin+z*d,above);
    // At 40 m along the major axis, occluders lose 10 m of height.
    assert.ok(Math.abs(probe(3001,40)-.104)<1e-5);
    assert.equal(probe(3001,40,2),1);
    assert.equal(probe(2001,40,2.5),0);
    assert.equal(probe(2001,40,5),1);
    for(const origin of [2001,3001,3601]){
      assert.equal(probe(origin,-16),1,'shadow cast towards light');
      assert.equal(exposure(field,origin+40*x-6*z,origin+40*z+6*x),1,'shadow smeared across scanline');
    }
    assert.equal(probe(3601,40),0);
    if(sign===1&&b===.5||sign===-1&&(a===0||b===0||a===b)){
      const {distant,stems}=forestLight(land,dir);
      const mask=distant.value.image.data;
      for(const [d,expected] of [[20,1],[60,0],[-60,1]])
        assert.equal(exposure(mask,3601+x*d,3601+z*d),expected,'delayed canopy shadow');
      distant.value.dispose();stems.value.dispose();
    }
  }
  assert.throws(()=>horizon(land,0,new Vector3(0,1,0)),RangeError);
  console.log('Peak, roof and tree shadow directions passed for',2*axes.length,'solar bearings');
}
