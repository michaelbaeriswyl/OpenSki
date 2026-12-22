// Texture detail can break up a cliff edge, but shouldn't create isolated
// bare spots on continuous snow. Keep the threshold tied to the DEM.
// This block is shared by terrain, spray sampling and trail clipping.
export const snowBankMask=`
      {
        float bankSlope=1.-inversesqrt(1.+dot(g,g));
        // The two endpoints approximate 43 and 52 degrees on the default bank.
        float start=1.-cos(radians(edCliffStart));
        float end=1.-cos(radians(edCliffStart+edCliffSoft));
        float cliff=edCliffRock*smoothstep(start,end,bankSlope);
        rock=cliff*mix(.68,1.,rock);
      }
`;

// The broad landform comes from the measured gradient and curvature.
// Reuse the filtered strata and fold samples that already shade steep
// rock to resolve finer spurs and drainage on lower, snow-covered hills.
export const ridgeDetail=`
        {
          float face=smoothstep(.001,.021,slope)*(1.-smoothstep(.13,.36,slope));
          float detail=edRidgeStrength*rangeMix*face*(1.-smoothstep(6300.,17000.,dist/edRidgeReach));
          // Vary the spacing across a slope and stretch the channels
          // downhill. The texture stays anchored in mountain metres.
          vec2 uv=p.xz*(.036/edChannelSize)+grade*(2.7+fold)+vec2(.47,-.38)*fold;
          float channels=noise(uv+vec2(.21,-.13)*p.y*(.09/edChannelSize));
          float rib=clamp(4.1*crest+.76*fold+.55*strata+.72*edChannelDetail*channels,-1.,1.);
          float lee=clamp(.5-1.5*dot(up.xz,sun.xz),0.,1.);
          float gully=smoothstep(-.08,.67,-rib);
          float ledge=smoothstep(.02,.74,rib);
          ridgeShade=min(.68,detail*((.16+.11*lee)*edGullyShade*gully+.066-.085*ledge));
        }
`;
