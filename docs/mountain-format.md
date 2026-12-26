# Mountain pack format · schema 1

Give each mountain its own folder in `mountains/`. Put a UTF-8 `manifest.json` and seven data layers inside.
The [Schwarzsee manifest](../mountains/schwarzsee/manifest.json) shows how they fit together.
The [generator](../tools/generator/generate.py) can make a pack from local elevation data or a fictional slope.

From the repo root, use Node.js 24 to check every pack and test how the validator handles bad data.

```sh
npm run check:mountains
node tests/pack.mjs
```

To try the format offline, generate Test Ridge with Python 3.10+.
Run this once. The generator stops if `mountains/test-ridge` already exists.

```sh
python3 tools/generator/generate.py --fixture --output mountains/test-ridge
npm run check:mountains
```

## Manifest

Use finite JSON numbers and plain text. Leave out angle brackets and control characters.

| Field | What to put in it |
| --- | --- |
| `schema` | The number `1`. |
| `id` | The folder name. Use 1–64 lowercase ASCII letters, digits or hyphens. Start with a letter. Device names `con`, `prn`, `aux`, `nul`, `com1`–`com9` and `lpt1`–`lpt9` are reserved. |
| `name`, `credit`, `description`, `source` | The display name, visible credits, area description and source summary. Fill in all four. |
| `crs`, `sizeMetres` | The string `EPSG:2056` and the number `6000`. |
| `origin` | The northwest corner as `[easting,northing]` in Swiss LV95 metres. |
| `starts` | An array of one or more `{name,x,z,heading}` objects. Put the default first. Give each start a unique name that differs from every piste name. |
| `summit` | `{x,z,heading}` for the summit view. |
| `labels` | An array of `{x,z,text,kind}` objects. Use `peak`, `lake` or `minor`. Add a numeric `elevation` to override a peak’s height. Use `[]` for no labels. |
| `layers` | An object with exactly the seven keys listed below. |

### Optional fields

| Field | What it changes |
| --- | --- |
| `country` | Adds the country after the area name on the start screen. |
| `startHour` | Sets the local hour. Use a number from 6 to 18 in half-hour steps. `16.5` opens at 16:30. The default is `13`. |
| `date` | Sets the date in `YYYY-MM-DD` format, from 1900 to 2099. The default is `2027-01-12`. |
| `heightOffset` | Sets the offset in metres for `height` only. Omit it or use `0` for legacy packs. Set it to `2000` in the recipe for elevations above 3,276.7 m. |
| `reliefOverview`, `reliefBase` | Enable a 3D start map with square bounds in the same order and a reference altitude in metres below the terrain. Omit both for a 2D map. |
| `overview`, `compactOverview` | Set the opening map bounds as `[left,top,right,bottom]` inside the grid. Use `left < right` and `top < bottom`. |

Players can change the time on the start screen. The pack sets the date.
OpenSki uses Europe/Zurich time at the centre of the pack and holds it fixed during each run.
Date and time affect sunlight and simulated thermal lift. The survey edition and snow cover stay the same.

### Place a start or label

Measure `x` east and `z` south from the origin. For a survey point `[E,N]`, use `x = E − origin[0]` and `z = origin[1] − N`.
Keep starts, the summit, labels and line points between 0 and 6,000 m inclusive on both axes.
Measure headings clockwise from grid north in degrees, from 0 up to but excluding 360.

### Save the layers

Give each layer a `provider` string, a `path` from the repo root and a lowercase `sha256` hash of the stored bytes.
The [verifier](../tools/pack.mjs) reads only the manifest and these layers.
Use real folders and regular files. The verifier rejects symlinks and hard links.

| File | Exact path | Size limit per file |
| --- | --- | --- |
| Manifest | `mountains/<id>/manifest.json` | 1 MiB |
| Raster | `mountains/<id>/<key>.gz` | 20 MiB compressed |
| Vector | `mountains/<id>/<key>.json` | 16 MiB |

## Raster layers

Store each square grid as a single gzip member. Write each row west to east, starting with the northernmost row.
Use little-endian byte order for signed 16-bit values. Include both `side` and `spacingMetres` as numbers in the manifest.

| Key | `side` | `spacingMetres` | Decoded bytes | Samples |
| --- | ---: | ---: | ---: | --- |
| `height` | 3000 | 2 | 18,000,000 | Signed 16-bit decimetres. Each row starts with an elevation relative to `heightOffset`, followed by signed differences from the previous column. |
| `horizon` | 1201 | 50 | 2,884,802 | Signed 16-bit absolute elevations in metres |
| `water` | 3000 | 2 | 9,000,000 | One byte per cell, 0 for land or 1 for water |
| `trees` | 1000 | 6 | 1,000,000 | Unsigned byte giving canopy height in metres |

### Read the heights

Start each row at `10 × heightOffset` decimetres. Add each signed 16-bit value in turn to recover the elevation.
Each step between neighbours must fit the range −32,768 to 32,767 decimetres.

- Legacy packs decode to signed 16-bit elevations.
- Packs with the 2,000 m offset decode to unsigned 16-bit decimetres and support 0–4,800 m.
- The horizon and all other layers use absolute values.

Sample the local grids at cell centres. The first 2 m cell starts at 0 m and has its centre at 1 m.
The optional `features.json` field `woodland50` marks distant forest cover. It contains 600 × 600 bits in row order, least significant bit first in each byte, encoded as standard base64. Each 50 m cell extends east and south from the grid origin at (−12,000, −12,000) m. The central 6 km use the canopy layer. Packs without the mask use simulated distant stands.

The horizon includes both endpoints at −27,000 and +33,000 m on each local axis.

## Vector layers

Save each layer as a UTF-8 JSON object, even if its arrays are empty.
If you include an `origin`, match the manifest exactly.

| Key | Empty layer | Entries |
| --- | --- | --- |
| `roads` | `{"roads":[]}` | Each road has `points` and a `kind` of `secondary`, `residential`, `unclassified` or `service`. |
| `pistes` | `{"runs":[]}` | Each run has `points` and a `grade` of `easy`, `intermediate` or `expert`. Optional `shoreline.points` uses the same line format. |
| `features` | `{"lifts":[],"buildings":[],"roofs":[]}` | Lifts have `name` and `points`. Each building has a corresponding roof at the same index. |

Use at least two `[x,z]` pairs per line. Never repeat a point twice in a row.
Roads and runs can include `name` and `ref` strings. Keep source IDs and versions when available.

### Buildings and roofs

- Store each building as `[x,z,width,depth,angle,top]`. Use metres for distances and radians for rotation.
  Width and depth must each be greater than 0 and at most 512 m.
- Give each roof nonempty `faces` and `rings` arrays. Use three vertices per face and at least three per outline ring.
  Write each vertex as `[x,z,elevation]` in metres.
- Buildings and roofs can cross the boundary by up to 256 m. Keep their elevations between −5,000 and 5,000 m.

### OpenStreetMap credits

Set the layer’s `provider` to `OpenStreetMap`. Keep these fields in each OpenStreetMap vector file.

```json
{
  "credit": "© OpenStreetMap contributors",
  "attribution": "https://www.openstreetmap.org/copyright",
  "license": "https://opendatacommons.org/licenses/odbl/1-0/"
}
```

## Before sharing a pack

Check each source, its license and the credits players see.
A checksum reveals changed bytes. You still need to verify who supplied the data.

The verifier checks structure and dimensions. Compare heights with survey points and match the map to landmarks.
Try each start in the game. Check that the runs lead downhill and riders clear nearby obstacles.
