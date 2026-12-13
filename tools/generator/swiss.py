"""Resolve a Swiss place and prepare a temporary LV95 recipe for tools/create.mjs."""
import argparse
from datetime import datetime, timezone
import hashlib
import html
from http.client import HTTPException
import json
import math
from pathlib import Path
import re
import shutil
import tempfile
import time
import unicodedata
from urllib.parse import urlencode
from urllib.request import build_opener, Request
import zipfile

import numpy as np
from pyproj import Transformer, network

from osm import extract, plain
from raster import mosaic
from swiss_tiles import prepare_tiles, NoRedirects

SEARCH = 'https://api3.geo.admin.ch/rest/services/ech/SearchServer'
OSM = 'https://overpass.osm.ch/api/interpreter'
LIMIT = 32 * 1024 * 1024
network.set_network_enabled(False)
PROJECT = Transformer.from_crs(4326, 2056, always_xy=True)


def fetch(endpoint, params):
    request = Request(endpoint + '?' + urlencode(params), headers={'User-Agent': 'OpenSki terrain creator'})
    with build_opener(NoRedirects()).open(request, timeout=60) as res:
        data = res.read(LIMIT+1)
        if res.status != 200 or not data or len(data) > LIMIT:
            raise ValueError('Expected a complete map response within 32 MiB')
        return data


def slug(name):
    letters = unicodedata.normalize('NFKD', name.casefold()).encode('ascii', 'ignore').decode()
    return re.sub('[^a-z0-9]+', '-', letters).strip('-')


def match(name, results):
    places, lifts = [], []
    for entry in results:
        a = entry['attrs']
        label = re.search(r'<b>([^<>]+)</b>', a['label'])
        if not label:
            continue
        key = slug(html.unescape(label[1]))
        if a.get('objectclass') == 'TLM_UEBRIGE_BAHN' and f'-{slug(name)}-' in f'-{key}-':
            lifts.append(PROJECT.transform(a['lon'], a['lat'], errcheck=True))
        if key != slug(name) and key not in (prefix+slug(name) for prefix in ('le-', 'la-', 'les-')):
            continue
        town = a.get('objectclass') == 'TLM_SIEDLUNGSNAME'
        places.append((0 if town else 1, PROJECT.transform(a['lon'], a['lat'], errcheck=True)))
    if not places:
        raise ValueError('No exact Swiss place. Try a nearby village name or --center E,N in LV95.')
    # A uniquely corroborated lift helps distinguish a ski summit from a
    # field with the same name. Require an exact place close to that lift.
    nearby = [lift for lift in lifts if any(math.dist(p, lift) <= 2000 for _, p in places)]
    if nearby and all(math.dist(nearby[0], other) <= 1500 for other in nearby):
        if not any(level == 0 and math.dist(point, nearby[0]) > 2000 for level, point in places):
            return nearby[0]
    priority, point = min(places, key=lambda p: p[0])
    if any(level == priority and math.dist(point, other) > 1500 for level, other in places):
        raise ValueError('Ambiguous Swiss place. Choose a village or specify --center E,N in LV95.')
    return point


def bounds(origin, margin=0):
    x, y = origin
    return [round(v, 7) for v in PROJECT.transform_bounds(
        x-margin, y-6000-margin, x+6000+margin, y+margin, direction='INVERSE')]


def query(bbox):
    w, s, e, n = bbox
    tags = ('way["piste:type"~"downhill"]', 'way["highway"~"^(secondary|residential|unclassified|service)$"]',
            'way["aerialway"]', 'way["building"]', 'way["natural"="water"]',
            'way["waterway"="riverbank"]', 'way["landuse"="reservoir"]', 'node["natural"="peak"]')
    ways = ''.join(f'{tag}({s},{w},{n},{e});' for tag in tags)
    return f'[out:json][timeout:45];({ways});out geom;'


def mapped(raw, origin, adjust):
    response = json.loads(raw)
    if response.get('remark') or not isinstance(response.get('elements'), list):
        raise ValueError('Incomplete OpenStreetMap response. Retry later or supply --osm.')
    downhill = [w for w in response['elements'] if w['type'] == 'way' and
                'downhill' in w.get('tags', {}).get('piste:type', '').split(';')]
    # Only project the downhill lines when comparing adjacent kilometre squares.
    subset = json.dumps(dict(elements=downhill)).encode() if all('geometry' in w for w in downhill) else raw
    choices = []
    for dx in (-1000, 0, 1000) if adjust else (0,):
        for dy in (-1000, 0, 1000) if adjust else (0,):
            corner = [origin[0]+dx, origin[1]+dy]
            runs = extract(subset, dict(crs='EPSG:2056', origin=corner))['pistes']['runs']
            length = sum(math.dist(a, b) for r in runs for a, b in zip(r['points'], r['points'][1:]))
            if length >= 60:
                choices.append((length - .25*math.hypot(dx, dy), corner))
    if not choices:
        raise ValueError('No usable graded downhill lines in this sector. Choose another centre or supply --osm.')
    origin = max(choices)[1]
    layers = extract(raw, dict(crs='EPSG:2056', origin=origin))
    ids = {r['id'] for r in layers['pistes']['runs']}
    return origin, layers, dict(downhillWaysInQuery=len(downhill), includedWays=len(ids),
                                excludedWayIds=[w['id'] for w in downhill if w['id'] not in ids])


