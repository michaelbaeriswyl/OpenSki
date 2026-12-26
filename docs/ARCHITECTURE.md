# Inside OpenSki

One engine, four sports. Pick a mountain at build time. The game runs offline in your browser with Three.js.

## Where to start

| Responsibility | Source |
| --- | --- |
| Setup, pause, map and input | [template](../src/app/template.html), [styles](../src/app/style.css), [planner](../src/app/map.js), [starting direction](../src/world/start-heading.js), [controls](../src/app/controls.js) |
| Activity state and transitions | [main loop](../src/app/main.js), [run](../src/physics/run.js), [flight](../src/physics/flight.js), [speed flying](../src/physics/speed.js), [landing](../src/physics/landing.js) |
| Ground and collisions | [terrain](../src/world/terrain.js), [physics](../src/physics/physics.js), [collision](../src/physics/collision.js) |
| Camera, world and atmosphere | [view](../src/rendering/view.js), [chase](../src/rendering/chase.js), [summit](../src/app/summit.js), [landscape](../src/rendering/landscape.js), [light](../src/rendering/daylight.js) |
| Athlete and snow | [shared rider](../src/athletes/rider.js), [board](../src/athletes/board.js), [wing](../src/athletes/wing.js), [speed flyer](../src/athletes/speed.js), [tracks](../src/rendering/trail.js), [snow contact](../src/rendering/snow-contact.js) |
| Data | [manifest](../mountains/schwarzsee/manifest.json), [loader](../src/world/load.js), [conversion](../tools/data/prepare.py), [verification](../tools/verify-mountains.mjs) |
| OpenSki skill | [instructions](../skills/openski/SKILL.md), [builder](../tools/create.mjs), [Swiss map data](../tools/generator/swiss.py) |
| Tests | [simulation tests](../tests/simulation/run.mjs), [browser tests](../tests/browser.mjs), [site checks](../tests/site.mjs) |

## From map to mountain

[Create a mountain](create-a-mountain.md) or pick a [pack](../mountains/README.md).
The [validator](../tools/pack.mjs) checks its manifest and seven layers.
The [bundler](../tools/build.mjs) points `#mountain` imports at the selected pack.
It compresses elevation differences without changing any heights.

Direct Node tests use Schwarzsee. [Test Ridge](../tests/mountain.mjs) builds a fictional mountain with Schwarzsee removed. Both use the same 6 × 6 km Swiss LV95 grid.

Schwarzsee opens with a rotatable 3D map built from the same elevation, canopy, water, piste and lift data as the game. Its frame covers the named starts. Switch to 2D to choose a point anywhere in the pack or see the last run. The planner releases the extra graphics context before riding. The 2D view also works when a second context is unavailable and for packs without a 3D layout.

## What ships

| Command | Result |
| --- | --- |
| `npm run build:site` | Open `dist/index.html` offline. The game includes the map, downloads and credits. |
| `npm run build:pages` | The same game in `pages-dist/` with security headers. |
| `npm run build:launch` | The homepage, gameplay film and Schwarzsee in `web-dist/`. |

The [game build](../tools/site.mjs) includes two map files and four notices alongside the HTML. The [website build](../tools/launch.mjs) serves the game at `play.html`. Each page has its own security policy.

Hosted Schwarzsee loads eight [layers](../tools/layers.mjs) in parallel. Four contain the terrain, horizon, water and tree heights. The others contain structures, a precomputed sky lighting grid, spruce geometry and texture, and rider fabric profiles. The browser checks each file against its SHA-256 hash and can reuse it after a game update. The offline build embeds the same bytes.

The game imports only `src/`, the selected mountain and installed dependencies. [Packaging tests](../tests/package.mjs) and [launch checks](../tests/launch.mjs) verify the files that ship.

### How the game draws a mountain

The [build](../tools/build.mjs) prepares the run geometry and samples the sky above the terrain. Both the hosted and offline game use the same data. [Loading](../src/world/load.js) checks and decodes each layer before the first frame. The forest uses one set of tree positions for rendering and collisions.

The [spruce reader](../src/rendering/winter-spruce.js) unpacks two levels of detail and a shared texture. The [garment reader](../src/rendering/scan-fit.mjs) reads six 128 × 128 panels with separate channels for shape and surface relief. Both formats are independent of the selected mountain. Run `node tests/scenery.mjs` to check the meshes, textures and tree contacts.

## Repository layout

```text
src/
  app/          setup, map, HUD and activity transitions
  world/        coordinates, terrain, roads, pistes and lifts
  physics/      fixed time steps, motion and collision
  athletes/     ski, snowboard, paraglide, speed fly and shared athlete
  rendering/    Three.js scene, weather, camera and materials
mountains/
  schwarzsee/   manifest, credits, source inventory and pack inputs
website/        homepage, film and map animation
skills/openski/ instructions for coding agents
tools/          conversion, validation, builds and packaging
tests/          simulation, browser and distribution checks
licenses/       bundled third-party license texts
docs/           contributor and architecture guides
.github/        issue templates, pull request guidance and CI
```
