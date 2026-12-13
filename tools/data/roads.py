"""Prepare a local OpenStreetMap road layer. Keep the two source extracts independent."""
from pathlib import Path
import json, hashlib
from pyproj import Transformer
from shapely import LineString, box, get_parts

url='https://api.openstreetmap.org/api/0.6/map.json?bbox=7.255,46.636,7.335,46.691'
source=Path('raw/roads-osm.json').read_bytes()
data=json.loads(source)
project=Transformer.from_crs(4326,2056,always_xy=True)
nodes={n['id']:project.transform(n['lon'],n['lat']) for n in data['elements'] if n['type']=='node'}
extent=box(2586000,1165000,2592000,1171000)
roads=[]
for way in data['elements']:
    if way['type']!='way':continue
    tags=way.get('tags',{})
    kind=tags.get('highway')
    if kind not in {'secondary','residential','unclassified','service'}:continue
    if tags.get('area')=='yes' or tags.get('tunnel')=='yes':continue
    for part in get_parts(LineString([nodes[n] for n in way['nodes']]).intersection(extent)):
        if part.length<.1:continue
        points=[[round(x-2586000,2),round(1171000-y,2)] for x,y in part.coords]
        roads.append(dict(id=way['id'],version=way['version'],kind=kind,name=tags.get('name',''),
            bridge=tags.get('bridge')=='yes',points=points))
layer=dict(credit='© OpenStreetMap contributors',source=url,attribution='https://www.openstreetmap.org/copyright',
    license='https://opendatacommons.org/licenses/odbl/1-0/',sha256=hashlib.sha256(source).hexdigest(),
    coordinates='Metres from LV95 E 2586000 N 1171000, x east and z south',roads=roads)
Path('mountains/schwarzsee/roads.json').write_text(json.dumps(layer,ensure_ascii=False,separators=(',',':'))+'\n')
print(len(roads),'pieces',len(set(r['id'] for r in roads)),'ways',sum(LineString(i['points']).length for i in roads),'m')
