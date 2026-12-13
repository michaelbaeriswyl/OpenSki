"""Extract only the game road and downhill lines from a local OSM map response."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import tempfile

from pyproj import Transformer, network
from pyproj.exceptions import ProjError

from generate import OSM_NOTICES


ROAD = ('secondary', 'residential', 'unclassified', 'service')
# The game has one black tier. Retain the OSM tag when collapsing grades.
GRADES = {'easy': 'easy', 'intermediate': 'intermediate', 'advanced': 'expert', 'expert': 'expert'}


def clip(a, b):
    """Intersect the segment parameter interval with each coordinate slab."""
    lo, hi = 0., 1.
    for start, end in zip(a, b):
        if start == end:
            if not 0 <= start <= 6000:
                return None
            continue
        p, q = -start/(end-start), (6000-start)/(end-start)
        lo, hi = max(lo, min(p, q)), min(hi, max(p, q))
        if lo >= hi:
            return None

    def point(t):
        return [round(max(0, min(6000, x+t*(y-x))), 2) for x, y in zip(a, b)]

    return point(lo), point(hi)


def pieces(points):
    """Avoid artificial links where a way leaves the square and re-enters."""
    line = []
    for a, b in zip(points, points[1:]):
        segment = clip(a, b)
        if segment:
            start, end = segment
            if start != end:
                if not line:
                    line.append(start)
                if line[-1] != end:
                    line.append(end)
        if line and not all(0 <= c <= 6000 for c in b):
            yield line
            line = []
    if line:
        yield line


def plain(name):
    if not isinstance(name, str) or not name.isprintable() or '<' in name or '>' in name:
        raise ValueError('invalid OSM line name or reference')
    return name.strip()


def extract(raw, recipe):
    if recipe['crs'] != 'EPSG:2056':
        raise ValueError('expected EPSG:2056')
    east, north = recipe['origin']
    if not all(math.isfinite(v) for v in (east, north)):
        raise ValueError('nonfinite origin')
    network.set_network_enabled(False)
    project = Transformer.from_crs(4326, 2056, always_xy=True)

    def local(node):
        x, y = project.transform(node['lon'], node['lat'], errcheck=True)
        return x-east, north-y

    elements = json.loads(raw)['elements']
    nodes = {e['id']: e for e in elements if e['type'] == 'node'}
    roads, runs = [], []
    for way in elements:
        if way['type'] != 'way':
            continue
        tags = way.get('tags', {})
        if tags.get('area') == 'yes' or tags.get('tunnel') == 'yes':
            continue
        road = tags.get('highway') in ROAD
        downhill = ('downhill' in tags.get('piste:type', '').split(';')
                    and tags.get('piste:difficulty') in GRADES)
        if not (road or downhill):
            continue
        # Use explicit way geometry when present. Otherwise resolve the
        # node list from the local OSM response.
        geometry = way.get('geometry')
        if geometry is None:
            geometry = [nodes[n] for n in way['nodes']]
        points = [local(n) for n in geometry]
        if len(points) < 2:
            raise ValueError('way needs at least two coordinates')
        if type(way['id']) is not int:
            raise ValueError('expected a numeric OSM way id')
        identity = dict(id=way['id'])
        if 'version' in way:
            if type(way['version']) is not int:
                raise ValueError('expected a numeric version')
            identity['version'] = way['version']
        for line in pieces(points):
            if road:
                roads.append(dict(**identity, points=line, kind=tags['highway'],
                                  name=plain(tags.get('name', '')), bridge=tags.get('bridge') == 'yes'))
            if downhill and points[0] != points[-1]:
                grade = tags['piste:difficulty']
                original = {'sourceGrade': grade} if GRADES[grade] != grade else {}
                runs.append(dict(**identity, **original, points=line, grade=GRADES[grade],
                                 name=plain(tags.get('piste:name', tags.get('name', ''))),
                                 ref=plain(tags.get('piste:ref', tags.get('ref', '')))))
    start_names = {point['name'] for point in recipe.get('starts', [])}
    if any(run['name'] in start_names for run in runs):
        raise ValueError('choose start names distinct from named pistes in the recipe')
    meta = dict(**OSM_NOTICES, origin=[east, north], sha256=hashlib.sha256(raw).hexdigest(),
                source='OpenStreetMap local JSON extract',
                coordinates=f'Metres from LV95 E {east} N {north}, x east and z south')
    return {'roads': dict(**meta, roads=roads), 'pistes': dict(**meta, runs=runs)}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--config', type=Path, required=True, help='same LV95 recipe as generate.py')
    cli.add_argument('--input', type=Path, required=True, help='local UTF-8 OSM JSON response')
    cli.add_argument('--output', type=Path, required=True, help='new output directory')
    args = cli.parse_args()
    out = args.output
    try:
        if out.exists() or out.is_symlink():
            raise ValueError(f'refusing to replace {out}')
        layers = extract(args.input.read_bytes(), json.loads(args.config.read_text(encoding='utf-8')))
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out.parent) as temp:
            stage = Path(temp)/'layers'
            stage.mkdir()
            for key, layer in layers.items():
                data = json.dumps(layer, allow_nan=False, ensure_ascii=False, separators=(',', ':'))+'\n'
                if len(data.encode('utf-8')) > 16*1024*1024:
                    raise ValueError(f'{key} exceeds 16 MiB')
                (stage/(key+'.json')).write_text(data, encoding='utf-8')
            stage.rename(out)
        print(f"Road pieces {len(layers['roads']['roads'])}, piste pieces {len(layers['pistes']['runs'])}")
    except (KeyError, ValueError, OSError, TypeError, AttributeError, ProjError) as exc:
        cli.error(str(exc))


if __name__ == '__main__':
    main()
