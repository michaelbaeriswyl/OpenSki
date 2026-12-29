# OpenSki skill

Pick a Swiss ski area. Paste this prompt into your coding agent and swap La Berra for your favourite mountain.

> Clone the latest from https://github.com/michaelbaeriswyl/OpenSki with --depth 1. Use skills/openski/SKILL.md to build La Berra in Switzerland and open it locally.

Open the **Local game** link, choose a sport and select **Ride Solo**. Pick a start on the map. Press **M** during your ride to see your route.

The [OpenSki skill](../skills/openski/SKILL.md) needs a trusted local copy of the repo.
If your agent supports skill installation, install the whole `skills/openski` folder.

## Build it yourself

Use Node.js 24, npm and Python 3.10+. On macOS or Linux, run these commands from the repo root.

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r tools/generator/requirements.txt
npm run create:mountain -- --swiss "La Berra"
```

Each preview gets its own folder. Keep it to ride again offline.

- Want late afternoon light? Add `--hour 16:30`. Choose any half hour from 06:00 to 18:00.
- Want to practise offline? Run `npm run create:mountain -- --fixture` to ride a fictional slope called Test Ridge.

## How OpenSki picks the slopes

[Swiss place search](https://docs.geo.admin.ch/access-data/search.html) finds your mountain.
OpenSki compares up to nine nearby squares. It favours longer stretches of graded downhill runs close to your spot.
Each square covers 6 × 6 km. A big resort may take several builds.

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) supply the runs and roads via [Overpass](https://overpass.osm.ch/).
[swissALTI3D](https://www.swisstopo.admin.ch/en/height-model-swissalti3d) supplies the terrain.
OpenSki needs all 36 terrain tiles and at least one clear start for all four sports.

The first build tries to save a 269 MB [DHM25](https://www.swisstopo.admin.ch/en/height-model-dhm25) map in `raw/` for distant peaks.
If the download fails, coverage falls short or disk space runs low, OpenSki extends the edge of the map into the distance.
Elevation data © swisstopo.

Use only public place names and coordinates. Add these options to the `--swiss` command as needed.

| Option | What it does |
| --- | --- |
| `--center 2579200,1170141` | Sets a Swiss LV95 centre. OpenSki rounds it to the nearest kilometre and skips place search and ranking. |
| `--osm path/to/map.json` | Uses a local OpenStreetMap extract covering the search area. OpenSki still downloads terrain. |
| `--dhm25 path/to/DHM25_MM_ASCII_GRID.zip` | Reuses a trusted copy of the backdrop. |

## Check the ride

### Test Ridge

Test Ridge has no mapped pistes or Swiss data reports. Skip `--route=all` and check both starts in all four sports.
Replace the folder name with yours.

```sh
npm run check:runs -- test-ridge .openski-preview-XXXXXX
```

### Swiss mountains

Look inside your Swiss preview folder. The game lives in `dist/` and the pack in `mountains/`.
Check `sources.json` and `tiles-source.json` for coverage and gaps. Missing tree data leaves bare patches.
OpenSki skips surface lifts and multipolygons. Buildings, roofs and lift towers are approximate.

Open `eval.json` to see how each sport fared in the first 12 seconds.
For Speed Flyer, check `peakAir` to see how high you got. You can boost and still stay on the snow.

Replay the mapped runs on skis and a snowboard. Replace the folder name with yours and use your pack ID in place of `ch-la-berra`.

```sh
npm run check:runs -- ch-la-berra .openski-preview-XXXXXX --route=all
```

Look for crashes, timeouts and missed turns. Ride connectors under 30 m yourself.
Check each source’s reuse terms before sharing your mountain.

[Use your own data](create-a-mountain.md)

## Outside Switzerland

Ask your agent to find local maps and check what it would take to build your mountain.

> Research Whistler Blackcomb. Find open elevation and trail data, check coverage and reuse rights, and explain what OpenSki needs to support it.

The engine uses a Swiss LV95 grid, 2 m cells, elevations from 0 to 4,800 m and Zurich time.
Other regions need changes to the engine before you can ride them.
