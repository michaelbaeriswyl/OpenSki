import {BufferAttribute,DynamicDrawUsage} from 'three';

// Projected solid angle below a terrain slope, integrated over elevation.
// A vertical wall looking over a flat plain sees half snow, half sky.
function below(t){
  return .5+(Math.atan(t)+t/(1+t*t))/Math.PI;
}

// One diffuse irradiance probe in linear RGB. Divide the forward hemisphere
// uniformly in sin(azimuth). Integrate each strip in rings out from the wall.
// The shared solar field accounts for trees, buildings and mountain shadows.
export function wallProbe(land,light,x,y,z,nx,nz,sectors=3,bands=6){
  const data=light.field.value.image.data,far=light.distant.value.image.data;
  const sun=light.sun.value;
  const h=Math.max(.8,y-land.height(x,z));
  let snow=0,sunlit=0,canopy=0;
  for(let i=0;i<sectors;i++){
    const s=(i*2+1)/sectors-1,c=Math.sqrt(1-s*s);
    const dx=c*nx-s*nz,dz=c*nz+s*nx;
    let covered=0;
    for(let j=0;j<bands;j++){
      const r=Math.min(48,h*.8*20**(j/(bands-1)));
      const u=x+dx*r,v=z+dz*r;
      const horizon=below((land.height(u,v)-y)/r);
      if(horizon<=covered)continue;
      const w=(horizon-covered)/sectors;
      covered=horizon;
      const k=Math.max(0,Math.min(2999,u>>1))+3000*Math.max(0,Math.min(2999,v>>1));
      const sx=(data[4*k]-128)/34,sz=(data[4*k+1]-128)/34;
      const exposure=Math.max(0,sun.y-sun.x*sx-sun.z*sz)/Math.sqrt(1+sx*sx+sz*sz);
      const occlusion=Math.min(1,Math.max(data[4*k+2],far[k])/6);
      const shadow=occlusion*occlusion*(3-2*occlusion);
      snow+=w;
      sunlit+=w*exposure*(1-shadow);
      canopy+=w*data[4*k+3]/255;
    }
  }
  // Snow diffusely reflects skylight and any direct light that survives
  // occlusion. The warm component vanishes with the sun at twilight.
  const sky=1-snow,l=Math.max(0,Math.min(1,sun.y/.035));
  const ambient=.90*snow-.55*canopy;
  // A bounded second reflection where the surrounding snow is sunlit.
  sunlit+=.023*Math.min(1,12*sunlit);
  return [
    .30*sky+.84*(.30*ambient+1.46*l*sunlit),
    .41*sky+.87*(.41*ambient+1.25*l*sunlit),
    .62*sky+.90*(.62*ambient+1.05*l*sunlit)
  ];
}

// Two wall probes bracket the ground and first storeys. Cache them between
// time changes. Bake nearby houses before the 100–165 m transition starts.
export function chaletLight(mesh,land,light){
  if(!light?.field||!light?.distant)return ()=>{};
  const mat=mesh.material,compile=mat.onBeforeCompile;
  const key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+'-probes';
  mat.onBeforeCompile=(shader,renderer)=>{
    compile.call(mat,shader,renderer);
    shader.vertexShader='attribute vec3 wallLight; varying vec3 returnLight;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n returnLight=wallLight*1.5;');
    shader.fragmentShader='varying vec3 returnLight;\n'+shader.fragmentShader.replace(
      '#include <lights_fragment_end>',`
        // Retain 10% of the broad hemisphere for rays beyond the local field.
        irradiance=mix(PI*returnLight,irradiance,.1+.9*smoothstep(100.,165.,length(vViewPosition)));
        #include <lights_fragment_end>`);
  };
  const geo=mesh.geometry,heights=geo.attributes.shelter;
  const attr=new BufferAttribute(new Uint8Array(3*heights.count),3,true);
  geo.setAttribute('wallLight',attr.setUsage(DynamicDrawUsage));
  return (b,cx,cz)=>{
    const revision=light.field.value.version;
    if(b.probed===revision||(cx-b.x)**2+(cz-b.z)**2>(180+b.sphere.radius)**2)return;
    b.probed=revision;
    for(const edge of b.edges){
      const {point,length,firstVertex,lastVertex}=edge;
      const [x,,z]=point(length*.5,0,.4);
      const [u,,v]=point(length*.5,0,1.4);
      const h=land.height(x,z);
      const low=wallProbe(land,light,x,h+1.5,z,u-x,v-z);
      const high=wallProbe(land,light,x,h+4.5,z,u-x,v-z);
      for(let i=firstVertex;i<lastVertex;i++){
        const f=Math.min(1,Math.max(0,(heights.getZ(i)-1.5)/3));
        for(let j=0;j<3;j++)attr.array[3*i+j]=Math.min(255,Math.round(170*(low[j]+(high[j]-low[j])*f)));
      }
    }
    if(b.edges.length){
      const start=b.edges[0].firstVertex;
      attr.addUpdateRange(3*start,3*(b.edges[b.edges.length-1].lastVertex-start));
      attr.needsUpdate=true;
    }
  };
}
