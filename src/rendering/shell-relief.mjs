// Small pleats in material space. Height in metres, no colour map.
// A narrow valley with an offset lip catches raking light. Fade out features
// smaller than the footprint of a pixel on the cloth.
import {reliefMap} from './scan-fit.mjs'
const profile=`
 varying vec4 panel;
 uniform vec4 clothForces;
 uniform sampler2D topography;
 float tuckFold(float d,float w){
   float t=d/w;
   float lip=t-1.50;
   return .83/(1.+lip*lip)-1./(1.+t*t);
 }
 // Taper both ends so that a fold can terminate inside a panel.
 float dart(float d, float along, float w){
   float fade=max(0.,1.-along*along);
   return fade*tuckFold(d,w*(.68+.67*fade));
 }
`
const sleeve=`
 float side=panel.w;
 float t=panel.y;
 float a=panel.x*side;
 float b=panel.z;
 float flex=side<0.?clothForces.x:clothForces.y;
 float y=t+.041*flex+.027*side+.017*sin(28.*b+side);
 float width=.023;
 float fold=dart(y-.74+1.26*b+.5*a,10.*a,width*1.15)
           +dart(y-.93-.65*b-1.9*a,12.*(a+.013),width)
           +dart(y-1.165-.35*b+1.58*a,15.*(a-.03),width)
           +dart(y-1.13+.74*b-1.25*a,18.*(a+.021),width*.8)
           +dart(y-1.325+1.7*b+.46*a,14.*(b-.016),width)
           +dart(y-1.49-1.47*b+1.26*a,19.*(a+.042),width*.73)*.68;
 float h=fold*(.0065+.0018*flex)
        +.0042*dart(t-.42-2.65*b+1.01*a,12.*b,width*1.26)
        +.0032*dart(t-.66+.84*b-1.86*a,14.*(a-.05),width*1.42)
        +.0043*dart(y-1.29-.98*b-.47*a,22.*(a-.019),width*.92)
        +.0034*dart(y-1.015+1.86*b+.9*a,21.*(a-.03),width*.73)
        +.0029*dart(t-1.68+1.3*b-.56*a,16.*(a-.015),width);
`
const jacket=`
 float x=panel.x;
 float ax=abs(x);
 float y=panel.y;
 float z=panel.z;
 float bend=clothForces.x;
 float turn=clothForces.y;
 float w=.0061;
 float h;
 if(panel.w>.5){
   float lip=y+.17*z+.016*x+.002*clothForces.z;
   float side=19.*(ax-.077);
   h=.0048*dart(lip-.539-.29*ax,side-.25,w*.93)
    +.0041*dart(y-.508+.38*ax-.10*z+.006*sin(38.*x),side-.25,w*.85)
    +.0037*dart(y-.459-.24*x+.085*z,15.*(x-.024),w*.78)
    +.0026*dart(ax-.074+.85*(y-.51)+.16*z,38.*(y-.504),w*.74)
    +.0037*dart(y-.489+.14*x-.05*z,15.*(x+.052),w*.84)
    +.0027*dart(y-.552+.15*x+.07*z,19.*(x+.013),w*.78);
 }else{
   float hip=y+.006*sin(22.*x+7.*z)+.055*x*turn+.037*x;
   float flank=14.8*(ax-.174);
   float pull=clamp(.97+.21*bend-1.92*x*turn,.49,1.18);
   float folds=dart(hip+.034-.66*ax+.09*z,flank-.19,w)
       +.92*dart(hip-.065+.59*ax-.065*z+.009*sin(24.*x),flank-.12,w*.83)
       +.79*dart(hip+.167-.478*ax+.10*z+.024*x,flank-.05,w*.94)
       +.53*dart(hip+.035+.41*ax,flank+.60,w*.77);
   float underarm=dart(ax-.164+.13*(y-.35)+.075*z,7.8*(y-.296),w)
                 +.8*dart(y-.41+.55*ax+.085*z,flank,w*1.16);
   h=.0057*folds*pull+.0046*underarm
     +.0028*dart(y+.128+.026*x+.003*sin(28.*x+7.*z),6.*x,w*.74)
     +.0038*dart(hip+.36*x-.19+.24*z,flank,w*1.58);
   h*=smoothstep(-.165,-.121,y);
 }
`
const relief=main=>`
 // Differentiate height first. Taking derivatives of a width computed
 // from screen derivatives is undefined and flickers on bent elbows.
 vec2 around=vec2(panel.x,${main?'panel.z':'-panel.z'});
 float layer=${main?'panel.w':'2.5+.5*panel.w'};
 float along=${main?'mix((panel.y+.158)/.633,(panel.y-.434)/.15,panel.w)':'(1.86-panel.y)/2.07'};
 float angle=atan(around.y,around.x)*.159154943;
 vec2 uvCut=vec2(angle+.00390625,(layer+clamp(along,.045,.955)*.9921875+.00390625)/6.);
 vec2 slope=vec2(-around.y,around.x)*(.159154943/max(.0001,dot(around,around)));
 vec2 gx=vec2(dot(slope,dFdx(around)),dFdx(uvCut.y));
 vec2 gy=vec2(dot(slope,dFdy(around)),dFdy(uvCut.y));
 float imprint=textureGrad(topography,uvCut,gx,gy).r-.5;
 float fade=smoothstep(.04,.14,along)*(1.-smoothstep(.86,.96,along));
 h=.76*h+.008*imprint*fade;
 vec2 delta=vec2(dFdx(h),dFdy(h));
 vec3 fabricPoint=panel.xyz;
 ${main?'':'fabricPoint.y*=.29;'}
 vec3 sx=dFdx(fabricPoint),sy=dFdy(fabricPoint);
 float footprint=max(dot(sx,sx),dot(sy,sy));
 float strengthFold=clothForces.w*(1.-smoothstep(.000013,.00019,footprint));
 vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
 vec3 r1=cross(dy,normal),r2=cross(normal,dx);
 float det=dot(dx,r1);
 vec3 grad=(delta.x*r1+delta.y*r2)*(strengthFold*sign(det)/max(1e-10,abs(det)));
 // Avoid a nearly black line on foreshortened fabric in a deep tuck.
 normal=normalize(normal-grad*inversesqrt(1.+.44*dot(grad,grad)));
 float foldLight=clamp(1.+h*strengthFold*138.,.38,1.);
`
export function shellRelief(shader,main,forces){
 shader.uniforms.topography={value:reliefMap()}
 shader.uniforms.clothForces={value:forces}
 shader.vertexShader='attribute vec4 grain; varying vec4 panel;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\npanel=grain;')
 shader.fragmentShader=profile+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
   #include <normal_fragment_maps>
   ${main?jacket:sleeve}
   ${relief(main)}
 `).replace('reflectedLight.indirectDiffuse *= skyFraction;', 'reflectedLight.indirectDiffuse *= skyFraction*foldLight; reflectedLight.directDiffuse *= mix(1.,foldLight,.71);')
}
