"""Convert a resort-sized OpenStreetMap extract into a separate ODbL layer."""
import json, hashlib
from pathlib import Path
from pyproj import Transformer
from shapely import LineString, line_merge, MultiLineString

url='https://api.openstreetmap.org/api/0.6/map.json?bbox=7.272,46.648,7.322,46.675'
path=Path('raw/ski-osm.json')
raw=json.loads(path.read_bytes())
project=Transformer.from_crs(4326,2056,always_xy=True)
nodes={e['id']:e for e in raw['elements'] if e['type']=='node'}
ways={e['id']:e for e in raw['elements'] if e['type']=='way'}
def line(way):
    result=[]
    for i in way['nodes']:
        n=nodes[i]
        x,y=project.transform(n['lon'],n['lat'])
        result.append([round(x-2586000,2),round(1171000-y,2)])
    return result
runs=[]
for i,w in ways.items():
    tags=w.get('tags',{})
    if 'downhill' not in tags.get('piste:type','').split(';'):continue
    assert tags.get('area')!='yes' and w['nodes'][0]!=w['nodes'][-1]
    points=line(w)
    assert all(0<=x<6000 and 0<=z<6000 for x,z in points)
    runs.append(dict(id=i,version=w['version'],name=tags.get('piste:name',tags.get('name','')),
      ref=tags.get('piste:ref',tags.get('ref','')),grade=tags.get('piste:difficulty','unknown'),points=points))
water=next(e for e in raw['elements'] if e['type']=='relation' and e['id']==2132952)
assert all(m['role']=='outer' for m in water['members'])
shore=line_merge(MultiLineString([line(ways[m['ref']]) for m in water['members']]))
assert shore.is_ring and len(runs)>20
layer=dict(credit='© OpenStreetMap contributors',source=url,attribution='https://www.openstreetmap.org/copyright',
    license='https://opendatacommons.org/licenses/odbl/1-0/',sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
    coordinates='Metres from LV95 E 2586000 N 1171000, x east and z south',runs=runs,
    shoreline=dict(relation=water['id'],version=water['version'],points=list(shore.coords)))
Path('mountains/schwarzsee/pistes.json').write_text(json.dumps(layer,ensure_ascii=False,separators=(',',':'))+'\n')
print(len(runs),'ways',sum(LineString(i['points']).length for i in runs),'m')
