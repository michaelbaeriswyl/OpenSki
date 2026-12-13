"""Synthetic OSM response with no external requests or real map data."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from pyproj import Transformer, network

from generate import check_pack, emit, fixture
from osm import extract, pieces


class LocalOSM(unittest.TestCase):
    def test_clipping(self):
        self.assertEqual(list(pieces([(-1, 0), (0, 0), (0, -1)])), [])
        self.assertEqual(list(pieces([(1, 1), (1, 1), (1.0001, 1), (1, 10000)])),
                         [[[1, 1], [1, 6000]]])
        self.assertEqual(list(pieces([(-1, 20), (6001, 20), (6001, 40), (-1, 40)])),
                         [[[0, 20], [6000, 20]], [[6000, 40], [0, 40]]])

    def test_advanced_downhill(self):
        way = dict(type='way', id=5, geometry=[dict(lon=7.4386, lat=46.9511),
                                               dict(lon=7.4400, lat=46.9511)],
                   tags={'piste:type': 'downhill', 'piste:difficulty': 'advanced'})
        recipe = dict(fixture(), origin=[2597000, 1203000])
        def runs():
            return extract(json.dumps(dict(elements=[way])).encode(), recipe)['pistes']['runs']
        run, = runs()
        self.assertEqual((run['grade'], run['sourceGrade']), ('expert', 'advanced'))
        way['tags']['piste:difficulty'] = 'unknown'
        self.assertEqual(runs(), [])

    def test_extract(self):
        network.set_network_enabled(False)
        transform = Transformer.from_crs(2056, 4326, always_xy=True)
        east, north = 2651000, 1212000
        def node(i, x, z):
            lon, lat = transform.transform(east+x, north-z)
            return dict(type='node', id=i, lon=lon, lat=lat, user='PRIVATE')

        nodes = [node(1, -100, 900), node(2, 6200, 900), node(3, 6200, 1200), node(4, -100, 1200)]
        road = dict(type='way', id=17, version=3, nodes=[1, 2, 3, 4], uid=1234,
                    tags=dict(highway='service', bridge='yes', name='Track', note='PRIVATE'))
        piste = dict(type='way', id=18, geometry=[node(5, 3200, 6100), node(6, 3200, -500)],
                     tags={'piste:type': 'nordic;downhill', 'piste:difficulty': 'easy',
                           'piste:name': 'North slope', 'piste:ref': 'A'})
        data = dict(elements=nodes+[road, piste, dict(road, id=19, tags=dict(highway='track')),
                                    dict(road, id=20, tags=dict(highway='service', tunnel='yes')),
                                    dict(piste, id=21, tags={'piste:type': 'downhill'})])
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as temp:
            root = Path(temp)
            config = dict(fixture(), origin=[east, north])
            recipe = root/'recipe.json'
            recipe.write_text(json.dumps(config))
            src, out = root/'input.json', root/'local'
            src.write_text(json.dumps(data))
            cmd = [sys.executable, Path(__file__).with_name('osm.py'), '--config', recipe,
                   '--input', src, '--output', out]
            subprocess.run(cmd, check=True)
            folder = root/'mountains'/config['id']
            folder.mkdir(parents=True)
            emit(folder, config, None)
            manifest = json.loads((folder/'manifest.json').read_text())
            for key in ('roads', 'pistes'):
                layer = (out/(key+'.json')).read_bytes()
                self.assertNotIn(b'PRIVATE', layer)
                self.assertNotIn(b'"uid"', layer)
                self.assertEqual(json.loads(layer)['sha256'], hashlib.sha256(src.read_bytes()).hexdigest())
                (folder/(key+'.json')).write_bytes(layer)
                manifest['layers'][key].update(provider='OpenStreetMap', sha256=hashlib.sha256(layer).hexdigest())
            (folder/'manifest.json').write_text(json.dumps(manifest))
            check_pack(root, config['id'])
            roads = json.loads((out/'roads.json').read_text())['roads']
            runs = json.loads((out/'pistes.json').read_text())['runs']
            self.assertEqual([r['points'] for r in roads], [[[0, 900], [6000, 900]], [[6000, 1200], [0, 1200]]])
            self.assertEqual(runs, [dict(id=18, name='North slope', ref='A', grade='easy', points=[[3200, 6000], [3200, 0]])])
            self.assertEqual(roads[0]['version'], 3)
            self.assertTrue(roads[0]['bridge'])
            src.write_text(json.dumps(dict(elements=[road])))
            cmd[-1] = root/'incomplete'
            self.assertNotEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            self.assertFalse(cmd[-1].exists())


if __name__ == '__main__':
    unittest.main()
