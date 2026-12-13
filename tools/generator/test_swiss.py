"""Offline regression tests for choosing a Swiss ski sector and preparing public data."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import hashlib
from http.client import IncompleteRead
import io
import zipfile

from swiss import backdrop, bounds, horizon, mapped, match, slug, PROJECT


def place(name, lon, kind='TLM_FLURNAME'):
    return dict(attrs=dict(label=f'<i>Location</i> <b>{name}</b>', lon=lon,
                           lat=46.72, objectclass=kind))


class SwissCreator(unittest.TestCase):
    def test_lookup(self):
        self.assertEqual(slug('Crêt-du-Midi'), 'cret-du-midi')
        town = place('Les Paccots', 6.95, 'TLM_SIEDLUNGSNAME')
        other = place('Les Paccots', 6.88)
        self.assertEqual(match('Les Paccots', [other, town]), match('Les Paccots', [town]))
        with self.assertRaisesRegex(ValueError, 'Ambiguous'):
            match('Les Paccots', [town, place('Les Paccots', 7.2, 'TLM_SIEDLUNGSNAME')])
        with self.assertRaisesRegex(ValueError, 'No exact'):
            match('Pacc', [town])

    def test_lift_resolves_field_and_summit(self):
        entries = [place('La Berra', 7.01), place('La Berra', 7.15, 'TLM_NAME_PKT')]
        with self.assertRaisesRegex(ValueError, 'Ambiguous'):
            match('La Berra', entries)
        lift = place('Le Brand - La Berra', 7.14, 'TLM_UEBRIGE_BAHN')
        self.assertEqual(match('La Berra', entries+[lift]), PROJECT.transform(7.14,46.72))
        with self.assertRaisesRegex(ValueError, 'Ambiguous'):
            match('La Berra', entries+[lift, place('La Berra - Col',7.01,'TLM_UEBRIGE_BAHN')])

    def test_sector(self):
        origin = [2597000,1203000]
        def node(x):
            lon,lat = PROJECT.transform(x,1200000,direction='INVERSE')
            return dict(lon=lon,lat=lat)
        way = dict(type='way', id=7, tags={'piste:type':'downhill','piste:difficulty':'easy'},
                   geometry=[node(2602500),node(2603900)],user='private')
        raw = json.dumps(dict(elements=[way])).encode()
        chosen, layers, info = mapped(raw, origin, True)
        self.assertEqual(chosen,[2598000,1203000])
        self.assertEqual(info['includedWays'],1)
        self.assertNotIn('private',json.dumps(layers))
        self.assertEqual(mapped(raw,origin,False)[0],origin)
        self.assertLess(bounds(origin,1000)[0],bounds(origin)[0])
        with self.assertRaisesRegex(ValueError, 'graded downhill'):
            mapped(b'{"elements":[]}',origin,True)
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            mapped(b'{"elements":[], "remark":"Timeout"}',origin,True)

    def test_verified_backdrop_cache(self):
        with tempfile.TemporaryDirectory() as tmp, patch('swiss.shutil.disk_usage') as disk, \
                patch('swiss.build_opener') as opener, \
                patch('swiss.DHM_HASH', hashlib.sha256(b'grid').hexdigest()):
            disk.return_value.free = 0
            self.assertIsNone(backdrop(Path(tmp), []))
            disk.return_value.free = 500_000_000
            opener.return_value.open.side_effect = IncompleteRead(b'partial')
            self.assertIsNone(backdrop(Path(tmp), []))
            self.assertEqual(list(Path(tmp).iterdir()), [])
            opener.return_value.open.reset_mock(side_effect=True)
            opener.return_value.open.return_value = io.BytesIO(b'grid')
            archive = backdrop(Path(tmp), [])
            self.assertEqual(archive.read_bytes(), b'grid')
            self.assertEqual(backdrop(Path(tmp), []), archive)
            archive.write_bytes(b'other')
            self.assertIsNone(backdrop(Path(tmp), []))
            self.assertEqual(archive.read_bytes(), b'other')
            opener.return_value.open.assert_called_once()

    def test_dhm25_header_and_border(self):
        header = ('ncols 15401\nnrows 9121\nxllcorner 479987.5\nyllcorner 73987.5\n'
                  'cellsize 25\nNODATA_value -9999\n')
        with tempfile.TemporaryDirectory() as tmp:
            def sample(data):
                path = Path(tmp)/'grid.zip'
                with zipfile.ZipFile(path, 'w') as archive:
                    archive.writestr('ASCII_GRID_1part/dhm25_grid_raster.asc',data)
                return horizon(path,[2620000,1100000],Path(tmp))
            self.assertIsNone(sample(header))
            with self.assertRaisesRegex(ValueError, 'LV03'):
                sample(header.replace('479987.5','479988.5'))


if __name__ == '__main__':
    unittest.main()