DHM_URL = 'https://cms.geo.admin.ch/ogd/topography/DHM25_MM_ASCII_GRID.zip'
DHM_HASH = '53c926c7c1dc9d34d59fb749e135dfb3147853c90d047b007b3018486df0dd46'


def backdrop(cache, gaps):
    """Keep one verified national grid across previews. Never replace an existing archive."""
    archive = cache/'DHM25_MM_ASCII_GRID.zip'
    try:
        if cache.is_symlink() or archive.is_symlink():
            raise ValueError('DHM25 cache must be a real folder and file')
        cache.mkdir(exist_ok=True)
        digest = hashlib.sha256()
        if archive.is_file():
            with archive.open('rb') as src:
                for chunk in iter(lambda: src.read(1024*1024), b''):
                    digest.update(chunk)
            if digest.hexdigest() != DHM_HASH:
                raise ValueError('Existing DHM25 archive differs from the verified edition')
        else:
            if shutil.disk_usage(cache).free < 400_000_000:
                raise ValueError('Low disk space for the optional 269 MB DHM25 download')
            print('Caching the 269 MB Swiss backdrop once in raw/', flush=True)
            request = Request(DHM_URL, headers={'User-Agent': 'OpenSki terrain creator'})
            with tempfile.TemporaryDirectory(dir=cache) as tmp:
                stage = Path(tmp)/'dhm25.zip'
                with build_opener(NoRedirects()).open(request, timeout=60) as src, stage.open('xb') as out:
                    for chunk in iter(lambda: src.read(1024*1024), b''):
                        if out.tell()+len(chunk) > 269065348:
                            raise ValueError('Oversized DHM25 archive')
                        digest.update(chunk)
                        out.write(chunk)
                if digest.hexdigest() != DHM_HASH:
                    raise ValueError('DHM25 archive checksum mismatch')
                archive.hardlink_to(stage)
        return archive
    except (ValueError, OSError, HTTPException) as exc:
        gaps.append(f'No DHM25 backdrop. {exc}')
        return None


def horizon(path, origin, folder):
    # DHM25 national ASCII grid in LV03, nominal two-million/one-million translation.
    with zipfile.ZipFile(path) as archive, archive.open('ASCII_GRID_1part/dhm25_grid_raster.asc') as src:
        header = dict(src.readline().decode().lower().split() for _ in range(6))
        expected = dict(ncols=15401, nrows=9121, xllcorner=479987.5, yllcorner=73987.5,
                        cellsize=25, nodata_value=-9999)
        if any(float(header.get(k, 'nan')) != v for k,v in expected.items()):
            raise ValueError('Expected the swisstopo national DHM25 grid with original LV03 coordinates')
        x = (origin[0]-2000000-27000-480000)//25
        y = (302000-(origin[1]-1000000+27000))//25
        if min(x,y) < 0 or x+2400 >= int(header['ncols']) or y+2400 >= int(header['nrows']):
            return None
        rows = []
        for j, line in enumerate(src):
            if j > y+2400:
                break
            if j >= y and (j-y)%2 == 0:
                rows.append(np.fromstring(line, sep=' ', dtype=np.float32)[x:x+2401:2])
    grid = np.array(rows)
    if np.any(grid == -9999):
        return None
    if grid.shape != (1201,1201) or not np.isfinite(grid).all() or grid.min() < 0 or grid.max() > 5000:
        raise ValueError('Incomplete DHM25 horizon')
    np.rint(grid).astype('<i2').tofile(folder/'horizon.bin')
    return dict(provider='swisstopo DHM25', path='horizon.bin')


