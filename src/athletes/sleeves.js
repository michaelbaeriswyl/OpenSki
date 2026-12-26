import * as T from 'three';

// One connected surface from the padded shoulder to the glove.
// Position along the arm, relaxed radius and crease occlusion.
const rows=[
  [-.330,.009,.90],[-.305,.045,.94],[-.222,.078,.97],[-.117,.093,1],
  [0,.099,1],[.125,.098,.98],[.241,.095,.96],[.32,.100,.99],
  [.42,.096,.96],[.51,.093,.90],[.585,.097,1],[.67,.089,.94],
  [.76,.091,1],[.85,.086,.87],[.92,.090,.98],[1,.091,.96],
  [1.08,.088,.95],[1.16,.082,.85],[1.24,.089,.98],[1.36,.087,.99],
  [1.47,.080,.91],[1.52,.084,1],[1.62,.078,.91],[1.68,.082,1],
  [1.78,.077,.95],[1.84,.071,.80],[1.88,.056,.65],[1.91,.035,.53]
];
const sides=16;
export function sleeveShape(side){
  const g=new T.BufferGeometry(),cut=[],colors=[],indices=[];
  for(const [i,[along,r,tone]] of rows.entries()){
    for(let j=0;j<sides;j++){
      const a=j*2*Math.PI/sides;
      const fold=.52*Math.sin(a*3+side+13*along)+.32*Math.sin(a*5-9*along)+.16*Math.cos(a*7+7*along);
      // A quieter upper panel leads into softer rolls around the elbow.
      const radius=r*(1+.055*fold)*(.965+.038*Math.max(0,1-1.8*along));
      cut.push(radius*Math.cos(a),along,radius*Math.sin(a));
      const panel=along>.14&&along<.52&&side*Math.cos(a)>.91;
      const shade=tone*(.982+.076*fold)*(panel?.56:1);
      colors.push(shade,shade,shade);
      const k=i*sides+j,l=i*sides+(j+1)%sides;
      if(i)indices.push(k-sides,k,l,l,l-sides,k-sides);
    }
  }
  // Close the rounded shoulder and cuff without separate joint spheres.
  const end=(rows.length-1)*sides;
  for(let j=1;j<sides-1;j++)indices.push(0,j,j+1,end,end+j+1,end+j);
  g.setIndex(indices);
  g.setAttribute('cut',new T.Float32BufferAttribute(cut,3));
  g.setAttribute('position',new T.Float32BufferAttribute(cut,3).setUsage(T.DynamicDrawUsage));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.computeVertexNormals();
  g.attributes.normal.setUsage(T.DynamicDrawUsage);
  // The moving cuff can swing outside the relaxed mesh at full flexion.
  g.boundingSphere=new T.Sphere(new T.Vector3(0,.85,0),3);
  return g;
}

export function tailorSleeve(upper){
  const g=upper.geometry,p=g.attributes.position,c=g.attributes.cut;
  const inv=new T.Quaternion(),axis=new T.Vector3();
  const normals=g.attributes.normal;
  return (elbow,wrist)=>{
    // Work in upper arm space. Carry the cloth frame around the elbow
    // without twisting the wrist when the forearm crosses the vertical.
    const wave=g.userData.flexFabric&&g.userData.clothWave||0;
    const load=g.userData.flexFabric&&g.userData.clothLoad||0;
    const length=Math.max(.001,upper.scale.y);
    axis.subVectors(wrist,elbow).applyQuaternion(inv.copy(upper.quaternion).invert());
    const reach=axis.length(),radial=Math.hypot(axis.x,axis.z);
    const x=radial>1e-6?axis.x/radial:1,z=radial>1e-6?axis.z/radial:0;
    const angle=Math.max(.0001,Math.atan2(radial,axis.y));
    const inset=.42*Math.min(length,reach);
    const radius=inset/Math.tan(.5*angle);
    for(let i=0;i<rows.length;i++){
      const t=rows[i][0];
      const w=T.MathUtils.clamp((t-.58)/.84,0,1);
      const sin=Math.sin(angle*w),cos=Math.cos(angle*w);
      // A circular arc meets both bones tangentially. Ease the inside
      // of a very deep crease to keep adjacent rings from turning over.
      let y=length-inset+radius*sin,offset=radius*(1-cos);
      if(t<.58)y=t*(length-inset)/.58;
      // Shape the cap before solving the sleeve normals.
      const cap=g.userData.shoulderSlope;
      if(cap && t<0)y*=g.userData.capHeight??.56;
      const slope=cap && t<.25?cap*(1-T.MathUtils.smoothstep(t,-.2,.25)):0;
      if(t>1.42){
        const advance=(t-1.42)*(reach-inset)/.58;
        y+=advance*cos;offset+=advance*sin;
      }
      const compression=T.MathUtils.smoothstep(t,.22,.58)*(1-T.MathUtils.smoothstep(t,1.42,1.8));
      const pleat=g.userData.flexFabric&&t>.53&&t<1.53?
        compression*Math.min(1,angle*.85)*Math.sin((t-1)*29+angle*1.2):0;
      // Flex the loose sleeve panels with the existing elbow deformation.
      // The shoulder seam and the glove stay pinned to the skeleton.
      const ripple=wave*compression*(t<.82?.0033:t>1.19?-.0026:.0006);
      const bias=load*compression*.0028;
      for(let j=i*sides;j<(i+1)*sides;j++){
        const a=c.getX(j)+bias,b=c.getZ(j)+ripple,along=a*x+b*z;
        const pinch=pleat*Math.max(0,along)*.086;
        const r=along+pinch-compression*Math.max(0,along+pinch-.85*radius);
        const across=offset+r*cos-along;
        p.setXYZ(j,a+x*across,(y-sin*r+slope*a)/length,b+z*across);
      }
    }
    p.needsUpdate=true;
    // Cross the two directions of the weave once per vertex. The wrap
    // shares normals around the whole sleeve, including the elbow.
    const a=p.array,n=normals.array,stride=sides*3;
    for(let k=0;k<a.length;k+=3){
      const col=k%stride;
      const down=k<stride?k:k-stride,up=k+stride>=a.length?k:k+stride;
      const left=col?k-3:k+stride-3,right=col===stride-3?k-stride+3:k+3;
      const x=a[up]-a[down],y=a[up+1]-a[down+1],z=a[up+2]-a[down+2];
      const u=a[right]-a[left],v=a[right+1]-a[left+1],w=a[right+2]-a[left+2];
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
      const scale=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
      n[k]=nx*scale;n[k+1]=ny*scale;n[k+2]=nz*scale;
    }
    normals.needsUpdate=true;
  };
}
