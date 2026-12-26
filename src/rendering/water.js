// The winter lake is covered in snow. Use the same skylight and sun
// response as the surrounding powder, on a level surface.
export const powderLightGLSL=`
vec3 powderLight(float skyFill,float direct){
  // Snow reflects light back into shadow. Keep the full-sun colour
  // while sharing the softer skylight with branches, ice and spray.
  return vec3(.454,.484,.684)*skyFill+vec3(.496,.319,.149)*direct;
}
`;
export const waterGLSL=powderLightGLSL+`
uniform float seconds,edIceWet;
vec3 frozenLake(vec3 p,vec3 ray,float dist,float light,float daylight,vec3 shelf,float shelfMix){
  float direct=smoothstep(-.07,.75,sun.y)*light;
  vec3 snow=powderLight(1.,direct);
  // Match the hillside's diffuse sky bounce across the snow shelf.
  // The exposed crust keeps a softer response to direct afternoon light.
  float cushion=1.-smoothstep(22.,mix(54.,210.,daylight),dist);
  float airShade=(1.-daylight)*smoothstep(18.,67.,dist)*(1.-smoothstep(320.,700.,dist));
  // In twilight let the scene's ambient fill carry more of the bounce.
  float bounce=mix(.53,1.,smoothstep(0.,.035,sun.y));
  snow+=vec3(.022,.021,.016)*airShade*bounce;
  snow+=vec3(.066,.058,.044)*cushion*bounce*(1.-smoothstep(.42,.81,snow.g));
  // Settled snow has less relief than the powder on the hillside.
  float broad=noise(p.xz*.021);
  float frost=noise(p.xz*.24+broad);
  float grain=noise(p.xz*1.9);
  // A still, lightly faceted crust picks up the sky at grazing angles.
  vec3 normal=normalize(vec3(.038*broad,1.,.023*frost));
  float alignment=max(0.,dot(reflect(ray,normal),sun));
  float sheen=pow(alignment,12.)*smoothstep(0.,.035,sun.y);
  float grazing=pow(1.-clamp(dot(-ray,normal),0.,1.),4.);
  // A warm diffuse return from the level crust in direct midday sun.
  // A shallow wind lip marks the bank.
  snow+=vec3(.004,.002,-.012)*(1.-direct)+vec3(.024,.016,-.024)*direct*smoothstep(.1,.35,sun.y);
  snow+=.025*broad+.018*frost+.011*grain;
  float bank=textureLod(lakeMask,p.xz/6000.,1.).r;
  float lip=1.-smoothstep(.54,.91,bank+.13*frost);
  snow*=1.-lip*(.07+.065*broad+.03*frost);
  // A broken snow shelf and the cooler trough just inside it.
  // A coarser sample smooths the 2 m survey grid. Fine relief is
  // stationary and fades before the shoreline becomes sub-pixel.
  float shore=1.-smoothstep(110.,440.,dist);
  if(shore>0.){
    float band=textureLod(lakeMask,p.xz/6000.,2.).r+.075*frost+.025*grain;
    float crest=1.-smoothstep(.015,.12,abs(band-.60));
    float trough=1.-smoothstep(.019,.115,abs(band-.745));
    float patches=.42+.58*smoothstep(-.35,.29,broad+.45*frost);
    snow+=shore*patches*(vec3(.102,.10,.095)*crest*(.55+.45*light)
      -snow*vec3(.162,.126,.081)*trough);
  }
  snow+=vec3(.074,.050,.033)*light*sheen;
  sheen*=mix(1.,light,edLakeLight);
  float silver=grazing*(.011+.028*sheen)*(.85+.5*frost);
  // A level, sunlit crust reflects a warmer highlight than the blue
  // sky seen at grazing angles. Keep this broad lobe in overflight.
  float facing=clamp(dot(-ray,normal),0.,1.);
  snow+=vec3(.06,.021,-.024)*direct*facing;
  snow+=vec3(.85,.95,1.)*silver;
  // Near crystals and distant clusters stay fixed in the snow.
  // Vary their intensity, fading out detail below a pixel.
  float nearCrystal=smoothstep(.22,.44,grain+.19*frost);
  float cluster=smoothstep(.275,.43,frost+.2*broad);
  float facet=mix(nearCrystal,cluster,smoothstep(20.,90.,dist));
  float flash=.5+.5*sin(4.2*seconds+17.*frost+13.*broad+27.*alignment);
  float sparkle=facet*flash*(1.-smoothstep(150.,840.,dist));
  sparkle*=mix(1.,.13+.87*light,edLakeLight);
  snow+=sparkle*vec3(.84,.94,1.)*(.065+.059*direct+.066*sheen);
  snow=mix(snow,shelf,shelfMix);
  // Wind exposes patches of darker blue ice between frosty islands.
  // Keep the bank snowy and the broad reflection visible from the lift.
  float exposed=smoothstep(-.28,.32,broad-.46*frost-.14*grain);
  float film=edIceWet*(.24+.76*exposed)*(1.-.84*lip)*(1.-smoothstep(980.,2500.,dist));
  float gloss=sheen*sheen;
  float beam=light*(.18*gloss+.77*gloss*gloss*gloss*gloss);
  float skyReturn=(.028+.38*grazing)*(.27+.73*daylight)*(.48+.52*light);
  vec3 shine=vec3(.52,.68,.96)*skyReturn+mix(vec3(1.,.58,.32),vec3(1.,.96,.88),noon)*beam;
  return snow+film*(shine-snow*vec3(.34,.235,.15));
}
`;