def prepare(args):
    from swiss_scenery import prepare_scenery
    name = plain(args.name)
    if not slug(name) or len(slug(name)) > 60 or len(name) > 100:
        raise ValueError('Use a short public place name')
    timing = {}
    start = time.monotonic()
    if args.center:
        x, y = map(float, args.center.split(','))
    else:
        data = fetch(SEARCH, dict(type='locations', origins='gazetteer', sr=2056, searchText=name, limit=50))
        x, y = match(name, json.loads(data)['results'])
    if not (2480000 <= x <= 2840000 and 1070000 <= y <= 1300000):
        raise ValueError('Expected a Swiss LV95 centre')
    origin = [(round(x/1000)-3)*1000, (round(y/1000)+3)*1000]
    bbox = bounds(origin, 0 if args.center else 1000)
    if args.osm:
        if not args.osm.is_file() or args.osm.stat().st_size > LIMIT:
            raise ValueError('Expected local OSM JSON within 32 MiB')
        raw = args.osm.read_bytes()
    else:
        raw = fetch(OSM, dict(data=query(bbox)))
    origin, layers, counts = mapped(raw, origin, not args.center)
    runs = layers['pistes']['runs']
    timing['map'] = round(time.monotonic()-start, 2)
    print(f'{name} · LV95 {origin} · {len(runs)} graded downhill pieces', flush=True)
    folder = args.output
    t = time.monotonic()
    cfg = prepare_tiles(folder, origin, bounds(origin))
    timing['terrainAndCanopy'] = round(time.monotonic()-t, 2)
    t = time.monotonic()
    offset = cfg.get('heightOffset', 0)
    dem = mosaic((folder/p for p in cfg['dem']), origin, offset)

    def height(x,z):
        return float(dem[min(2999,max(0,int(z/2))), min(2999,max(0,int(x/2)))])/10 + offset

    for run in runs:
        points = run['points']
        if height(*points[0]) < height(*points[-1]):
            points.reverse()
    for key, data in layers.items():
        if not args.osm:
            data['source'] = OSM
        (folder/f'{key}.json').write_text(json.dumps(data, allow_nan=False), encoding='utf-8')
        cfg[key] = dict(path=f'{key}.json', provider='OpenStreetMap')
    scenery, gaps = prepare_scenery(folder, origin, raw, height)
    cfg.update(scenery)
    tiles = json.loads((folder/'tiles-source.json').read_text(encoding='utf-8'))
    gaps.extend(tiles['gaps'])
    archive = args.dhm25 or backdrop(Path('raw'), gaps)
    if archive:
        distant = horizon(archive, origin, folder)
        if distant:
            cfg['horizon'] = distant
        else:
            gaps.append('DHM25 has incomplete coverage. Distant heights repeat the terrain edge.')
    else:
        gaps.append('Distant heights repeat the terrain edge. Supply --dhm25 for surveyed ridges.')
    labels = []
    for node in json.loads(raw)['elements']:
        tags = node.get('tags', {})
        if node['type']=='node' and tags.get('natural')=='peak' and tags.get('name'):
            e,n = PROJECT.transform(node['lon'], node['lat'], errcheck=True)
            px,pz = round(e-origin[0],2), round(origin[1]-n,2)
            if 0 <= px <= 6000 and 0 <= pz <= 6000:
                labels.append(dict(kind='peak',text=plain(tags['name']),x=px,z=pz,elevation=round(height(px,pz))))
    j,i = np.unravel_index(dem.argmax(), dem.shape)
    sx,sz = int(i)*2+1,int(j)*2+1
    x,z = runs[0]['points'][0]
    seed = 'Preview'
    while any(r['name']==seed for r in runs):
        seed += ' start'
    source = [cfg['provider'] + ' supplies ground heights.', 'OpenStreetMap supplies mapped features. '
              'Buildings, tower positions and piste widths are approximations.']
    if 'trees' in cfg:
        source.append('Canopy estimates use '+cfg['trees']['provider']+'.')
    source.append('Distant terrain uses swisstopo DHM25.' if 'horizon' in cfg else 'The distant horizon repeats the sector edges.')
    cfg.update(id='ch-'+slug(name),name=name,country='Switzerland',crs='EPSG:2056',origin=origin,
               credit='© swisstopo',description=f'Explore a 6 × 6 km sector around {name}.',
               starts=[dict(name=seed,x=x,z=z,heading=0)],labels=labels,source=' '.join(source),
               summit=dict(x=sx,z=sz,heading=math.degrees(math.atan2(x-sx,sz-z))%360))
    timing['prepare'] = round(time.monotonic()-t, 2)
    report = dict(created=datetime.now(timezone.utc).isoformat(), origin=origin, timingSeconds=timing,
                  horizon=('local DHM25' if args.dhm25 else DHM_URL) if 'horizon' in cfg else 'edge extension',
                  search=SEARCH if not args.center else 'explicit LV95 centre',
                  osm=dict(provider=OSM if not args.osm else 'local',bbox=bbox,sha256=hashlib.sha256(raw).hexdigest(),
                           **counts), gaps=gaps)
    for filename, obj in [('recipe.json',cfg),('sources.json',report)]:
        (folder/filename).write_text(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('name')
    cli.add_argument('--center',help='LV95 easting,northing for a particular public sector')
    cli.add_argument('--osm',type=Path,help='local OSM JSON covering the selected sector')
    cli.add_argument('--dhm25',type=Path,help='local swisstopo DHM25_MM_ASCII_GRID.zip')
    cli.add_argument('--output',type=Path,required=True)
    try:
        prepare(cli.parse_args())
    except (ValueError, KeyError, TypeError, OSError, HTTPException, zipfile.BadZipFile) as exc:
        cli.error(str(exc))
