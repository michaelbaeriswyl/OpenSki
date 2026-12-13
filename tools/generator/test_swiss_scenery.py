"""Offline tests for Swiss scenery and the resulting pack."""
import hashlib
import json
import math
from pathlib import Path
import tempfile
import unittest

import numpy as np
from pyproj import Transformer, network
import rasterio

from generate import OSM_NOTICES, check_pack, emit, fixture
from swiss_scenery import prepare_scenery


class Scenery(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.origin = fixture()['origin']
        network.set_network_enabled(False)
        self.project = Transformer.from_crs(2056, 4326, always_xy=True)

    def node(self, i, x, z):
        lon, lat = self.project.transform(self.origin[0]+x, self.origin[1]-z)
        return dict(type='node', id=i, lon=lon, lat=lat, user='PRIVATE')

    def way(self, i, points, **tags):
        return dict(type='way', id=i, version=5, uid=123, tags=dict(tags, note='PRIVATE'),
                    geometry=[self.node(k, *p) for k, p in enumerate(points)])

    def prepare(self, elements, height=lambda x, z: 1000):
        self.raw = json.dumps(dict(elements=elements)).encode()
        return prepare_scenery(self.root, self.origin, self.raw, height)

    def test_pack(self):
        nodes = [self.node(i, *p) for i, p in enumerate([(100, 100), (116, 112),
                                                        (110, 120), (94, 108)])]
        hut = dict(type='way', id=21, nodes=[0, 1, 2, 3, 0], tags={'building': 'yes'})
        lake = self.way(22, [(-2, 6), (8, 6), (8, 10), (-2, 10), (-2, 6)], natural='water')
        lift = self.way(23, [(-20, 200), (0, 200), (0, 200), (2, 200), (110, 200)],
                        aerialway='chair_lift', name='Alp')
        layers, _ = self.prepare(nodes+[hut, lake, lift])
        mask = (self.root/layers['water']['path']).read_bytes()
        self.assertEqual(len(mask), 9000000)
        self.assertEqual(mask[9000:9005], bytes([1, 1, 1, 1, 0]))
        self.assertEqual(sum(mask), 8)
        text = (self.root/layers['features']['path']).read_text()
        self.assertNotIn('PRIVATE', text)
        self.assertNotIn('"uid"', text)
        data = json.loads(text)
        self.assertTrue(OSM_NOTICES.items() <= data.items())
        self.assertEqual(data['sha256'], hashlib.sha256(self.raw).hexdigest())
        self.assertEqual(data['lifts'], [dict(id=23, version=5, kind='chair_lift', name='Alp',
                                              points=[[0, 200], [110, 200]])])
        (x, z, w, d, angle, top), = data['buildings']
        self.assertEqual([x, z, w, d], [105, 110, 20, 10])
        roof, = data['roofs']
        self.assertEqual(roof['id'], 21)
        self.assertEqual(len(roof['faces']), 4)
        ring, = roof['rings']
        self.assertEqual(len(ring), 6)
        self.assertEqual(sum(h == top for _, _, h in ring), 2)
        for u, v, h in ring:
            self.assertGreater(h, 1000)
            # The collision broad phase must include the entire rendered roof.
            self.assertAlmostEqual(abs((u-x)*math.cos(angle)-(v-z)*math.sin(angle)), w/2, places=4)
            self.assertLessEqual(abs((u-x)*math.sin(angle)+(v-z)*math.cos(angle)), d/2+.001)

        with rasterio.open(self.root/'dem.tif', 'w', driver='GTiff', width=3000, height=3000,
                           count=1, dtype='int16', crs='EPSG:2056', compress='deflate',
                           transform=rasterio.transform.from_origin(*self.origin, 2, 2)) as dst:
            dst.write(np.full((3000, 3000), 1000, dtype='int16'), 1)
        config = dict(fixture(), dem=['dem.tif'], **layers)
        pack = self.root/'mountains'/config['id']
        pack.mkdir(parents=True)
        emit(pack, config, self.root)
        check_pack(self.root, config['id'])

    def test_missing_layers(self):
        line = [(20, 20), (120, 120)]
        ways = [self.way(i, line, aerialway=kind)
                for i, kind in enumerate(('magic_carpet', 't-bar', 'goods', 'station', 'drag_lift'))]
        ways += [self.way(6, line, railway='funicular'), self.way(7, line, natural='water'),
                 self.way(8, line, aerialway='gondola', disused='yes'),
                 self.way(9, line, building='yes'), self.way(10, line, building='no')]
        recipe, gaps = self.prepare(ways)
        self.assertEqual(recipe, {})
        self.assertFalse(list(self.root.iterdir()))
        for term in ('3 OSM surface lift ways', 'aerial lifts', 'buildings', 'water'):
            self.assertIn(term, ' '.join(gaps))

    def test_supports_and_reentry(self):
        lift = self.way(9, [(100, 20), (-10, 20), (-10, 500), (501, 500)], aerialway='gondola')
        self.prepare([lift], lambda x, z: 1000+max(0, 25-abs(x-50)) if z == 20 else 1000-x)
        first, second = json.loads((self.root/'features.json').read_text())['lifts']
        self.assertEqual(first['name'], 'OSM way 9')
        self.assertIn([50, 20], first['points'])
        self.assertEqual(second['points'][0], [501, 500])
        self.assertEqual(second['points'][-1], [0, 500])
        for lift in (first, second):
            for a, b in zip(lift['points'], lift['points'][1:]):
                self.assertTrue(12 <= math.dist(a, b) <= 120)

    def test_lateral_cliff(self):
        # The cable at z=2.7 would intersect the terrain at x=90 if a
        # support were placed at the midpoint of the span.
        lift = self.way(1, [(0, 0), (180, 0)], aerialway='cable_car')
        def terrain(x, z):
            self.assertTrue(0 <= x <= 6000 and 0 <= z <= 6000)
            cliff = max(0, 12-abs(x-90)) if z > 2 else 0
            return 1000 + max(0, 10-abs(x-78)) + cliff
        self.prepare([lift], terrain)
        line, = json.loads((self.root/'features.json').read_text())['lifts']
        self.assertIn([78, 0], line['points'])
        self.assertTrue(all(abs(x-90) >= 10 for x, _ in line['points']))

    def test_unsafe_name(self):
        with self.assertRaises(ValueError):
            self.prepare([self.way(7, [(0, 0), (50, 50)], aerialway='gondola', name='<unsafe>')])


if __name__ == '__main__':
    unittest.main()
