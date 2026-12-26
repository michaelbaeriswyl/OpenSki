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
          // Let the measured curvature carry the shadow. Small wind cuts
          // modulate the flanks, leaving the crest continuous.
          float hollow=smoothstep(.004,.14,-crest+.027*channels*edChannelDetail);
          float facing=dot(up.xz,sun.xz);
          float lee=smoothstep(-.12,.23,-facing);
          ridgeShade=detail*light*(.14*hollow*edGullyShade+.33*lee+.13*lee*hollow);
        }
`;
