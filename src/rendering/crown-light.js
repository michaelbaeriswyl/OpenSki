import {powderLightGLSL} from './water.js';

// Keep the snow's exposure continuous as a spruce becomes a distant silhouette.
export const crownLightGLSL=powderLightGLSL+`
vec3 crownLight(float direct,float blocked,float firNoon,float sunHeight){
  vec3 snow=powderLight(1.,direct);
  snow+=vec3(.044,.042,.033)*(1.-smoothstep(.42,.81,snow.g));
  snow*=1.+.32*(1.-smoothstep(0.,.035,sunHeight))-.07*blocked;
  snow=mix(snow,snow*vec3(.86,.99,1.06)+vec3(.04,.065,.072),firNoon);
  snow*=1.-vec3(.272,.248,.217)*blocked;
  snow*=1.-.113*firNoon*(1.-smoothstep(.83,1.24,snow.g));
  vec3 bright=max(snow-.78,vec3(0.));
  vec3 capLight=snow-firNoon*bright*bright/(bright+.19);
  // The capped branches receive less skylight inside a shaded stand.
  // Attenuate the material's reflection along with the diffuse return.
  capLight*=mix(vec3(1.),vec3(1.07,1.,.913),direct);
  capLight*=1.-blocked*(vec3(.166,.21,.285)+.066*(1.-firNoon));
  return capLight;
}
`;
