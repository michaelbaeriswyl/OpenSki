"""Bake Schwarzsee's 30 km woodland backdrop from the swissTLMRegio 2026 GeoPackage.

Source ©swisstopo, LV95.
https://data.geo.admin.ch/ch.swisstopo.swisstlmregio/swisstlmregio_2026/swisstlmregio_2026_2056.gpkg.zip
SHA256 e3920b54d747677618090addd071a5260208f4b00cd41ecc17d5e50dd2da7a12
Run from the repo root with the extracted
swissTLMRegio_Product_LV95.gpkg path. Only the generalised Wald polygons
outside the much finer canopy survey are used for rendering.
"""
import base64
import hashlib
import json
import sqlite3
import sys
from pathlib import Path
from struct import unpack_from

import numpy as np

root = Path('mountains/schwarzsee')
manifest = root / 'manifest.json'
meta = json.loads(manifest.read_bytes())
assert meta['crs'] == 'EPSG:2056'
west, north = meta['origin']
west -= 12000
north += 12000
db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + '?mode=ro', uri=True)
mask = np.zeros((600, 600), dtype=np.uint8)
polygons = db.execute("""
  SELECT geom FROM tlmregio_landcover_landcover
  JOIN rtree_tlmregio_landcover_landcover_geom USING(id)
  WHERE objval='Wald' AND maxx>=? AND minx<=? AND maxy>=? AND miny<=?
""", (west, west+30000, north-30000, north))

# Even-odd scan conversion at cell centres. Holes subtract from their own polygon.
for (geom,) in polygons:
    assert geom[:4] == b'GP\x00\x03' and unpack_from('<i', geom, 4)[0] == 2056
    assert unpack_from('<BI', geom, 40) == (1, 3)  # 2D little-endian WKB polygon
    pos = 49
    rows = [[] for _ in range(600)]
    for _ in range(unpack_from('<I', geom, 45)[0]):
        n = unpack_from('<I', geom, pos)[0]
        points = np.frombuffer(geom, '<f8', n*2, pos+4).reshape(n, 2)
        pos += 4+n*16
        x, y = ((points - [west, north]) / [50, -50] - .5).T
        for a, b, u, v in zip(x, y, x[1:], y[1:]):
            for j in range(max(0, int(np.ceil(min(b,v)))), min(600, int(np.ceil(max(b,v))))):
                rows[j].append(a + (j-b)*(u-a)/(v-b))
    assert pos == len(geom)
    for j, row in enumerate(rows):
        assert len(row)%2 == 0
        row.sort()
        for a, b in zip(row[::2], row[1::2]):
            mask[j, max(0,int(np.ceil(a))):max(0,int(np.ceil(b)))] = 1
assert 0 < mask.sum() < mask.size
mask[240:360, 240:360] = 0
print('Woodland cells outside survey:', mask.sum())
encoded = base64.b64encode(np.packbits(mask, bitorder='little')).decode()
features = root / 'features.json'
raw = features.read_bytes()
old = meta['layers']['features']['sha256']
assert hashlib.sha256(raw).hexdigest() == old
data = json.loads(raw)
data['woodland50'] = encoded
result = (json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode()
new = hashlib.sha256(result).hexdigest()
features.write_bytes(result)
manifest.write_text(manifest.read_text().replace(old, new))
