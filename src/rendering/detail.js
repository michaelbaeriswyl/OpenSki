import * as T from 'three';

// Interleaved gradient noise gives stable, complementary screen coverage
// across LODs without sorting transparent objects or writing invisible depth.
export const threshold='fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))';
export function fadeDetail(mat,start,end,axes='xz'){
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying float coverage;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      coverage=1.-smoothstep(${start}.,${end}.,distance(instanceMatrix[3].${axes},cameraPosition.${axes}));`);
    shader.fragmentShader='varying float coverage;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
      #include <clipping_planes_fragment>
      if(coverage<=${threshold})discard;`);
  };
  mat.customProgramCacheKey=()=> 'detail'+start+':'+end+axes;
  return mat;
}

// Seamless value noise in cylindrical UV, stretched along the grain.
// A separate height channel drives bump lighting across bark plates.
export function bark(){
  const w=512,h=1024;
  const rgb=new Uint8Array(w*h*4),height=new Uint8Array(w*h);
  let seed=14;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const grid=Float32Array.from({length:256*256},rand);
  const sample=(i,j)=>grid[(i&255)+((j&255)<<8)];
  const smooth=t=>t*t*(3-2*t);
  const mix=(a,b,t)=>a+t*(b-a);
  function noise(u,v,n,m){
    const x=u*n,y=v*m,i=Math.floor(x),j=Math.floor(y);
    const a=smooth(x-i),b=smooth(y-j);
    // Grain distortion can cross the horizontal seam. v stays in [0,1).
    const p=i<0?i+n:i>=n?i-n:i,q=p+1===n?0:p+1,r=j,s=j+1===m?0:j+1;
    return mix(mix(sample(p,r),sample(q,r),a),mix(sample(p,s),sample(q,s),a),b);
  }
  const knots=Array.from({length:13},()=>[rand(),rand()]);
  for(let j=0;j<h;j++){
    // Knots only affect a narrow band. Cull them per row, retaining the
    // original order for overlapping distortions and the texture seam.
    const v=j/h,row=[];
    for(const [x,y] of knots){
      const dy=v-y-Math.round(v-y),vertical=dy*dy*1320;
      if(vertical<=1)row.push({x,vertical});
    }
    for(let i=0;i<w;i++){
      let u=i/w;
      const id=j*w+i;
      let knot=0;
      for(const {x,vertical} of row){
        let dx=u-x;dx-=Math.round(dx);
        const d=dx*dx*115+vertical;
        if(d>1)continue;
        knot=(1-d)*(.45+.55*Math.cos(24*Math.sqrt(d)));u+=dx*.86*(1-d)**2;
      }
      u+=.021*noise(u,v,9,5)+.006*noise(u,v,37,22)+.002*noise(u,v,90,54);
      const split=Math.abs(noise(u,v,23,6)-.49);
      const fine=Math.abs(noise(u,v,74,12)-.52);
      const plate=smooth(Math.min(1,split*9))*.46+smooth(Math.min(1,fine*9))*.21;
      const depth=clamp01(plate+.22*noise(u,v,48,23)+.18*noise(u,v,170,130)-.25*knot);
      const l=27+106*depth+22*(rand()-.5);
      height[id]=depth*255;
      const k=id*4;
      rgb[k]=l;rgb[k+1]=l*.84;rgb[k+2]=l*.73;rgb[k+3]=255;
    }
  }
  const tex=new T.DataTexture(rgb,w,h),bump=new T.DataTexture(height,w,h,T.RedFormat);
  tex.colorSpace=T.SRGBColorSpace;
  for(const t of [tex,bump]){
    t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;
    t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.y=5;t.anisotropy=4;t.needsUpdate=true;
  }
  return fadeDetail(new T.MeshStandardMaterial({map:tex,bumpMap:bump,bumpScale:.016,roughness:.98}),59,81,'xyz');
}
const clamp01=x=>Math.min(1,Math.max(0,x));
