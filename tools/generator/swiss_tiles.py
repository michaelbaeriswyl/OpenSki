"""Acquire a 6 km LV95 terrain square and optional canopy estimates from swisstopo."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import HTTPException
import json
import re
import time
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, Request

import numpy as np
import rasterio
from rasterio.io import MemoryFile


HOST = 'https://data.geo.admin.ch'
GROUND = 'swissalti3d'
SURFACE = 'swisssurface3d-raster'
PREFIX_BYTES = 2_000_000  # Swiss cloud-optimized TIFFs store smaller overviews first.


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def _fetch(url, prefix=False):
    if not url.startswith(HOST + '/') or '..' in url or '\\' in url:
        raise ValueError('unexpected swisstopo URL')
    limit = PREFIX_BYTES if prefix else 4_000_000
    headers = {'User-Agent': 'OpenSki terrain creator'}
    if prefix:
        headers['Range'] = f'bytes=0-{limit-1}'
    for attempt in range(3):
        try:
            with build_opener(NoRedirects()).open(Request(url, headers=headers), timeout=30) as response:
                if response.status == 206:
                    if not prefix or not response.headers.get('Content-Range', '').startswith('bytes 0-'):
                        raise ValueError('unexpected byte range')
                elif response.status != 200:
                    raise ValueError(f'unexpected HTTP status {response.status}')
                data = response.read(limit + 1)
                if not data or len(data) > limit:
                    raise ValueError(f'empty or oversized response from {url}')
                return data
        except (OSError, HTTPException) as exc:
            permanent = isinstance(exc, HTTPError) and exc.code not in (429, 500, 502, 503, 504)
            if permanent or attempt == 2:
                raise ValueError(f'cannot fetch {url}: {exc}') from exc
            time.sleep(2**attempt)


def _catalog(layer, bbox, wanted, pages):
    endpoint = f'{HOST}/api/stac/v1/collections/ch.swisstopo.{layer}/items?'
    url = endpoint + 'bbox=' + ','.join(map(str, bbox)) + '&limit=100'
    resolution = '2' if layer == GROUND else '0.5'
    selected = {}
    while url:
        if not url.startswith(endpoint) or url in pages or len(pages) >= 20:
            raise ValueError(f'unexpected or excessive pagination for {layer}')
        pages.append(url)
        page = json.loads(_fetch(url))
        for feature in page['features']:
            item = feature['id']
            match = re.fullmatch(layer + r'_([0-9]{4})_([0-9]{4}-[0-9]{4})', item)
            if not match or match[2] not in wanted:
                continue
            year, pos = match.groups()
            name = f'{item}_{resolution}_2056_5728.tif'
            asset = feature['assets'].get(name)
            if not asset or (pos in selected and selected[pos]['edition'] >= year):
                continue
            href = f'{HOST}/ch.swisstopo.{layer}/{item}/{name}'
            if asset['href'] != href:
                raise ValueError(f'unexpected asset URL for {name}')
            selected[pos] = dict(url=href, edition=year, file=name,
                                 checksum=asset.get('file:checksum'))
        url = next((link['href'] for link in page['links'] if link['rel'] == 'next'), None)
    return selected


def _read(data, pos, surface):
    e, n = map(int, pos.split('-'))
    size, spacing = (2000, 0.5) if surface else (500, 2)
    transform = rasterio.transform.from_origin(e*1000, (n+1)*1000, spacing, spacing)
    with MemoryFile(data) as memory, memory.open(driver='GTiff') as src:
        if (src.count != 1 or not src.crs or src.crs.to_epsg() != 2056 or
                src.shape != (size, size) or src.transform != transform or
                src.scales[0] != 1 or src.offsets[0] != 0):
            raise ValueError('expected one aligned LV95 tile in metres')
        if surface and 4 not in src.overviews(1):
            raise ValueError('missing 2 m surface overview')
        values = src.read(1, out_shape=(500, 500), masked=True, out_dtype='float32')
        if np.ma.getmaskarray(values).any() or not np.isfinite(values.data).all():
            raise ValueError('missing height samples')
        if not surface and (values.min() < 0 or values.max() > 4800):
            raise ValueError('terrain exceeds the supported 0–4800 m range')
        return values.data


def _acquire(folder, layer, bbox, slots, report, grid):
    surface = layer == SURFACE
    pages, records = [], []
    report[layer] = dict(pages=pages, tiles=records)
    try:
        selected = _catalog(layer, bbox, slots, pages)
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        report['gaps'].append(f'{layer} catalogue failed: {exc}')
        return records
    missing = sorted(slots.keys() - selected.keys())
    if missing:
        report['gaps'].append(f'{layer} missing tiles: {", ".join(missing)}')
        if not surface:
            return records

    def acquire(pos):
        asset = selected[pos]
        try:
            data = _fetch(asset['url'], prefix=surface)
            digest = hashlib.sha256(data).hexdigest()
            if not surface and asset['checksum'] and asset['checksum'].lower() != '1220' + digest:
                raise ValueError('STAC SHA-256 checksum mismatch')
            heights = _read(data, pos, surface)
        except (ValueError, rasterio.errors.RasterioError) as exc:
            return f'{asset["file"]}: {exc}'
        if surface:
            region = grid[slots[pos]]
            region[:] = np.clip(heights - region, 0, 45)
        else:
            with (folder / asset['file']).open('xb') as out:
                out.write(data)
            grid[slots[pos]] = heights
        return dict(asset, bytes=len(data), sha256=digest, prefixOnly=surface, tile=pos)

    with ThreadPoolExecutor(max_workers=4) as pool:
        for result in pool.map(acquire, sorted(selected)):
            if isinstance(result, str):
                report['gaps'].append(result)
            else:
                records.append(result)
    return records


def _provider(name, records):
    editions = ', '.join(sorted({record['edition'] for record in records}))
    return f'swisstopo {name} {editions}'


def prepare_tiles(folder, origin, bbox):
    """Return local generator fields. Use a fresh staging folder and WGS84 lon/lat bounds."""
    if len(origin) != 2 or any(type(v) is not int or v % 1000 for v in origin):
        raise ValueError('expected a kilometre-aligned LV95 northwest origin')
    west, south, east, north = bbox
    if not (5 < west < east < 11 and 45 < south < north < 49):
        raise ValueError('expected Swiss WGS84 bounds west,south,east,north')
    x, y = (v // 1000 for v in origin)
    slots = {f'{x+i}-{y-j-1}': np.s_[j*500:(j+1)*500, i*500:(i+1)*500]
             for i in range(6) for j in range(6)}
    folder.mkdir(parents=True, exist_ok=True)
    grid = np.empty((3000, 3000), dtype='float32')
    report = dict(origin=origin, bbox=bbox, crs='EPSG:2056', vertical='LN02', gaps=[],
                  credit='© swisstopo',
                  terms='https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices',
                  canopy='Surface 2 m overviews minus terrain, clipped to 0–45 m, averaged to 6 m. '
                         'May include buildings. Missing tiles contribute zero. '
                         'Surface SHA-256 covers downloaded prefix bytes only.')
    with (folder / 'tiles-source.json').open('x', encoding='utf-8') as out:
        try:
            terrain = _acquire(folder, GROUND, bbox, slots, report, grid)
            if len(terrain) != 36:
                raise ValueError('Incomplete Swiss terrain: ' + ' | '.join(report['gaps']))
            recipe = dict(dem=[a['file'] for a in terrain], provider=_provider('swissALTI3D', terrain))
            report['heightRangeMetres'] = [float(grid.min()), float(grid.max())]
            if report['heightRangeMetres'][1] > 3276.7:
                recipe['heightOffset'] = 2000
            surface = _acquire(folder, SURFACE, bbox, slots, report, grid)
            if surface:
                for pos in slots.keys() - {record['tile'] for record in surface}:
                    grid[slots[pos]] = 0
                canopy = np.rint(grid.reshape(1000, 3, 1000, 3).mean(axis=(1, 3))).astype('u1')
                with (folder / 'trees.bin').open('xb') as trees:
                    trees.write(canopy.tobytes())
                recipe['trees'] = dict(path='trees.bin', provider=_provider('swissSURFACE3D Raster', surface))
            return recipe
        finally:
            json.dump(report, out, indent=2, ensure_ascii=False)
