# Create a mountain

Pick the slopes, name your runs and choose the view from the summit.
Save them in a [mountain pack](mountain-format.md) with your starting points, map labels and credits.
OpenSki adds the riders, physics, scenery and controls. Each pack builds one offline game.

For a Swiss ski area, follow the [OpenSki skill setup](openski-skill.md) and run `npm run create:mountain -- --swiss "La Berra"`.
To try a fictional slope or bring your own maps, start here.

## Ride Test Ridge

Use Node.js 24, npm and Python 3.10+. From the repo root, install the dependencies. Then you can build Test Ridge offline.

```sh
npm ci
npm run create:mountain -- --fixture --hour 16:30
```

Open the **Local game** link. Start at **Ridge** and follow the north slope down.
Then try **Halfway** for a shorter ride.

Each preview gets a new `.openski-preview-*/` folder. Git ignores it.
Keep the folder. It holds your pack in `mountains/` and your game in `dist/`.
Earlier previews and the main game stay intact.

## Bring your own maps

1. **Pick a 6 × 6 km square.** Prepare a north-up elevation grid in Swiss LV95 (EPSG:2056).
   Use aligned 2 m cells with no gaps or overlaps. Check the vertical datum and keep heights between 0 and 4,800 m.
   Reproject or resample Swiss data before conversion if needed.
2. **Write a [recipe](../tools/generator/README.md#convert-a-local-dem).** Save it as `raw/ridge.json`.
   Use a new pack ID. Set `heightOffset` to `2000` if any height exceeds 3,276.7 m.
   Choose a downhill start and leave room behind it for the camera.
3. **Add optional runs and scenery.** [Extract roads and pistes](../tools/generator/README.md#add-openstreetmap-roads-and-pistes) from a local OpenStreetMap file.
   Add tree heights, water, roofs, lifts and a horizon where you have data.
   OpenSki leaves missing features out. Without a horizon, it extends the terrain at the edges.
4. **Check your files.** Keep trusted inputs in the recipe folder or its subfolders. Use relative paths.
   Remove private metadata from map features. Record source URLs, editions, terms and conversion steps separately.

Install the [generator dependencies](openski-skill.md#build-it-yourself) through the `pip install` step.
Then preview your own mountain.

```sh
npm run create:mountain -- --config raw/ridge.json
```

For a mountain abroad, ask the [OpenSki skill](../skills/openski/SKILL.md) to [find local sources](openski-skill.md#outside-switzerland).
Keep the real coordinates. The engine needs support for the local grid, elevations, sunlight and time zone.

## Build a pack you can reuse

To keep a pack in the main repo, generate it once in a new folder.
The generator checks the pack and refuses to overwrite an existing folder.
Use your recipe’s ID in both the folder name and the build command.

```sh
python3 tools/generator/generate.py --config raw/ridge.json --output mountains/example-ridge
npm run check:mountains
npm run build:site -- --mountain example-ridge
```

You can practise the same steps with Test Ridge.

```sh
python3 tools/generator/generate.py --fixture --output mountains/test-ridge
npm run check:mountains
npm run build:site -- --mountain test-ridge
```

Open `dist/index.html`. To ride again after a code change, repeat just the build command.
Each site build replaces the game in `dist/`. Run `npm run build:site` to return to Schwarzsee.

For a static host, run `npm run build:pages -- --mountain example-ridge`.
This prepares `pages-dist/` with the extra hosting files. Both builds run locally.

## Verify before sharing

- **Check the map.** Compare heights at the centre, edges and tile seams with independent survey points.
  Check pins, headings, runs and lifts against landmarks and other maps.
- **Ride all four sports.** Ski and snowboard the first descent. Check takeoff clearance with both wings.
  Open the run map, resume, pause and restart. Add repeatable checks alongside the [reference tests](../tests/simulation/launch-test.mjs).
- **Go offline.** Check the credits and map downloads. Review reuse rights for each source.
  For a preview, share only the contents of `dist/` after review. Keep raw data and private records out of Git.

With Chromium installed, run `npm run test:mountain` to check the engine on a fictional pack.
You still need to verify your mountain against real data.

## Ask a coding agent

> Build a new OpenSki pack for [place] from [sources] using [bounds].
> Follow AGENTS.md and the mountain guide. Check coverage and redistribution
> terms first. Report missing layers and any conversion needed. Preserve
> Schwarzsee, build the new area locally and show a comparison with survey
> points and a replay for each sport. Keep the result private.
