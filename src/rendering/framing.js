export function frameRider(camera,s,pose,ground,opt){
  const groundSport=s.sport==="ski"||s.sport==="board";
  const zoom=opt.zoom;
  const turn=opt.orbit*Math.PI/180
  if(zoom!==1||turn){
   const aim=s.y+pose.air+(groundSport?.89:1.35),p=camera.position
   if(turn){
    const dx=p.x-s.x,dz=p.z-s.z
    p.x=s.x+dx*Math.cos(turn)+dz*Math.sin(turn)
    p.z=s.z+dz*Math.cos(turn)-dx*Math.sin(turn)
    p.y=Math.max(ground.height(p.x,p.z)+.48,p.y)
   }
   camera.lookAt(s.x,aim,s.z)
  }
  camera.zoom=zoom;camera.updateProjectionMatrix()
  // Shift the frustum after collision and orbit. The same screen-space
  // offset applies to both views, independent of zoom or aspect ratio.
  if(opt.frameX||opt.frameY){
   const projection=camera.projectionMatrix
   projection.elements[8]-=2*opt.frameX
   projection.elements[9]+=2*opt.frameY
   camera.projectionMatrixInverse.copy(projection).invert()
  }
}
