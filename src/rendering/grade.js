import {FramebufferTexture,ShaderMaterial} from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

// Apply the selected warm/cool treatment to display RGB after blending
// the snow, rider and optics. DOM controls stay outside this pass.
export function filmGrade(renderer){
  const frame={value:null};
  const quad=new FullScreenQuad(new ShaderMaterial({
    depthTest:false,depthWrite:false,uniforms:{frame},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D frame;
      float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      void main(){
        vec3 c=texelFetch(frame,ivec2(gl_FragCoord.xy),0).rgb;
        vec2 uv=gl_FragCoord.xy/vec2(textureSize(frame,0));
        float v=luma(c);
        float shadow=smoothstep(.03,.33,v)*(1.-smoothstep(.53,.84,v));
        float light=smoothstep(.58,.88,v)*(1.-smoothstep(.91,1.,v));
        c+=vec3(-.045,-.012,.019)*shadow+vec3(.066,.014,-.047)*light;
        c+=.31*(c-.52)*c*(1.-c);
        c=mix(vec3(luma(c)),c,1.12);
        c*=1.-.12*smoothstep(.29,.8,length(uv-.5));
        gl_FragColor=vec4(c,1.);
      }`
  }));
  return ()=>{
    const {width,height}=renderer.domElement;
    if(!width||!height)return;
    if(frame.value?.image.width!==width||frame.value.image.height!==height){
      frame.value?.dispose();
      frame.value=new FramebufferTexture(width,height);
    }
    renderer.copyFramebufferToTexture(frame.value);
    // Keep the scene and final pass in the same frame counters.
    const reset=renderer.info.autoReset;
    renderer.info.autoReset=false;
    try{quad.render(renderer)}finally{renderer.info.autoReset=reset}
  };
}
