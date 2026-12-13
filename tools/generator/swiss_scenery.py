"""Prepare illustrative chalet roofs, lift supports and water from a local OSM extract."""
import hashlib
import json
import math

from pyproj import Transformer, network
from rasterio.features import rasterize
from rasterio.transform import Affine
from shapely import Polygon, box

from generate import OSM_NOTICES
from osm import pieces, plain


AERIAL = {'chair_lift', 'gondola', 'cable_car', 'mixed_lift'}
SURFACE = {'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow', 'magic_carpet'}
GRID = box(0, 0, 6000, 6000)


def _ground(height, x, z):
    # Roof overhangs and cables along the boundary can leave the playable grid.
    return float(height(min(6000, max(0, x)), min(6000, max(0, z))))


def _gable(polygon, height):
    """Use the same rectangle for the mesh, collision and tree exclusion."""
    rectangle = polygon.minimum_rotated_rectangle
    a, b, c, d, _ = rectangle.exterior.coords
    # In local x,z, clockwise winding gives upward roof normals and outward walls.
    if rectangle.exterior.is_ccw:
        b, d = d, b
    width, depth = math.dist(a, b), math.dist(b, c)
    if width < depth:
        a, b, c, d = b, c, d, a
        width, depth = depth, width
    x, z = rectangle.centroid.coords[0]
    if not (1 <= depth <= width <= 512 and 0 <= x <= 6000 and 0 <= z <= 6000):
        return None
    if not all(-256 <= v <= 6256 for p in (a, b, c, d) for v in p):
        return None

    # terrain.js rotates world deltas into the building's local frame.
    angle = math.atan2(a[1]-b[1], b[0]-a[0])
    ground = max(_ground(height, u, v) for u, v in (a, b, c, d, (x, z)))
    eave = round(ground + (3 if rectangle.area < 50 else 5), 2)
    top = round(eave + min(3, depth*.24), 2)

    def vertex(p):
        return [round(p[0], 2), round(p[1], 2), eave]

    def ridge(p, q):
        return [round((p[0]+q[0])/2, 2), round((p[1]+q[1])/2, 2), top]

    left, right = ridge(a, d), ridge(b, c)
    a, b, c, d = map(vertex, (a, b, c, d))
    building = [round(x, 2), round(z, 2), round(width, 2), round(depth, 2), round(angle, 7), top]
    roof = dict(rings=[[a, b, right, c, d, left]],
                faces=[[a, b, right], [a, right, left], [left, right, c], [left, c, d]])
    return building, roof


def _supports(line, height):
    """Every point becomes a tower. Thin dense geometry and sample long uphill spans."""
    # Keep the way endpoints and well separated intermediate points, including
    # mapped pylons. Drop short fragments rather than placing overlapping towers.
    if math.dist(line[0], line[-1]) < 12:
        return []
    points = [line[0]]

    def span(a, b):
        distance = math.dist(a, b)
        if distance >= 24:
            # The two cables run 2.7 m either side, 11.25 m above each foot,
            # with up to 2.3 m sag. Favour summits over cliffs for new posts.
            y, h = float(height(*a)), float(height(*b))
            dx, dz = (b[0]-a[0])/distance, (b[1]-a[1])/distance
            n = math.ceil(distance/3)
            mid, best, excess = None, -math.inf, -math.inf
            for i in range(1, n):
                t = i/n
                x, z = a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])
                chord = y+t*(h-y)
                ground = float(height(x, z))
                high = max(ground, _ground(height, x+2.7*dz, z-2.7*dx),
                           _ground(height, x-2.7*dz, z+2.7*dx))
                excess = max(excess, high-chord)
                # Prefer high ground with little cross slope, breaking ties
                # toward the midpoint to keep support spacing fairly even.
                score = ground-chord-(high-ground)-abs(t-.5)*distance*.1
                if min(i, n-i)*distance/n >= 12 and score > best:
                    best, mid = score, [round(x, 2), round(z, 2)]
            if mid is not None and (distance > 120 or excess > 6):
                span(a, mid)
                span(mid, b)
                return
        points.append(b)

    for p in line[1:-1]:
        if math.dist(points[-1], p) >= 24 and math.dist(p, line[-1]) >= 24:
            span(points[-1], p)
    span(points[-1], line[-1])
    if height(*points[0]) > height(*points[-1]):
        points.reverse()
    return points


