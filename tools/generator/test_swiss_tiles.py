"""Run offline with NumPy and Rasterio. No provider requests or local raw inputs."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import rasterio

import swiss_tiles as tiles


ORIGIN = [2600000, 1200000]
BBOX = [7.4, 46.8, 7.6, 47]
NW = '2600-1199'


def geotiff(pos, value, surface=False):
    x, y = map(int, pos.split('-'))
    size, spacing = (2000, 0.5) if surface else (500, 2)
    with rasterio.io.MemoryFile() as memory:
        with memory.open(driver='GTiff', width=size, height=size, count=1,
                         dtype='float32', compress='deflate', nodata=-9999,
                         crs='EPSG:2056', transform=rasterio.transform.from_origin(
                             x*1000, (y+1)*1000, spacing, spacing)) as dst:
            dst.write(np.full((size, size), value, dtype='float32'), 1)
            if surface:
                dst.build_overviews([2, 4], rasterio.enums.Resampling.average)
        return memory.read()


def asset(layer, pos, year, checksum=None):
    item = f'{layer}_{year}_{pos}'
    name = item + ('_2' if layer == tiles.GROUND else '_0.5') + '_2056_5728.tif'
    href = f'{tiles.HOST}/ch.swisstopo.{layer}/{item}/{name}'
    return {'id': item, 'assets': {name: {'href': href, 'file:checksum': checksum}}}


class Transport(unittest.TestCase):
    @patch.object(tiles, 'build_opener')
    def test_bounded_range_without_redirects(self, build):
        request = build.return_value.open
        response = request.return_value.__enter__.return_value
        response.status = 206
        response.headers = {'Content-Range': 'bytes 0-2/4'}
        response.read.return_value = b'abc'
        url = tiles.HOST + '/test.tif'
        self.assertEqual(tiles._fetch(url, prefix=True), b'abc')
        self.assertIsInstance(build.call_args.args[0], tiles.NoRedirects)
        self.assertEqual(request.call_args.args[0].get_header('Range'), 'bytes=0-1999999')
        response.headers = {'Content-Range': 'bytes 1-3/4'}
        with self.assertRaisesRegex(ValueError, 'range'):
            tiles._fetch(url, prefix=True)
        response.status = 200
        response.read.return_value = b'x' * (tiles.PREFIX_BYTES+1)
        with self.assertRaisesRegex(ValueError, 'oversized'):
            tiles._fetch(url, prefix=True)


class SwissTiles(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.terrain = [asset(tiles.GROUND, f'{2600+i}-{1199-j}', 2021)
                        for i in range(6) for j in range(6)]
        self.surface = []
        self.peak = 1000
        fetch = patch.object(tiles, '_fetch', self.offline)
        fetch.start()
        self.addCleanup(fetch.stop)

    def offline(self, url, prefix=False):
        if '/items?' in url:
            if tiles.SURFACE in url:
                page = dict(features=self.surface, links=[])
            elif 'cursor=' in url:
                page = dict(features=self.terrain, links=[])
            else:
                page = dict(features=[asset(tiles.GROUND, NW, 2018)],
                            links=[dict(rel='next', href=url+'&cursor=next')])
            return json.dumps(page).encode()
        pos = url.rsplit('/', 1)[-1].split('_')[2]
        self.assertEqual(prefix, tiles.SURFACE in url)
        if prefix:
            return geotiff(pos, 1024, surface=True)
        return geotiff(pos, self.peak if pos == '2605-1194' else 1000)

    def report(self):
        return json.loads((self.folder/'tiles-source.json').read_text())

    def test_partial_surface_high_ground_and_newest_edition(self):
        self.surface.append(asset(tiles.SURFACE, NW, 2024))
        self.peak = 4600
        cfg = tiles.prepare_tiles(self.folder, ORIGIN, BBOX)
        self.assertEqual(len(cfg['dem']), 36)
        self.assertEqual(cfg['heightOffset'], 2000)
        self.assertEqual(cfg['provider'], 'swisstopo swissALTI3D 2021')
        report = self.report()
        self.assertEqual(len(report[tiles.GROUND]['pages']), 2)
        self.assertEqual(report['heightRangeMetres'], [1000, 4600])
        for tile in report[tiles.GROUND]['tiles']:
            self.assertEqual(tile['sha256'], hashlib.sha256((self.folder/tile['file']).read_bytes()).hexdigest())
        self.assertTrue(report[tiles.SURFACE]['tiles'][0]['prefixOnly'])
        self.assertIn('2601-1199', report['gaps'][0])
        grid = np.fromfile(self.folder/cfg['trees']['path'], dtype='u1').reshape(1000, 1000)
        self.assertEqual(grid[0, 0], 24)
        self.assertEqual(grid[0, 166], 16)  # One missing 2 m column at this seam
        self.assertEqual(grid[167:, :].max(), 0)
        self.assertEqual(grid[:, 167:].max(), 0)

    def test_no_canopy(self):
        cfg = tiles.prepare_tiles(self.folder, ORIGIN, BBOX)
        self.assertNotIn('heightOffset', cfg)
        self.assertNotIn('trees', cfg)
        self.assertIn('missing tiles', self.report()['gaps'][0])

    def test_coverage_and_checksum(self):
        self.terrain.pop()
        with self.assertRaisesRegex(ValueError, 'missing tiles: 2605-1194'):
            tiles.prepare_tiles(self.folder/'missing', ORIGIN, BBOX)
        self.terrain.append(asset(tiles.GROUND, '2605-1194', 2021, '1220' + 'a'*64))
        with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
            tiles.prepare_tiles(self.folder/'bad', ORIGIN, BBOX)

    def test_invalid_raster(self):
        with self.assertRaisesRegex(ValueError, 'aligned'):
            tiles._read(geotiff(NW, 1000), '2601-1199', False)
        for value in [-9999, np.nan, 4801, -10]:
            with self.assertRaises(ValueError):
                tiles._read(geotiff(NW, value), NW, False)

    def test_reject_untrusted_urls_and_pagination_loops(self):
        with patch.object(tiles, '_fetch') as fetch:
            for link in ['https://data.geo.admin.ch.invalid/items', 'file:///tmp/ignored',
                         tiles.HOST+'/api/stac/v1/collections/ch.swisstopo.swissalti3d/items?cursor=1']:
                fetch.return_value = json.dumps(dict(features=[], links=[dict(rel='next', href=link)]))
                with self.assertRaisesRegex(ValueError, 'pagination'):
                    tiles._catalog(tiles.GROUND, BBOX, {NW}, [])
            fake = asset(tiles.GROUND, NW, 2021)
            next(iter(fake['assets'].values()))['href'] = 'https://example.com/data.tif'
            fetch.return_value = json.dumps(dict(features=[fake], links=[]))
            with self.assertRaisesRegex(ValueError, 'asset URL'):
                tiles._catalog(tiles.GROUND, BBOX, {NW}, [])


if __name__ == '__main__':
    unittest.main()
