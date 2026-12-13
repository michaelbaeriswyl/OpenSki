// Optional camera response for the real-time scene. All light computations
// are linear RGB. The standard Three.js conversion still runs exactly once.
export const alpineSky=`
  // Narrow solar core and a peach aureole on a cooler upper sky.
  vec3 twilight=mix(vec3(.73,.355,.26),vec3(.079,.157,.43),smoothstep(-.11,.365,elevation));
  twilight+=vec3(.39,.13,.025)*pow(glow,2.6)+vec3(.21,.127,.041)*pow(l,52.);
  twilight+=vec3(.57,.445,.226)*pow(l,1620.)+vec3(1.7)*smoothstep(.99984,.99993,l);
  col=twilight;
`;

export const cirrus=`
  // Stretch separate octaves along the wind, with a little cross shear.
  vec2 veil=coord*vec2(1.7,2.4);
  veil.y+=.004*sin(53.*veil.x)+.009*(streaks-.5);
  float silk=texture2D(clouds,veil).r*.52+texture2D(clouds,veil*2.9).r*.32+
             texture2D(clouds,veil*6.7).r*.16;
  float vapor=smoothstep(.38,.79,.6*silk+.4*streaks)*smoothstep(.025,.19,ray.y);
  vec3 litCloud=mix(vec3(.55,.43,.48),vec3(1.2,.79,.53),glow);
  color=mix(color,litCloud,vapor*(.265-.13*noon)*(1.-pow(glow,120.)));
`;

export const powderRipples=`
  // The micro-relief is anchored in metres. Texture mipmaps remove
  // unresolved grooves as they recede, including on oblique faces.
  vec2 grainDir=vec2(.65*wind.x-.76*wind.y,.76*wind.x+.65*wind.y)*vec2(7.,19.);
  float lips=noise(grainDir+1.7*ripple+.72*folds);
  float grains=noise(2.45*grainDir+2.1*lips);
  float faces=.52*lips+.28*grains+.2*crust;
  float scatter=light*pow(max(0.,dot(ray,sun)),5.);
  float backlit=scatter*smoothstep(.015,.33,dot(up,sun)+.37*faces);
  float fresh=(1.-smoothstep(14.,58.,dist))*(1.-.68*noon);
  soft+=fresh*(vec3(.218,.21,.19)*faces+vec3(.127,.122,.111)*ripple
         +vec3(.55,.25,.09)*backlit*(.7+faces));
  soft+=fresh*vec3(.38,.29,.18)*smoothstep(.29,.46,faces)*light;
`;

export const alpineGrade=`
  // Sunset skylight stays cool in the shade. Give crests catching
  // direct sun more exposure and preserve a warm grazing highlight.
  float sunset=1.-noon;
  float directSun=light*smoothstep(.045,.55,dot(up,sun));
  float facing=pow(max(0.,dot(ray,sun)),4.);
  vec3 ambient=vec3(.49,.495,.558);
  vec3 lit=vec3(1.08,.895,.79);
  vec3 film=col*mix(ambient,lit,directSun);
  film+=vec3(.30,.115,.033)*directSun*facing*(1.-rock)*(1.-woods);
  // Local convexity from surveyed terrain adds separation to distant
  // faces. Preserve the source silhouette and the extent of the forest.
  float outcrop=smoothstep(.06,.38,erosion+.075*strata);
  float distantShade=clamp(.9+.56*crest-.52*outcrop+.23*strata,.29,1.15);
  film*=mix(1.,distantShade,rangeMix);
  // Distinguish chutes and convex ribs in the middle distance.
  float rangeDetail=smoothstep(160.,900.,dist)*(1.-smoothstep(9500.,23500.,dist));
  float cliff=smoothstep(.064,.29,1.-up.y+.08*strata+.085*drift+.10*fleck);
  film*=1.+rangeDetail*clamp(.10+.465*strata+.19*drift-.71*cliff,-.63,.33);
  film*=1.-.39*woods;
  film=max(film,vec3(.005));
  vec3 shoulder=max(film-.69,vec3(0.));
  film-=shoulder*shoulder/(shoulder+.30);
  col=mix(col,film,sunset);
  fog=mix(fog,mix(vec3(.15,.207,.31),vec3(.48,.29,.24),facing*.47),sunset);
  haze*=1.-.28*sunset;
`;