def prepare_scenery(folder, origin, raw, height):
    """Write recipe inputs in a fresh folder. Height takes local x,z in metres."""
    east, north = origin
    network.set_network_enabled(False)
    project = Transformer.from_crs(4326, 2056, always_xy=True)
    elements = json.loads(raw)['elements']
    nodes = {e['id']: e for e in elements if e['type'] == 'node'}

    def local(node):
        x, y = project.transform(node['lon'], node['lat'], errcheck=True)
        return round(x-east, 2), round(north-y, 2)

    buildings, roofs, lifts, water = [], [], [], []
    skipped = surface = 0
    for way in elements:
        if way['type'] != 'way':
            continue
        tags = way.get('tags', {})
        if tags.get('aerialway') in SURFACE:
            surface += 1
        lift = (tags.get('aerialway') in AERIAL and 'railway' not in tags and
                not any(tags.get(k) == 'yes' for k in ('area', 'tunnel', 'disused', 'abandoned', 'construction')))
        lake = (tags.get('natural') == 'water' or tags.get('landuse') == 'reservoir'
                or tags.get('waterway') == 'riverbank')
        building = tags.get('building') not in (None, 'no', 'roof', 'construction', 'ruins')
        if not (lift or lake or building):
            continue
        identity = {key: way[key] for key in ('id', 'version') if key in way}
        if 'id' not in identity or any(type(value) is not int for value in identity.values()):
            raise ValueError('expected numeric OSM way id and version')
        geometry = way.get('geometry')
        if geometry is None:
            geometry = [nodes[n] for n in way['nodes']]
        points = [local(node) for node in geometry]
        closed = len(points) >= 4 and points[0] == points[-1]
        if lift and not closed:
            for line in pieces(points):
                supports = _supports(line, height)
                if supports:
                    name = plain(tags.get('name', '')) or f"OSM way {way['id']}"
                    lifts.append(dict(**identity, name=name, kind=tags['aerialway'], points=supports))
                else:
                    skipped += 1
            continue
        if not closed or tags.get('area') == 'no' or not (lake or building):
            skipped += 1
            continue
        polygon = Polygon(points)
        if not polygon.is_valid:
            skipped += 1
        elif polygon.intersects(GRID):
            if lake:
                water.append(polygon)
            elif polygon.area >= 5 and (model := _gable(polygon, height)):
                footprint, roof = model
                buildings.append(footprint)
                roofs.append(dict(**identity, **roof))
            else:
                skipped += 1

    recipe, gaps = {}, []
    folder.mkdir(parents=True, exist_ok=True)
    if buildings or lifts:
        data = dict(**OSM_NOTICES, origin=origin, sha256=hashlib.sha256(raw).hexdigest(),
                    source='OpenStreetMap ways with simulated rectangular gables and lift supports',
                    buildings=buildings, roofs=roofs, lifts=lifts)
        with (folder/'features.json').open('x', encoding='utf-8') as out:
            json.dump(data, out, allow_nan=False, ensure_ascii=False, separators=(',', ':'))
        recipe['features'] = dict(path='features.json', provider='OpenStreetMap')
    if water:
        mask = rasterize(water, out_shape=(3000, 3000), transform=Affine.scale(2), dtype='uint8')
        if mask.any():
            with (folder/'water.bin').open('xb') as out:
                out.write(mask.tobytes())
            recipe['water'] = dict(path='water.bin', provider='OpenStreetMap')
    gaps.append('Only individual OSM ways are used. Multipolygon relations are omitted.')
    if surface:
        gaps.append(f'Excluded {surface} OSM surface lift ways from aerial lift geometry.')
    if skipped:
        gaps.append(f'Skipped {skipped} unusable or undersized scenery shapes.')
    if not buildings:
        gaps.append('No usable OSM buildings.')
    if not lifts:
        gaps.append('No usable OSM aerial lifts.')
    if 'water' not in recipe:
        gaps.append('No usable closed OSM water polygons.')
    return recipe, gaps
