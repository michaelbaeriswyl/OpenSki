# Contribute to OpenSki

Found a bad turn, a floating tree or a missing lift? [Tell us where](https://github.com/michaelbaeriswyl/OpenSki/issues).
Include your sport, starting point, time and the controls you used.

[Roadmap](docs/PLAN.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Private security reports](SECURITY.md)

## Start here

Follow the [setup guide](README.md#build-from-source). Edit [src](src/) and rebuild to see your changes.
The default game needs Node 24. Only new mountains need Python and terrain tools.

- [Find the code for a feature](docs/ARCHITECTURE.md)
- [Add a mountain with the OpenSki skill](docs/openski-skill.md)
- [Preview the website](docs/HOSTING.md)

## Writing

Use the [homepage](website/index.html) as your guide. Start with what someone can do.
Use short sentences, clear verbs and familiar words. Keep exact commands, limits and credits close to the task.

## Test a change

```sh
npm run check
npx playwright install chromium
npm run test:site
```

On a fresh Linux runner use `npx playwright install --with-deps chromium webkit`. The [check workflow](.github/workflows/checks.yml) runs the commands above, checks for stale generated pages and uses Chromium software rendering to launch the packaged game offline.

| Change | Further checks |
| --- | --- |
| Menus or controls | `npm run test:touch` for missed releases and two thumbs. `npm run test:kaiseregg` for a full run. |
| Collision, physics or movement | `npm test` and a reproducible replay. |
| Terrain, light or characters | `npm run check` and `npm run test:site`. Compare the same camera, time, route, resolution and hardware. |
| Website | `npm run test:launch` checks the prompt, credits, video, map and four sports. |
| Data | `npm run check:mountains`, `npm run test:mountain` and the [mountain guide](docs/create-a-mountain.md). Include the source and license. |

For WebKit, run `npx playwright install webkit` and `npm run test:touch -- --webkit`.
Check native menus on an iPhone too. Hold Push and steer for five seconds.
Switch directions, then lift both thumbs. Steering should settle without a copy menu.

## Check Schwarzsee

Run `npm run check:runs -- schwarzsee --defaultStart --route=named` to test the default start in all four sports and replay named descents on skis and snowboard.

Omit `--defaultStart` to check every start. Lake view starts on a gentle section of Riggisalp blue. In the straight-ahead test, the skier, snowboarder and Speed Flyer descend less than the target of 10 m in 12 seconds. The test also flags Village. Speed Flyer meets a building there, and the slope is too flat for the downhill target.

## Open a pull request

1. Keep each change focused. Show how to reproduce the problem.
2. List the checks you ran and any gaps. For visual changes, add matched images or a short clip.
3. Leave builds, raw inputs, local reports and credentials out of Git.
4. Discuss new dependencies, large assets or changes to credits before submitting.

Only share material you can redistribute. Original code uses [MIT](LICENSE).
Preserve [third-party notices](NOTICES.md) and visible credits.
