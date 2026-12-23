# Mountain packs

[Schwarzsee manifest](schwarzsee/manifest.json) · [OSM extracts and processing](../docs/PISTES.md) · [Licenses and credits](../NOTICES.md)

Ride Schwarzsee or [build your own mountain](../docs/create-a-mountain.md). Each build uses one [pack](../docs/mountain-format.md).

## Local coordinates and formats

Version 1 uses a square in Swiss LV95 (EPSG:2056). Start at the northwest corner. Measure x east and z south in metres.
For Schwarzsee, use `x = E − 2,586,000` and `z = 1,171,000 − N`. Heights are metres above sea level.
SHA-256 covers each file as stored, including compression.

| Layer | Encoding | Source |
| --- | --- | --- |
| height | 3,000 × 3,000 signed little-endian 16-bit decimetres, one absolute height per row followed by differences | Ground elevation |
| water | 3,000 × 3,000 bytes, 0 or 1 | Connected flat cells, refined with swissTLM3D |
| trees | 1,000 × 1,000 unsigned bytes, metres | Surface height minus ground height |
| horizon | 1,201 × 1,201 signed little-endian 16-bit metres, 50 m grid centred on the region | DHM25 |
| features | JSON building bounds, corresponding roof triangles and lift polylines | Buildings and winter railways |
| roads | JSON lines with source IDs, versions and road classes | OpenStreetMap |
| pistes | JSON downhill ways, difficulty and reference shoreline | OpenStreetMap |

The first four layers use gzip and store rows in order. Near terrain samples cell centres at 1, 3, …, 5,999 m.
The horizon includes both endpoints. See how the game [loads data](../src/world/load.js) and [samples terrain](../src/world/terrain.js).

## Propose a region

1. Open an issue with bounds, source links, survey dates, licenses, download size and known limits. Keep raw surveys, API responses and contributor records out of Git.
2. Explain the coordinate conversion, layer hashes, starts, gaps and evidence for each surface type. Keep OSM extracts separate from terrain. Check credits for every source.
3. Put the complete pack in `mountains/<id>/`. Run `npm run check:mountains`. Review data changes before replacing a hash.
4. Include elevation checks against the source and a route others can replay. Test shorelines and collisions where relevant. Run `npm run build:site -- --mountain <id>` and try the game offline.

## Schwarzsee geography and reuse

Roads, piste lines and reference shoreline [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Terrain and elevation ©swisstopo. The [swisstopo open geodata terms](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices) allow commercial use, processing and redistribution with attribution.
Keep visible credits and license notices. Leaflet uses BSD-2-Clause. Three.js uses MIT.
The map draws local terrain without a tile service or API keys.

Schwarzsee covers Kaiseregg from LV95 E 2,586,000–2,592,000 and N 1,165,000–1,171,000. Distances are in metres.
The skis touch the same triangles you see up close. Map contours mark every 25 m of elevation.

- **Ground and lake** — [swissALTI3D](https://www.swisstopo.admin.ch/en/height-model-swissalti3d) supplies 36 ground tiles at 2 m spacing. Heights are stored to 0.1 m. Connected flat cells near 1,045 m define the lake. The [western bay correction](../tools/data/shoreline.py) uses a local extract from swissTLM3D Gewässernetz ©swisstopo. The shoreline remains an estimate.
- **Distant peaks** — [DHM25](https://www.swisstopo.admin.ch/en/height-model-dhm25) supplies a coarser 60 km backdrop. The conversion from LV03 uses the nominal grid offset. The game draws fewer triangles in the distance.
- **Trees** — [swissSURFACE3D Raster](schwarzsee/canopy.json) minus the ground model estimates canopy height in 6 m cells. The game places individual trees.
- **Distant woodland** — [swissTLMRegio 2026](https://www.swisstopo.admin.ch/en/landscape-model-swisstlmregio) provides generalised forest boundaries outside the local canopy survey. Stands are simulated within mapped areas. To rebuild the mask, run `python3 tools/data/woodland.py /path/to/swissTLMRegio_Product_LV95.gpkg` with the LV95 release and NumPy.
- **Buildings** — [swissBUILDINGS3D](schwarzsee/roofs.urls) supplies 8,486 roof triangles on 646 buildings. The map and collision system use their projected outlines. The game adds façades, entrances, balconies and roof details.
- **Lifts** — Four [winter lift alignments](https://data.geo.admin.ch/ch.swisstopo.bahnen-winter/bahnen-winter/bahnen-winter_2056.gpkg) supply the cables. Support positions and heights are approximate.

Surveys span different years. Snow, light, obstacles and physics are simulated.
The game has no live snow, avalanche, piste or lift reports. Never use it to plan a real descent.

## Rebuild Schwarzsee

After [Node setup](../CONTRIBUTING.md), run `node tools/build.mjs` to bundle the pack.
No GIS software is needed. Run `npm run test:kaiseregg` to check the pack and play flow in Chromium.

To regenerate terrain, use Python 3.12 with NumPy, rasterio and Shapely 2. Put curl on your PATH.
Run `python3 tools/data/prepare.py` from the project root, then rebuild.
Downloads go into the ignored `raw/` cache. Find raster and building URLs in `mountains/schwarzsee/`.
Lift and horizon sources may change.

### Schwarzsee source checks

On 13 December 2026 the [DHM25 archive](https://cms.geo.admin.ch/ogd/topography/DHM25_MM_ASCII_GRID.zip) reproduced all 1,442,401 horizon heights.
The [winter railway file](https://data.geo.admin.ch/ch.swisstopo.bahnen-winter/bahnen-winter/bahnen-winter_2056.gpkg) reproduced all four lift lines and 47 vertices after rounding to 0.1 m.
Vertices can differ from real supports. Survey dates may differ from file dates.

| Source | File timestamp | SHA-256 |
| --- | --- | --- |
| DHM25 raster in the ZIP | 2013-12-03 | `53c926c7c1dc9d34d59fb749e135dfb3147853c90d047b007b3018486df0dd46` (ZIP) |
| Winter railways | 2026-11-10 | `a908bf95ee2ee2833d1a01b6d5ff1c998371046fd99dde58f0dd2ccf64ed4c01` (GeoPackage) |

Independent review covered sampling, sources, controls, collisions, offline play and returning to the map.
Fixes cover grid edges, browser shortcuts, extra clicks after drawing, distant tracks and screen rotation.
Browser tests cover selection, preview, resizing, boundaries, retry, pause, routes, touch and network isolation.
Performance on physical phones remains unverified.
