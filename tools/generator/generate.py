"""Generate a schema 1 OpenSki mountain from local, pre-aligned LV95 inputs."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
import struct
import subprocess
import tempfile


OSM_NOTICES = dict(credit='© OpenStreetMap contributors',
                   attribution='https://www.openstreetmap.org/copyright',
                   license='https://opendatacommons.org/licenses/odbl/1-0/')
GRIDS = {'height': (3000, 2), 'horizon': (1201, 50), 'water': (3000, 2), 'trees': (1000, 6)}
EMPTY = {'roads': {'roads': []}, 'pistes': {'runs': []},
         'features': {'buildings': [], 'lifts': [], 'roofs': []}}
OPTIONAL = ('overview', 'compactOverview', 'date', 'country', 'startHour', 'heightOffset')
META = ('id', 'name', 'origin', 'crs', 'starts', 'summit', 'labels', 'credit', 'description', 'source')


def fixture():
    """A long, clear north-facing slope with a shallow central ridge."""
    return dict(id='test-ridge', name='Test Ridge', origin=[2600000, 1200000], crs='EPSG:2056',
                starts=[dict(name='Ridge', x=3000, z=5000, heading=0),
                        dict(name='Halfway', x=3000, z=3000, heading=0)],
                summit=dict(x=3000, z=5450, heading=0),
                labels=[dict(x=3000, z=5450, text='Test Ridge', kind='peak')],
                description='An artificial north-facing ridge for offline game tests.',
                credit='OpenSki synthetic terrain', source='Generated test surface, no survey data',
                provider='Synthetic')


def ridge(j, i):
    return 8000 - abs(2*i + 1 - 3000)//2 + 5*j + 2


def synthetic_rows():
    # Decimetres. The same cross-section and 0.25 grade on every row
    # give predictable signed deltas on both sides of the ridge.
    cross = [ridge(0, i) for i in range(3000)]
    deltas = struct.pack('<2999h', *(b-a for a, b in zip(cross, cross[1:])))
    for j in range(3000):
        yield struct.pack('<h', ridge(j, 0)) + deltas


def horizon(sample):
    # Sample the nearest near-grid centres. Beyond the pack repeat the edge.
    indices = [max(0, min(2999, i*25 - 13500)) for i in range(1201)]
    last = None
    for j in indices:
        if j != last:
            row = struct.pack('<1201h', *(round(int(sample(j, i))/10) for i in indices))
            last = j
        yield row


def emit(folder, config, base):
    pack = {k: config[k] for k in META}
    pack.update({k: config[k] for k in OPTIONAL if k in config})
    pack.update(schema=1, sizeMetres=6000, layers={})

    def save(key, data, provider):
        path = folder / (key + ('.gz' if key in GRIDS else '.json'))
        layer = dict(path=f"mountains/{pack['id']}/{path.name}", provider=provider)
        if key in GRIDS:
            layer['side'], layer['spacingMetres'] = GRIDS[key]
            with path.open('wb') as stream:
                with gzip.GzipFile('', 'wb', compresslevel=6, fileobj=stream, mtime=0) as out:
                    for row in data:
                        out.write(row)
        else:
            path.write_text(json.dumps(data, allow_nan=False, separators=(',', ':'))+'\n', encoding='utf-8')
        layer['sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
        pack['layers'][key] = layer

    if base is None:
        save('height', synthetic_rows(), config['provider'])
        sample = ridge
    else:
        from raster import delta_rows, mosaic
        if not isinstance(config['dem'], list) or not config['dem']:
            raise ValueError('dem must list one or more local tiles')
        offset = config.get('heightOffset', 0)
        heights = mosaic((base/name for name in config['dem']), config['origin'], offset)
        save('height', delta_rows(heights), config['provider'])
        def sample(j, i):
            return int(heights[j, i]) + offset*10

    for key in ['horizon', 'water', 'trees']:
        side = GRIDS[key][0]
        if key in config:
            layer = config[key]
            expected = side*side*(2 if key == 'horizon' else 1)
            with (base/layer['path']).open('rb') as src:
                data = src.read(expected + 1)
            if len(data) != expected or (key == 'water' and max(data) > 1):
                raise ValueError(f'invalid raw {key} grid')
            save(key, [data], layer['provider'])
        elif key == 'horizon':
            save(key, horizon(sample), config['provider'] + (' (edge extension)' if base else ''))
        else:
            save(key, [bytes(side*side)], 'Empty')
    for key, empty in EMPTY.items():
        if key not in config:
            save(key, empty, 'Empty')
            continue
        layer = config[key]
        path = base/layer['path']
        if path.stat().st_size > 16*1024*1024:
            raise ValueError(f'{path} exceeds 16 MiB')
        data = json.loads(path.read_text(encoding='utf-8'))
        if not all(isinstance(data[field], list) for field in empty):
            raise ValueError(f'invalid {key} arrays')
        if data.get('origin', config['origin']) != config['origin']:
            raise ValueError(f'{key} LV95 origin differs from pack')
        if layer['provider'] == 'OpenStreetMap':
            data.update(OSM_NOTICES)
        save(key, data, layer['provider'])
    (folder/'manifest.json').write_text(json.dumps(pack, indent=2, ensure_ascii=False)+'\n', encoding='utf-8')


def validate(config):
    unknown = config.keys() - set(META) - set(OPTIONAL) - {'provider', 'dem', 'horizon', 'water', 'trees'} - EMPTY.keys()
    if unknown:
        raise ValueError(f'unrecognized keys {sorted(unknown)}')

    if config['crs'] != 'EPSG:2056':
        raise ValueError('only EPSG:2056 is supported')


def check_pack(root, name):
    # Exercise the very same validator as the build, before exposing output.
    validator = Path(__file__).resolve().parents[1] / 'pack.mjs'
    code = 'const {readPack}=await import(process.argv[1]);readPack(process.argv[2])'
    subprocess.run(['node', '--input-type=module', '-e', code, validator.as_uri(), name],
                   cwd=root, check=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    mode = cli.add_mutually_exclusive_group(required=True)
    mode.add_argument('--fixture', action='store_true', help='create the offline Test Ridge fixture')
    mode.add_argument('--config', type=Path, help='JSON input recipe')
    cli.add_argument('--start-hour', type=float, help='opening Swiss local hour in half-hour steps')
    cli.add_argument('--output', type=Path, required=True, help='new directory named for the pack id')
    args = cli.parse_args()
    out = args.output
    try:
        config = fixture() if args.fixture else json.loads(args.config.read_text(encoding='utf-8'))
        if out.name != config['id'] or not re.fullmatch('[a-z][a-z0-9-]{0,63}', out.name):
            raise ValueError('output directory must match a valid pack id')
        if args.start_hour is not None:
            config['startHour'] = args.start_hour
        validate(config)
        if out.exists() or out.is_symlink():
            raise ValueError(f'refusing to replace {out}')
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=out.parent) as temp:
            folder = Path(temp)/'mountains'/out.name
            folder.mkdir(parents=True)
            emit(folder, config, None if args.fixture else args.config.parent)
            check_pack(temp, out.name)
            folder.rename(out)
        print(out/'manifest.json')
    except subprocess.CalledProcessError:
        cli.error('pack failed validation')
    except (KeyError, ValueError, OSError, TypeError, OverflowError) as exc:
        cli.error(str(exc))


if __name__ == '__main__':
    main()
