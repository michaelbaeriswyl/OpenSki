import * as T from 'three';

// A narrow cylindrical strip per lift station. Store surface slopes and
// spruce coverage rather than a midday image, so the same strip can be lit
// throughout the day. A depth buffer keeps trees behind the ridge invisible.
export function glassField(land,sites){
  const w=2048,h=304,rows=Math.max(1,sites.size);
  const pixels=new Uint8Array(w*h*rows*4),depth=new Float32Array(w*h);
  const tau=2*Math.PI;
  let row=0;
  for(const site of sites.values()){
    const {x,z}=site,y=site.y+4.5;
    site.glassRow=row;
    const start=row++*w*h;
    depth.fill(Infinity);
    for(let u=0;u<w;u++){
      const a=tau*((u+.5)/w-.5),dx=Math.cos(a),dz=Math.sin(a);
      let top=0;
      for(let d=13;d<2800&&top<h;d=d*1.078+2.4){
        const xx=x+dx*d,zz=z+dz*d;
        const height=land.height(xx,zz);
        const end=Math.min(h,h*(.43+(height-y)/d));
        if(top>=end)continue;
        const s=4+.013*d;
        const nx=T.MathUtils.clamp((height-land.height(xx+s,zz))/s,-1,1);
        const nz=T.MathUtils.clamp((height-land.height(xx,zz+s))/s,-1,1);
        for(;top<end;top++){
          const i=top*w+u,k=(start+i)*4;
          pixels[k]=127+127*nx;pixels[k+1]=127+127*nz;
          pixels[k+2]=255-Math.min(90,d*.085);pixels[k+3]=255;
          depth[i]=d;
        }
      }
      // Store fractional skyline coverage separately from snow colour.
      if(top>0&&top<h){
        const i=(top-1)*w+u,d=depth[i];
        const line=h*(.43+(land.height(x+dx*d,z+dz*d)-y)/d);
        pixels[(start+i)*4+3]=255*T.MathUtils.clamp(line+1-top,0,1);
      }
    }
    for(const t of land.scatter){
      if(!t||land.trees[Math.floor(t.x/12)+500*Math.floor(t.z/12)]!==t)continue;
      const dx=t.x-x,dz=t.z-z,d2=dx*dx+dz*dz;
      if(d2<19*19||d2>950*950)continue;
      const d=Math.sqrt(d2),centre=(.5+Math.atan2(dz,dx)/tau)*w;
      const base=h*(.43+(t.y-y)/d),size=h*t.h/d;
      for(let v=Math.max(0,Math.ceil(base));v<Math.min(h,base+size);v++){
        const f=(v-base)/size;
        const lip=(f*8+.013*t.z)%1;
        const width=.55+(1-f)*size*.245*(.53+.68*lip);
        for(let u=Math.ceil(centre-width);u<=centre+width;u++){
          const i=v*w+(u+w)%w;
          if(d>=depth[i])continue;
          const k=(start+i)*4;
          pixels[k]=127;pixels[k+1]=127;
          pixels[k+2]=25+96*lip*lip+26*f;
          pixels[k+3]=255;
          depth[i]=d;
        }
      }
    }
  }
  const tex=new T.DataTexture(pixels,w,h*rows);
  tex.wrapS=T.RepeatWrapping;
  tex.magFilter=tex.minFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return {tex,rows};
}

export const reflectedAlps=`
uniform highp sampler2D alpineStrip;
uniform float stripCount;
vec3 alpineGlass(vec3 ray,float strip,vec3 sun,float noon){
  float horizontal=max(.001,length(ray.xz));
  float v=clamp(.43+ray.y/horizontal,.005,.995);
  vec2 uv=vec2(.5+atan(ray.z,ray.x)*.15915494,(strip+v)/stripCount);
  vec4 ridge=textureLod(alpineStrip,uv,0.);
  float ambient=smoothstep(-.1,.16,sun.y);
  float daylight=smoothstep(.0,.16,sun.y);
  vec3 sky=mix(vec3(.81,.39,.23),vec3(.57,.75,.96),noon);
  sky=mix(sky,vec3(.04,.17,.42),smoothstep(.02,.55,ray.y))*ambient;
  vec3 slope=normalize(vec3(ridge.r*2.-1.,1.,ridge.g*2.-1.));
  float lit=smoothstep(-.12,.55,dot(slope,sun))*daylight;
  vec3 snow=mix(vec3(.17,.26,.41),mix(vec3(1.,.66,.42),vec3(.97,.97,1.),noon),lit);
  vec3 ground=snow*ridge.b*(.16+.84*ambient);
  vec3 scene=mix(sky,ground,ridge.a);
  float sunspot=pow(clamp(dot(ray,sun),0.,1.),480.)*daylight;
  return scene+sunspot*vec3(2.,1.45,.87)*(1.-ridge.a);
}
`;
