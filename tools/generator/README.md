# Generate a mountain pack

Build a fictional ridge or turn local elevation maps into a mountain you can ride.
Both options work offline. To start with a place name, use the [Swiss place command](../../docs/openski-skill.md).
It prepares a temporary recipe online.

Run the commands from the repo root with Python 3.10+ and Node.js 24 on your `PATH`.
Choose a new output folder that matches the pack ID. The generator refuses to overwrite an existing folder.
It writes to a temporary folder and moves the pack into place once it passes the [build validator](../pack.mjs).

## Try the offline fixture

Test Ridge gives you two starts on a north-facing 25% slope with a ridge down the middle.
The terrain is fictional and the LV95 origin is arbitrary. You can build it without GIS packages.

```sh
python3 tools/generator/generate.py --fixture --output mountains/test-ridge
node tools/verify-mountains.mjs
```

The generator fixes the gzip timestamps and leaves filenames out of the compressed layers.
Run it again with the same compression library to get identical files.

## Convert a local DEM

Install NumPy to turn a digital elevation model (DEM) into a pack. For GeoTIFFs, install Rasterio too.
Save a UTF-8 recipe in `raw/ridge.json` beside your tiles. Use paths relative to the recipe.
Replace the names, coordinates, credits and sources with your own.

```json
{
  "id": "example-ridge",
  "name": "Example Ridge",
  "crs": "EPSG:2056",
  "origin": [2600000, 1200000],
  "provider": "Survey provider",
  "source": "Dataset, edition, source URL and license",
  "credit": "Attribution required by the data providers",
  "description": "A local demonstration area.",
  "dem": ["west.tif", "east.tif"],
  "starts": [{"name": "North run", "x": 3000, "z": 5000, "heading": 0}],
  "summit": {"x": 3000, "z": 5450, "heading": 0},
  "labels": [{"x": 3000, "z": 5450, "text": "Example Ridge", "kind": "peak"}]
}
```

### Fit the map to the grid

The `origin` marks the outer northwest corner in Swiss LV95 metres.
The example covers E 2,600,000–2,606,000 and N 1,194,000–1,200,000.
It uses two tiles, each 1,500 columns wide and 3,000 rows tall.
You can also use a single 3,000 × 3,000 tile or any set that fits the square exactly.

- Prepare north-up, single-band tiles with 2 m cells in EPSG:2056. Check the vertical datum and metre units yourself.
  Reproject, clip or resample before conversion. The generator rejects gaps, overlaps, nodata values and misaligned tiles.
- Store rows from north to south. GeoTIFFs need an embedded coordinate system and unscaled heights.
  ASCII grids (`.asc`) use the recipe’s coordinate system. Give them six header lines with `ncols`, `nrows`, `xllcorner`, `yllcorner`, `cellsize` and `NODATA_value`.
- Keep heights between 0 and 4,800 m. Above 3,276.7 m, add `"heightOffset": 2000` at the top level of the recipe.
  The Swiss builder sets this automatically. Each row starts with the first height relative to the offset.
  The remaining values are signed differences in decimetres.

### Pick the opening view

Measure `x` east and `z` south in metres. Set headings in degrees clockwise from north.
Put the default start first. Use `peak`, `minor` or `lake` for labels.
To set the opening [map bounds](../../docs/mountain-format.md), add `overview` and `compactOverview`.

You can also set `startHour` to a number from 6 to 18 in half-hour steps and choose a `date` such as `"2027-01-12"`.
See the [pack format](../../docs/mountain-format.md) for time and location details.

### Generate the pack

Add any optional layers below before running this step. Use your pack ID in the output path.

```sh
python3 tools/generator/generate.py --config raw/ridge.json --output mountains/example-ridge
node tools/verify-mountains.mjs
```

## Optional prepared layers

Prepare each layer in the [pack format](../../mountains/README.md) before you add it.
Give it a path and provider in the recipe, such as `"trees": {"path": "canopy.bin", "provider": "Survey provider"}`.

| Key | Local input | Default |
|---|---|---|
| `trees` | 1,000 × 1,000 raw bytes of canopy heights in metres | Zero |
| `water` | 3,000 × 3,000 raw bytes, 0 or 1 | Zero |
| `horizon` | 1,201 × 1,201 little-endian signed 16-bit metre heights, centred on the pack with 50 m spacing | Extended DEM |
| `features` | JSON object with `buildings`, `roofs`, `lifts` arrays | Empty arrays |
| `pistes` | JSON object with `runs` array | Empty array |
| `roads` | JSON object with `roads` array | Empty array |

Write binary inputs as uncompressed rows, west to east from the northwest corner.
Without a horizon, the generator samples nearby heights every 50 m and repeats the terrain edge farther out.
Supply a horizon to see the distant peaks.

Use local metres for vector coordinates. Set the vector provider to `OpenStreetMap` to add its credit, attribution and license fields.
List every source in the pack’s credits and source notes.

## Add OpenStreetMap roads and pistes

Install pyproj and save an OpenStreetMap (OSM) JSON map response covering your square in `raw/osm.json`.
Keep the raw response out of Git. Give starts and pistes distinct names.
Use the same origin and starts for `osm.py` and `generate.py`.

```sh
python3 tools/generator/osm.py --config raw/ridge.json --input raw/osm.json --output raw/ridge-osm
```

Add both properties to the recipe before running `generate.py`.
Include the OSM attribution in `credit` and describe the extract and its date in `source`.

```json
{
  "roads": {"path": "ridge-osm/roads.json", "provider": "OpenStreetMap"},
  "pistes": {"path": "ridge-osm/pistes.json", "provider": "OpenStreetMap"}
}
```

### Check what made it onto the map

The converter reads WGS84 node references or complete way geometry and projects them into LV95.
It disables network access in PROJ. Missing nodes in a way it keeps stop the conversion.

The converter clips lines to the 6 km square and rounds local coordinates to the nearest centimetre.
If a line leaves the square and comes back, it starts a new section.
If you move the origin, regenerate the layers in a new folder.

- **Roads.** The converter keeps secondary, residential, unclassified and service roads, including bridge flags.
  It skips ways tagged `tunnel=yes` or `area=yes`.
- **Pistes.** Downhill ways need distinct endpoints and an explicit grade of `easy`, `intermediate`, `advanced` or `expert`.
  OpenSki groups `advanced` with `expert` on black runs and keeps the original tag in `sourceGrade`.
  The converter skips closed loops, unknown grades and relations. Check for missing runs before riding.
- **Map records.** Each file keeps way IDs, versions when available, relevant names, route references, geometry, the input hash and attribution.
  The converter leaves out contributor records and unrelated tags.

## Check the pack

Run `python3 tools/generator/test_generator.py -v` with NumPy installed.
It checks that Test Ridge builds repeatably, converts a full-size ASCII grid from local tiles and checks signed values at seams and along rows.
It also tests invalid inputs. Install Rasterio to include the GeoTIFF reader test.

Run `python3 tools/generator/test_osm.py -v` to convert a fictional map response.
It checks clipping and metadata filtering, then validates both layers in a temporary Test Ridge pack.

Before sharing a real mountain, compare heights with survey points. Check each start for obstacles, ride the runs and test collisions.
Review redistribution terms and keep the matching downloadable databases and notices with your game.
See the [distribution guide](../../docs/PISTES.md#distribution).

[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
