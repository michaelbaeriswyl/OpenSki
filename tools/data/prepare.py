"""Rebuild the Kaiseregg pack from Federal Office of Topography swisstopo OGD.
Run from project root with Python 3.12, rasterio, numpy and shapely installed.
"""
from pathlib import Path
from shoreline import refine_shore
import json,gzip,sqlite3,zipfile,subprocess,shapely,re
import numpy as np
import rasterio
from concurrent.futures import ThreadPoolExecutor

out=Path('mountains/schwarzsee')
cache=Path('raw')
cache.mkdir(exist_ok=True)
def fetch(url):
    path=cache/url.split('/')[-1]
    if not path.exists():
        args=['curl','-fsSL','--retry','3']
        if 'swisssurface3d' in url: # COG overviews are stored first
            args+=['-r','0-1999999']
        subprocess.run(args+['-o',str(path)+'.part',url],check=True)
        Path(str(path)+'.part').rename(path)
    return path
def pack(name,data):
    (out/name).write_bytes(gzip.compress(data,compresslevel=7,mtime=0))
def elevations(name,a):
    # Store signed decimetre deltas. One absolute value starts each row.
    q=np.rint(a*10).astype('<i2')
    q[:,1:]=np.diff(q,axis=1)
    pack(name,q.tobytes())
def mosaic(name):
    a=np.empty((3000,3000),np.float32)
    urls=json.loads((out/name).read_text())
    assert len(urls)==36
    with ThreadPoolExecutor(4) as pool:
        for key,path in zip(urls,pool.map(fetch,urls.values())):
            e,n=map(int,key.split('-'))
            i,j=500*(1170-n),500*(e-2586)
            with rasterio.open(path) as src:
                assert src.crs.to_epsg()==2056 and abs(src.bounds.left-e*1000)<.01 and abs(src.bounds.bottom-n*1000)<.01
                a[i:i+500,j:j+500]=src.read(1,out_shape=(500,500))
    assert np.all(np.isfinite(a)) and a.min()>900 and a.max()<2400
    return a
def horizon():
    # DHM25 MM, LV03. At this scale the sub-metre LV95 shift is negligible.
    archive=fetch('https://cms.geo.admin.ch/ogd/topography/DHM25_MM_ASCII_GRID.zip')
    rows=[]
    with zipfile.ZipFile(archive) as z,z.open('ASCII_GRID_1part/dhm25_grid_raster.asc') as f:
        header=dict(f.readline().decode().split() for i in range(6))
        assert float(header['cellsize'])==25 and int(header['nrows'])==9121
        for i,line in enumerate(f):
            north=302000-25*i
            if north<138000:break
            if north<=198000 and north%50==0:
                rows.append(np.fromstring(line,sep=' ',dtype=np.float32)[3160:5561:2])
    a=np.array(rows)
    assert a.shape==(1201,1201)
    print('Horizon',a.shape,a.min(),a.max())
    # Missing cells at the French frontier lie outside the playable area.
    assert a.max()<5000
    pack('horizon.gz',np.rint(np.where(a<0,430,a)).astype('<i2').tobytes())
def objects():
    from roofs import extract
    # Swiss winter lift geometry, and roof outlines simplified to oriented boxes.
    lifts=[]
    url='https://data.geo.admin.ch/ch.swisstopo.bahnen-winter/bahnen-winter/bahnen-winter_2056.gpkg'
    with sqlite3.connect('file:'+str(fetch(url))+'?mode=ro',uri=True) as db:
        for i in db.execute('select * from transport_winter_2056'):
            blob=i[1]
            line=shapely.from_wkb(blob[[8,40,56,56,72][(blob[3]>>1)&7]:])
            if 2586000<line.centroid.x<2592000 and 1165000<line.centroid.y<1171000:
                pts=[[round(x-2586000,1),round(1171000-y,1)] for x,y in line.geoms[0].coords]
                lifts.append(dict(name=i[2],points=pts))
    roofs={}
    for url in sorted((out/'roofs.urls').read_text().splitlines()):
        with zipfile.ZipFile(fetch(url)) as file:
            text=file.read(file.namelist()[0]).decode()
        for obj in text.split('<bldg:Building ')[1:]:
            points=[np.fromstring(s,sep=' ').reshape(-1,3) for roof in re.findall('<bldg:RoofSurface.*?</bldg:RoofSurface>',obj,re.S) for s in re.findall('<gml:posList[^>]*>(.*?)</gml:posList>',roof,re.S)]
            if not points:continue
            xyz=np.concatenate(points)
            x,z=xyz[0,0]-2586000,1171000-xyz[0,1]
            if not (0<x<6000 and 0<z<6000):continue
            box=shapely.minimum_rotated_rectangle(shapely.MultiPoint(xyz[:,:2]))
            if box.area<5:continue
            corners=np.array(box.exterior.coords)
            x,z=box.centroid.x-2586000,1171000-box.centroid.y
            a,b=np.diff(corners,axis=0)[:2]
            w,h=map(np.linalg.norm,[a,b])
            roofs[round(x,1),round(z,1)]=[round(float(i),3) for i in [x,z,w,h,np.arctan2(a[1],a[0]),xyz[:,2].max()]]
    print('Lifts and buildings',len(lifts),len(roofs))
    assert len(lifts)==4 and len(roofs)>50
    shapes=extract([fetch(url) for url in (out/'roofs.urls').read_text().splitlines()],list(roofs.values()))
    (out/'features.json').write_text(json.dumps(dict(lifts=lifts,buildings=list(roofs.values()),roofs=shapes),separators=(',',':')))
if __name__=='__main__':
    h=mosaic('tiles.json')
    elevations('height.gz',h)
    trees=mosaic('canopy.json')-h
    canopy=np.clip(trees,0,45).reshape(1000,3,1000,3).mean(axis=(1,3))
    print('Canopy',canopy.max(),(canopy>4).sum())
    pack('trees.gz',np.rint(canopy).astype('u1').tobytes())
    # Pixels within the horizontal water surface around Schwarzsee.
    lake=(abs(h-1045.04)<.012)
    lake[:1000,:]=False;lake[:,1500:]=False;lake[2000:,:]=False
    # Retain only water connected to the centre of Schwarzsee. Other terrain
    # can have the same elevation, particularly along the river.
    connected=np.zeros_like(lake)
    stack=[(1390,980)]
    while stack:
        r,c=stack.pop()
        if lake[r,c] and not connected[r,c]:
            connected[r,c]=True
            stack.extend(((r-1,c),(r+1,c),(r,c-1),(r,c+1)))
    lake=connected
    assert .42<lake.sum()*4e-6<.50
    print('Lake surface km2',lake.sum()*4e-6)
    pack('water.gz',refine_shore(bytearray(lake.astype('u1').tobytes())))
    objects()
    horizon()
