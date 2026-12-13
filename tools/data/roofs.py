"""Recover SwissBUILDINGS3D roof facets for the oriented bounds in features.json."""
from pathlib import Path
import json,re,zipfile
import shapely as sh
import numpy as np

def extract(files,buildings):
    # Match the source ordering in prepare.py. Keep the newer object if
    # two source records have the same decimetre centre.
    group={}
    for path in sorted(files):
        with zipfile.ZipFile(path) as z:
            data=z.read(z.namelist()[0]).decode()
        for b in data.split('<bldg:Building ')[1:]:
            faces=[]
            for roof in re.findall('<bldg:RoofSurface.*?</bldg:RoofSurface>',b,re.S):
                for s in re.findall('<gml:posList[^>]*>(.*?)</gml:posList>',roof,re.S):
                    faces.append(np.fromstring(s,sep=' ').reshape(-1,3))
            if not faces:continue
            xyz=np.concatenate(faces)
            if not (2586000<xyz[0,0]<2592000 and 1165000<xyz[0,1]<1171000):continue
            box=sh.minimum_rotated_rectangle(sh.MultiPoint(xyz[:,:2]))
            if box.area<5:continue
            key=round(box.centroid.x-2586000,1),round(1171000-box.centroid.y,1)
            group[key]=faces
    assert len(group)==len(buildings)
    result=[]
    for x,z,w,d,a,peak in buildings:
        # The serialized centre is rounded to mm. Resolve exact ties by
        # the nearest original key and verify the surveyed peak as well.
        key=min(group,key=lambda p:(p[0]-x)**2+(p[1]-z)**2)
        assert np.hypot(key[0]-x,key[1]-z)<.11
        faces=group.pop(key)
        triangles=[]
        for face in faces:
            face[:,0]-=2586000;face[:,1]=1171000-face[:,1]
            if sh.Polygon(face[:,:2]).area>.005:
                assert len(face)==4
                triangles.append(np.round(face[:-1],3))
        points=np.concatenate(triangles)
        assert abs(points[:,2].max()-peak)<.002
        shape=sh.union_all([sh.Polygon(t[:,:2]) for t in triangles],grid_size=.01)
        rings=[]
        for poly in sh.get_parts(shape):
            if poly.area<.02:continue
            # A clockwise x,z ring has its exterior on the left. Keep
            # collinear ridge vertices as they carry gable elevations.
            ring=[]
            for u,v in list(sh.geometry.polygon.orient(poly,sign=-1).exterior.coords)[:-1]:
                near=np.hypot(points[:,0]-u,points[:,1]-v)
                y=points[near<near.min()+.02,2].max()
                ring.append([round(u,2),round(v,2),float(y)])
            rings.append(ring)
        assert rings
        result.append(dict(faces=np.array(triangles).tolist(),rings=rings))
    return result

if __name__=='__main__':
    file=Path('mountains/schwarzsee/features.json')
    pack=json.loads(file.read_text())
    pack['roofs']=extract([Path('raw')/u.split('/')[-1] for u in Path('mountains/schwarzsee/roofs.urls').read_text().splitlines()],pack['buildings'])
    file.write_text(json.dumps(pack,separators=(',',':')))
