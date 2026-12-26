import {FramebufferTexture,ShaderMaterial} from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

// Apply the selected warm/cool treatment to display RGB after blending
// the snow, rider and optics. DOM controls stay outside this pass.
export function filmGrade(renderer,u){
  const frame={value:null};
  // Skip neutral adjustments in the fixed game look. Keep the optional
  // settings available when a different look is supplied at creation.
  const neutral=u.edGrade.value===1&&u.edSaturation.value===1&&u.edContrast.value===1&&
    !u.edExposure.value&&!u.edTemp.value;
  const quad=new FullScreenQuad(new ShaderMaterial({
    depthTest:false,depthWrite:false,uniforms:{...u,frame},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D frame;uniform float edPublicGrade,edGrade,edExposure,edTemp,edSaturation,edContrast,edVignette;
      mediump float luma(mediump vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
      void main(){
        mediump vec3 c=texelFetch(frame,ivec2(gl_FragCoord.xy),0).rgb;
        vec3 inputColor=c;vec2 uv=gl_FragCoord.xy/vec2(textureSize(frame,0));
        float v=luma(c);
        float shadow=smoothstep(.03,.33,v)*(1.-smoothstep(.53,.84,v));
        float light=smoothstep(.58,.88,v)*(1.-smoothstep(.91,1.,v));
        c+=vec3(-.032,-.008,.012)*shadow+vec3(.027,.014,-.012)*light;
        c+=.49*(c-.52)*c*(1.-c);
        float snow=smoothstep(.45,.72,v)*(1.-smoothstep(.15,.55,max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b))));
        // Preserve the coloured jacket and the warm light at sunset.
        // In cool shade snow reflects a wide patch of sky and snow.
        float blue=smoothstep(.005,.14,c.b-c.r);
        float ice=snow*blue;
        c=mix(vec3(luma(c)),c,1.008-.44*snow-.19*ice);
        c+=ice*vec3(-.007,.001,-.005);
        c-=.048*snow*(1.-.73*blue)*smoothstep(.53,.85,v)*(1.-smoothstep(.87,1.,v));
        // Film shoulder tuned against sun and shade separately. Keep
        // direct highlights and high-chroma clothing out of this curve.
        float frost=snow*(1.-smoothstep(.78,1.,v));
        float shade=blue*smoothstep(.37,.54,v)*(1.-smoothstep(.58,.74,v));
        c-=frost*(.022+.085*(c-luma(c)))+.093*shade*(c-luma(c));
        // Lift the optical black slightly and preserve detail in deep
        // shadows. Neutral snow carries cooler sky light at midtones.
        c+=vec3(.044,.038,.04)*(1.-smoothstep(.03,.38,v));
        c+=snow*vec3(-.006,-.003,.012);
        c*=1.-edVignette*.128*smoothstep(.28,.8,length(uv-.5));
        if(edPublicGrade>0.){
  vec3 current=c;
  c=inputColor;
  {
        c+=vec3(-.045,-.012,.019)*shadow+vec3(.066,.014,-.047)*light;
        c+=.31*(c-.52)*c*(1.-c);
        c=mix(vec3(luma(c)),c,1.12);
        c*=1.-edVignette*.12*smoothstep(.29,.8,length(uv-.5));

  }
  c=mix(current,c,edPublicGrade);
 }
 ${neutral?'':`
 c=mix(inputColor,c,edGrade);
 c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,edSaturation);
 c=(c-.5)*edContrast+.5;
 c*=exp2(edExposure)*vec3(1.+.14*edTemp,1.,1.-.14*edTemp);
 `}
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
