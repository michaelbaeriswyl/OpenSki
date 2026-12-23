import {powderFactor} from './powder-depth.mjs';
import {snowBankMask} from './ridge-detail.js';
import {roadUV} from '../world/roads.js';
import {feather,pisteGrid} from '../world/pistes.js';

// The terrain and the trail material must use the same exposed stone.
export const snowGrain=`
      vec2 q=p.xz+vec2(.21,.57)*p.y;
      float fleck=noise(q*7.)*.3+noise(q*1.7)*.3+noise(q*.38)*.35;
      float drift=noise(q*vec2(.7,2.2)+noise(q*.42)*2.)*.32+noise(q*.026);
`;
export const rockCover=`
      float rock=smoothstep(.24,.39,1.-up.y+.14*drift+.21*fleck+.06*noise(p.xz*.09));
      #ifndef PLAIN_ROCK
      // Small-scale bedding and joints stay fixed in mountain coordinates.
      // The two oblique planes retain detail even on near-vertical faces.
      float stoneFade=(1.-smoothstep(7.,34.,distance(cameraPosition,p)))*step(.001,rock);
      float facet=0.;
      if(stoneFade>0.){
        float y=p.y+.18*p.x-.27*p.z;
        vec2 bed=vec2(.82*p.x+.57*p.z,y);
        vec2 fault=vec2(.57*p.x-.82*p.z,y);
        float warp=noise(bed*1.8)+.58*noise(fault*5.)+.22*noise(p.xz*13.);
        bed.y+=.095*warp;
        fault.y+=.071*warp;
        float seam=noise(bed*vec2(4.7,16.))+noise(fault*vec2(5.3,16.));
        float split=noise(p.xz*vec2(11.,7.)+warp*.45);
        float grit=noise(bed*vec2(46.,74.)+split)+noise(fault*vec2(53.,61.)+seam);
        facet=.30*seam+.46*split+.22*grit;
        rock=mix(rock,smoothstep(.20,.89,rock+.56*facet),stoneFade);
      }
      #endif
      ${snowBankMask}
      // Snow settles on sheltered forest banks. Exposed cliffs retain
      // the original slate. Use the same mask when clipping tracks.
      #ifndef BARE_BANKS
      rock*=mix(1.,smoothstep(.33,.45,1.-up.y),smoothstep(.10,.55,tex.a));
      #endif`;

// Coarse contact breaks both track history and the deformation mesh.
// Packed snow on a piste is still snow, even over a mapped road.
export function holdsSnow(land,x,z){
  if(land.lake(x,z))return false;
  if(land.packed(x,z)>=.5)return true;
  if(land.streets.sample(x,z)>=-.13)return false;
  const {gx,gz}=land.slope(x,z,2);
  const steepness=1-1/Math.sqrt(1+gx*gx+gz*gz);
  if(steepness<.27)return true;
  if(steepness>=.31||!land.trees)return false;
  // Only relax the coarse cutoff inside the sheltered part of a crown.
  // The shader clips the exact edge using the filtered crown texture.
  const i=Math.floor(x/12),j=Math.floor(z/12);
  for(let row=Math.max(0,j-1);row<=Math.min(499,j+1);row++){
    for(let col=Math.max(0,i-1);col<=Math.min(499,i+1);col++){
      const t=land.trees[row*500+col];
      if(t&&t.h>=9&&(x-t.x)**2+(z-t.z)**2<(.4*(2.4+.27*t.h))**2)return true;
    }
  }
  return false;
}

// The half-packed contour is the outer edge of the groomed piste.
export function loosePowder(packed){
  const w=Math.max(0,1-2*packed);
  return w*w*(3-2*w);
}

// Loose snow piles up around loaded bindings. Keep the chase camera,
// terrain, collision pose and airborne arc on the original surface.
export function powderDepth(land,s,packed){
  if(packed>=.5||s.air||s.fall||s.sport==='flight'||s.v<=0||!holdsSnow(land,s.x,s.z))return 0;
  const glide=Math.min(1,s.v/6);
  const pressure=Math.min(1,.48*Math.abs(s.edge)+.4*s.brake+.8*s.landing);
  return loosePowder(packed)*glide*glide*(3-2*glide)*(.024+.010*pressure)*powderFactor(s.x,s.z);
}

// Clip individual fragments too. A wide braking swath can overlap a
// diagonal shore or rock even when its centre is entirely on snow.
export function snowContact(land,surface){
  return {
    snow:(x,z)=>holdsSnow(land,x,z),
    packed:(x,z)=>land.packed(x,z),
    clip(shader){
      for(const key of ['edCliffRock','edCliffStart','edCliffSoft','grain','field','groom','streets','lakeMask'])shader.uniforms[key]=surface.uniforms[key];
      shader.vertexShader='varying vec3 trailPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ntrailPoint=position;');
      shader.fragmentShader=`
        varying vec3 trailPoint;
        uniform float edCliffRock,edCliffStart,edCliffSoft;
        uniform sampler2D grain,field,groom,streets,lakeMask;
        float noise(vec2 q){return texture2D(grain,q/256.).r-.5;}
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        vec3 p=trailPoint;
        vec4 tex=texture2D(field,p.xz/6000.);
        vec2 g=(tex.rg*255.-128.)/34.;
        vec3 up=normalize(vec3(-g.x,1.,-g.y));
        float run=smoothstep(${feather[0]},${feather[1]},texture2D(groom,${pisteGrid.uv}).r);
        ${snowGrain}
        drift*=1.12-.98*run;
        fleck*=1.06-.78*run;
        ${rockCover}
        float margin=texture2D(streets,${roadUV}).r*7.96875-4.;
        float road=smoothstep(-.23,.32,margin+.16*drift+.06*fleck);
        float wet=texture2D(lakeMask,p.xz/6000.).r;
        float bare=max(wet,max(rock,road)*(1.-run));
        if(bare>=.45)discard;
        diffuseColor.a*=1.-smoothstep(.12,.45,bare);
      `);
    }
  };
}
