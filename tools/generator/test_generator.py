"""Offline checks. All generated data stays in a temporary workspace."""
import gzip
import importlib.util
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest

from generate import fixture
from raster import delta_rows, mosaic


class Generation(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(dir=Path.cwd())
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.out = self.root/'mountains/test-ridge'

    def run_cli(self, *args, success=True):
        script = Path(__file__).with_name('generate.py')
        result = subprocess.run([sys.executable, script, *args, '--output', self.out],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stderr

    def test_fixture(self):
        self.run_cli('--fixture')
        before = {p.name: p.read_bytes() for p in self.out.iterdir()}
        self.assertIn('refusing to replace', self.run_cli('--fixture', success=False))
        self.out = self.root/'again/test-ridge'
        self.run_cli('--fixture')
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.out.iterdir()})
        data = gzip.decompress(before['height.gz'])
        self.assertEqual(struct.unpack_from('<hh', data, 6000), (6508, 1))
        self.assertEqual(struct.unpack_from('<h', data, 5998), (-1,))
        self.assertEqual(json.loads(before['pistes.json']), {'runs': []})

    def tile(self, name, west, width, height, row):
        path = self.root/name
        with path.open('w', encoding='ascii') as out:
            out.write(f'ncols {width}\nnrows {height}\nxllcorner {west}\nyllcorner {1200000-2*height}\n')
            out.write('cellsize 2\nNODATA_value -9999\n')
            for i in range(height):
                out.write(row(i)+'\n')
        return path

    def test_local_mosaic(self):
        # Full grid, intentionally reversed tile order and a signed seam.
        self.tile('east.asc', 2603000, 1500, 3000, lambda j: '900 '*1500)
        self.tile('west.asc', 2600000, 1500, 3000, lambda j: f'{1000+j/10} '*1500)
        (self.root/'roads.json').write_text('{"roads":[{"kind":"service","points":[[3,4],[5,6]]}]}')
        config = dict(fixture(), overview=[20,20,5900,5900], dem=['east.asc', 'west.asc'],
                      roads=dict(path='roads.json', provider='Synthetic'))
        recipe = self.root/'recipe.json'
        recipe.write_text(json.dumps(config))
        self.run_cli('--config', recipe)
        self.assertEqual(json.loads((self.out/'manifest.json').read_text())['overview'], config['overview'])
        data = gzip.decompress((self.out/'height.gz').read_bytes())
        self.assertEqual(struct.unpack_from('<hh', data, 6000), (10001, 0))
        self.assertEqual(struct.unpack_from('<hh', data, 9000), (-1001, 0))
        far = gzip.decompress((self.out/'horizon.gz').read_bytes())
        self.assertEqual(struct.unpack_from('<h', far, 0), (1000,))
        self.assertEqual(struct.unpack_from('<h', far, len(far)-2), (900,))
        self.assertEqual(json.loads((self.out/'roads.json').read_text())['roads'][0]['kind'], 'service')

    def test_offset_pack(self):
        self.tile('high.asc', 2600000, 3000, 3000,
                  lambda j: ('0 1999.9 ' if j == 0 else '4800 2000 ') + '4800 '*2998)
        recipe = self.root/'recipe.json'
        recipe.write_text(json.dumps(dict(fixture(), dem=['high.asc'], heightOffset=2000)))
        self.run_cli('--config', recipe)
        self.assertEqual(json.loads((self.out/'manifest.json').read_text())['heightOffset'], 2000)
        data = gzip.decompress((self.out/'height.gz').read_bytes())
        self.assertEqual(struct.unpack_from('<hhh', data), (-20000, 19999, 28001))
        self.assertEqual(struct.unpack_from('<hhh', data, 6000), (28000, -28000, 28000))
        far = gzip.decompress((self.out/'horizon.gz').read_bytes())
        self.assertEqual(struct.unpack_from('<h', far), (0,))
        self.assertEqual(struct.unpack_from('<h', far, len(far)-2), (4800,))

    def test_offset_bounds(self):
        import numpy as np
        origin = [2600000, 1200000]
        for offset in (True, False, None, '2000', 2001):
            with self.assertRaisesRegex(ValueError, 'heightOffset'):
                mosaic([], origin, offset)
        for bad in ('-0.1', '4800.1'):
            tile = self.tile('bad.asc', origin[0], 1, 1, lambda j: bad)
            with self.assertRaisesRegex(ValueError, 'range'):
                mosaic([tile], origin, 2000)
        tile = self.tile('low.asc', origin[0], 1, 1, lambda j: '1999.9')
        with self.assertRaisesRegex(ValueError, 'overlapping'):
            mosaic([tile, tile], origin, 2000)
        with self.assertRaisesRegex(ValueError, 'cover'):
            mosaic([tile], origin, 2000)
        for row in ([-20000, 12768], [12769, -20000]):
            with self.assertRaisesRegex(ValueError, 'signed 16-bit'):
                next(delta_rows(np.array([row], dtype='<i2')))
        for start in (32768, -32769):
            with self.assertRaisesRegex(ValueError, 'signed 16-bit'):
                next(delta_rows(np.array([[start]], dtype='int32')))
        samples = np.array([[-19999, 12768, -20000]], dtype='<i2')
        self.assertEqual(struct.unpack('<hhh', next(delta_rows(samples))), (-19999, 32767, -32768))

    @unittest.skipUnless(importlib.util.find_spec('rasterio'), 'optional Rasterio unavailable')
    def test_geotiff(self):
        import numpy as np
        import rasterio
        from raster import geotiff

        path = self.root/'tiny.tif'
        for crs in (2056, 4326):
            with rasterio.open(path, 'w', driver='GTiff', width=2, height=1, count=1,
                               crs=f'EPSG:{crs}', transform=rasterio.transform.from_origin(
                                   2600000, 1200000, 2, 2), dtype='float32', nodata=-9999) as dst:
                dst.write(np.array([[1234.5, -9999]], dtype='float32'), 1)
            if crs == 2056:
                x, y, values = geotiff(path)
                self.assertEqual((x, y, values[0, 0]), (2600000, 1200000, 1234.5))
                self.assertTrue(np.isnan(values[0, 1]))
            else:
                with self.assertRaisesRegex(ValueError, 'LV95'):
                    geotiff(path)

    def test_bad_tiles(self):
        for west, value, error in [(2600001, '1', 'misaligned'), (2600000, 'nan', 'range'),
                                   (2600000, '-9999', 'missing'), (2600000, '3276.8', 'range'),
                                   (2600000, '1', 'cover')]:
            tile = self.tile('bad.asc', west, 1, 1, lambda j: value)
            with self.assertRaisesRegex(ValueError, error):
                mosaic([tile], [2600000, 1200000])
        with self.assertRaisesRegex(ValueError, 'overlapping'):
            mosaic([tile, tile], [2600000, 1200000])
        recipe = self.root/'bad.json'
        recipe.write_text(json.dumps(dict(fixture(), dem=['bad.asc'])))
        self.run_cli('--config', recipe, success=False)
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
