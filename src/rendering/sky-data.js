// Survey one hemisphere at each probe. Keep two spatial scales in the
// bundle. Nearby trees interrupt sky light at 16 m. Broad snow banks
// return diffuse light over a longer distance, sampled every 48 m.
export function packedSky({dem,canopy}){
  const size=375,small=size/3;
  const pixels=new Uint8Array(size*size+3*small*small);
  const field=new Float64Array(3*small*small);
  const rays=[];
  for(let i=0;i<16;i++){
    const angle=(i+.5)*Math.PI/8,steps=[];
    for(const r of [8,14,23,36,56,85,125,180,255,355,500,710,1000,1420,2000,2850,4000]){
      const dx=Math.round(.5*r*Math.cos(angle)),dz=Math.round(.5*r*Math.sin(angle));
      steps.push([dx,dz,.5/Math.hypot(dx,dz)]);
    }
    rays.push(steps);
  }
  for(let z=0;z<size;z++)for(let x=0;x<size;x++){
    const u=x*8+4,v=z*8+4;
    const base=dem[v*3000+u]*.1+1.4;
    let loss=0,nx=0,ny=0,nz=0;
    for(const steps of rays){
      let ridge=0,canopyTop=0,visible=0;
      for(const [dx,dz,inv] of steps){
        const a=u+dx,b=v+dz;
        if(a<0||a>=3000||b<0||b>=3000)break;
        const j=b*3000+a;
        const rise=.1*dem[j]-base;
        const trees=canopy[Math.floor(b/3)*1000+Math.floor(a/3)];
        const slope=rise*inv;
        // Count only a new band above the previous skyline. Integrate
        // its solid angle times the normal of the visible snow. A dot
        // product against the moving sun relights this moment at runtime.
        if(slope>canopyTop&&trees<4&&a>=4&&b>=4&&a<2996&&b<2996){
          const top=slope/Math.sqrt(1+slope*slope);
          const gx=(dem[j-4]-dem[j+4])/160,gz=(dem[j-12000]-dem[j+12000])/160;
          const norm=1/Math.sqrt(1+gx*gx+gz*gz);
          // Dark rock dominates the steepest faces.
          const w=(top-visible)*norm*Math.min(1,Math.max(0,4*norm-2));
          nx+=gx*w;ny+=w;nz+=gz*w;
        }
        ridge=Math.max(ridge,slope);
        const crown=(rise+(trees>=4?.82*trees:0))*inv;
        if(crown>canopyTop){
          canopyTop=crown;
          visible=crown/Math.sqrt(1+crown*crown);
        }
      }
      // Projected solid angle lost to the skyline on a horizontal receiver.
      const snow=ridge*ridge/(1+ridge*ridge);
      const total=canopyTop*canopyTop/(1+canopyTop*canopyTop);
      loss+=.57*snow+.88*(total-snow);
    }
    pixels[z*size+x]=Math.round(255*loss/rays.length);
    const k=3*(Math.floor(x/3)+small*Math.floor(z/3));
    field[k]+=nx;field[k+1]+=nz;field[k+2]+=ny;
  }
  for(let k=0;k<field.length;k++){
    const bias=k%3===2?0:128;
    pixels[size*size+k]=Math.max(0,Math.min(255,bias+Math.round(field[k]*255/(9*rays.length))));
  }
  return pixels;
}

// Expand once on load. The three moment channels share a single filtered
// fetch with sky loss. Their order in the texture is G = X, B = Z, A = Y.
export function expandSky(packed){
  const large=375,small=125,n=large*large;
  const rgba=new Uint8Array(n*4);
  for(let z=0;z<large;z++)for(let x=0;x<large;x++){
    const u=Math.min(124,Math.max(0,(x-1)/3)),v=Math.min(124,Math.max(0,(z-1)/3));
    const a=Math.min(123,Math.floor(u)),b=Math.min(123,Math.floor(v));
    const i=n+3*(b*small+a),dx=u-a,dz=v-b;
    const j=z*large+x;
    rgba[4*j]=packed[j];
    for(let c=0;c<3;c++){
      const k=i+c;
      rgba[4*j+c+1]=Math.round((packed[k]*(1-dx)+packed[k+3]*dx)*(1-dz)+
        (packed[k+375]*(1-dx)+packed[k+378]*dx)*dz);
    }
  }
  return rgba;
}

export function bakeSky(land){
  return expandSky(packedSky(land));
}
