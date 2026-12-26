import {CustomBlending,NormalBlending,DstColorFactor,OneMinusSrcAlphaFactor,OneFactor} from 'three'

// The ground already includes the sun, trees, rider, clouds and local snow
// texture. Modulate those pixels in place, before the common colour grade.
// src * dst + dst * (1 - alpha) = dst * (1 + alpha * relief).
export function lightTracks(lines,enabled,sky){
  for(const line of lines){
    const mat=line.material
    const clip=mat.onBeforeCompile
    mat.blendSrc=DstColorFactor
    mat.blendDst=OneMinusSrcAlphaFactor
    mat.blendSrcAlpha=OneFactor
    mat.blendDstAlpha=OneMinusSrcAlphaFactor
    // Pole impressions share this material but have no polished base.
    mat.defaultAttributeValues={pressed:[0]}
    mat.onBeforeCompile=function(shader,renderer){
      clip.call(this,shader,renderer)
      shader.uniforms.followSnow=enabled
      shader.uniforms.edTrackWet=sky.edTrackWet
      shader.uniforms.sun=sky.sun
      shader.vertexShader='attribute float pressed; varying float vPressed,bankWeight;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\nvPressed=1.-abs(1.-pressed);bankWeight=max(0.,pressed-1.);')
      shader.fragmentShader='uniform float followSnow,edTrackWet; uniform vec3 sun; varying float vPressed,bankWeight;\n'+shader.fragmentShader.replace(
        '#include <dithering_fragment>',`
        #include <dithering_fragment>
        // Reuse the terrain slope, grain and horizon sampled by snowContact.
        // The polished floor takes a cool sky reflection and a narrow sun
        // streak. Keep the loose lip dry and preserve the ground shadows.
        float film=edTrackWet*smoothstep(.06,.95,vPressed)*mix(.72,1.35,run);
        vec3 polish=vec3(0.);
        if(film>0.){
          vec3 ray=normalize(p-cameraPosition);
          float grazing=1.-clamp(-dot(ray,up),0.,1.);
          float day=smoothstep(.0,.15,sun.y);
          float light=day*(1.-smoothstep(.0,.03922,tex.b))*smoothstep(.0,.22,dot(up,sun));
          float sheen=pow(max(0.,dot(reflect(ray,up),sun)),16.);
          float gloss=sheen*sheen;
          float beam=light*(.22*sheen+.69*gloss*gloss);
          float skyReturn=(.10+.83*grazing*grazing)*(.36+.64*day);
          vec3 shine=vec3(.83,.92,1.)*skyReturn+vec3(1.,.91,.76)*beam;
          polish=film*(shine*(1.+.62*fleck+.28*drift)-vec3(.205,.175,.14));
        }
        // Break up the loose edge using the same metres of grain as
        // the snow below it. Keep pole marks and the track floor intact.
        float bank=bankWeight*(1.-.86*run);
        float chips=clamp(4.2*fleck+.53*drift,-.74,1.);
        gl_FragColor.a=min(1.,gl_FragColor.a*(1.+.56*bank*chips));
        if(followSnow>.5){
          // The linear green channel separates the raised lips from
          // the cut floor in both piste and powder vertex palettes.
          float heightSignal=diffuseColor.g-.65;
          float relief=min(0.,heightSignal)*.57+max(0.,heightSignal)*.30+bank*(.011+.088*chips);
          // Loose powder scatters reflections across many grains. Roll off
          // positive highlights without lifting the groove or changing pistes.
          vec3 response=relief+polish;
          vec3 bright=max(response,vec3(0.));
          response-=(1.-run)*(bright-.86*bright/(1.+6.*bright));
          gl_FragColor.rgb=gl_FragColor.a*(1.+response);
        }else gl_FragColor.rgb+=polish;`)
    }
  }
  for(const {material} of lines){
    material.opacity=1
    material.blending=enabled.value?CustomBlending:NormalBlending
  }
}
