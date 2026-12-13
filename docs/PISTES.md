# Schwarzsee runs and roads

[Pistes and shoreline](../mountains/schwarzsee/pistes.json) · [Roads](../mountains/schwarzsee/roads.json) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)

## What you ride

The 11 December 2026 extract has 34 downhill segments. They add up to 12.91 km, counting shared stretches more than once. Ten named descents have tested starts.

OpenSki draws 33 segments. Near stations, it shortens six lines and skips a 10.56 m link inside a building. The download keeps all 34. Each way includes its source ID, version and difficulty. Kaiseregg blau includes a red section.

The game adds groomed snow, poles and edges. We chose a 16 m width. The centre lines pass the obstacle check. Turns can still take you into a building or lift tower. The shoreline from relation 2132952 helps check the lake outline.

## Village roads

The road layer has 172 ways in 173 pieces. It covers secondary, residential, unclassified and service roads. We leave out paths, steps and farm and forestry tracks.

Roads follow the ground, even at bridges. Five ways cross building clearance areas. We simulate width, ploughing and tyre marks. There’s no traffic.

## Refresh the data

Install pyproj and Shapely 2. Keep raw responses local. They can contain contributor details.

| Download | Save as | Run |
| --- | --- | --- |
| [Pistes](https://api.openstreetmap.org/api/0.6/map.json?bbox=7.272,46.648,7.322,46.675) | `raw/ski-osm.json` | `python3 tools/data/pistes.py` |
| [Roads](https://api.openstreetmap.org/api/0.6/map.json?bbox=7.255,46.636,7.335,46.691) | `raw/roads-osm.json` | `python3 tools/data/roads.py` |

The converters project WGS84 to LV95. Points use metres east and south of E 2,586,000 and N 1,171,000. Piste coordinates are rounded to centimetres. The extract records the request and raw SHA-256.

Review changes to difficulty, names, source IDs and shoreline. Verify layer hashes before rebuilding. Run `npm run build:site`, `npm test` and the [mountain checks](create-a-mountain.md#verify-before-sharing).

## Distribution

Keep credits, license links and matching downloads together in **About OpenSki**. Include `pistes.json` and `roads.json` beside the game and in the matching source release. Preserve the [ODbL notice](https://opendatacommons.org/licenses/odbl/1-0/) and share derivative databases under the applicable terms. See the [attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines).
