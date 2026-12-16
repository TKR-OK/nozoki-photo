#!/usr/bin/env python3
"""Build a logo-free clothed sample from the exact Khronos Cesium Man GLB.

Usage: python build-field-suit.py /path/to/CesiumMan.glb [field-suit.glb]
"""
from collections import defaultdict, deque
from hashlib import sha256
from io import BytesIO
from PIL import Image
import json
import math
from pathlib import Path
import struct
import sys

source = Path(sys.argv[1]).read_bytes()
target = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).with_name('field-suit.glb')
magic, version, original_length = struct.unpack_from('<4sII', source)
assert magic == b'glTF' and version == 2 and original_length == len(source)
jlen, = struct.unpack_from('<I', source, 12)
doc = json.loads(source[20:20+jlen])
data = source[28+jlen:]
names = ['ShoulderWidth', 'ArmMass', 'LegMass', 'WaistWidth', 'HeadSize']
primitive, = doc['meshes'][0]['primitives']
assert len(doc['meshes']) == len(doc['skins']) == 1
assert len(doc.get('images', [])) == 1

def read(i, code):
    acc = doc['accessors'][i]
    view = doc['bufferViews'][acc['bufferView']]
    offset = view.get('byteOffset',0)+acc.get('byteOffset',0)
    stride = view.get('byteStride',struct.calcsize(code))
    return [struct.unpack_from(code,data,offset+stride*k) for k in range(acc['count'])]

points = read(primitive['attributes']['POSITION'],'<fff')
faces = [v[0] for v in read(primitive['indices'],'<H')]
# The source is one welded suit/helmet shell, including boots and gloves.
# No independent underlying body/skin mesh is exported.
geometry = [tuple(round(x,5) for x in v) for v in points]
adj = defaultdict(set)
for t in range(0,len(faces),3):
    f = [geometry[faces[t+a]] for a in range(3)]
    for i,j in [(0,1),(1,2),(2,0)]:
        adj[f[i]].add(f[j])
        adj[f[j]].add(f[i])
visited={geometry[0]}
line=deque(visited)
while line:
    for v in adj[line.popleft()]:
        if v not in visited:
            visited.add(v)
            line.append(v)
assert len(visited)==len(set(geometry))==2338

# Copy only skin + geometry accessors. Remove original mark-bearing JPEG,
# UV layout and animation data from the actual binary, not just JSON refs.
accs,views,buf=[],[],bytearray()
def geometry_view(payload,target_opt=None):
    while len(buf)%4: buf.append(0)
    d={'buffer':0,'byteOffset':len(buf),'byteLength':len(payload)}
    if target_opt:d['target']=target_opt
    views.append(d)
    buf.extend(payload)
    return len(views)-1
def build_acc(values,base_format,component_type,type_,target=None,normalized=False):
    code='<'+base_format
    packed=b''.join(struct.pack(code,*v) for v in values)
    rec={'bufferView':geometry_view(packed,target),'componentType':component_type,'count':len(values),'type':type_}
    if normalized:rec['normalized']=True
    if type_=='VEC3' or type_=='SCALAR':
        rec['min']=[min(col) for col in zip(*values)]
        rec['max']=[max(col) for col in zip(*values)]
    accs.append(rec)
    return len(accs)-1

attrs={}
for k,code,ct,typ,normal in [('POSITION','3f',5126,'VEC3',False),('NORMAL','3f',5126,'VEC3',False),
        ('JOINTS_0','4H',5123,'VEC4',False),('WEIGHTS_0','4f',5126,'VEC4',False)]:
    v=read(primitive['attributes'][k],'<'+code)
    if k=='WEIGHTS_0':
        v=[[x/sum(a) for x in a] for a in v]
    attrs[k]=build_acc(v,code,ct,typ,34962,normal)
index=build_acc([(v,) for v in faces],'H',5123,'SCALAR',34963)
skin=doc['skins'][0]
skin['inverseBindMatrices']=build_acc(read(skin['inverseBindMatrices'],'<16f'),'16f',5126,'MAT4')

def smooth(a,b,v):
    t=max(0,min(1,(v-a)/(b-a)))
    return t*t*(3-2*t)
def band(lo,hi,edge,v):
    return smooth(lo-edge,lo,v)*(1-smooth(hi,hi+edge,v))
def mix(a,b,t):
    return tuple(x+(y-x)*t for x,y in zip(a,b))
# The original UVs are retained; not one pixel of the trademark-bearing
# original image is read. Uniform stitching/panels/zip are drawn by hand
# in mesh coordinates and rasterized onto the original artist's UV islands.
uvs=read(primitive['attributes']['TEXCOORD_0'],'<2f')
attrs['TEXCOORD_0']=build_acc(uvs,'2f',5126,'VEC2',34962)
def fabric(x,y,z):
    q=abs(y)
    def pair(a,b,t):return mix(a,b,max(0,min(1,t)))
    midnight=(25,39,61); steel=(65,87,113); teal=(34,132,138)
    bright=(81,183,168); gold=(235,177,82); stitching=(135,164,173)
    frame=(171,191,192); visor=(16,51,65)
    g=(math.sin(345*z+81*x)*math.sin(460*y+57*x))*.6
    front=smooth(.004,.045,x)
    tint=pair(midnight,steel,.15+.52*front)
    torso=(1-smooth(.103,.145,q))*band(.73,1.15,.022,z)
    # Side torso panels and a slightly inward high visibility seam stripe.
    inset=.074+.034*smooth(.77,1.15,z)
    shell=smooth(inset-.006,inset+.007,q)*torso
    tint=pair(tint,teal,.86*shell)
    tint=pair(tint,bright,.75*band(inset-.004,inset+.002,.002,q)*torso)
    zipper=band(-.004,.004,.0016,y)*band(.732,1.14,.009,z)*front
    tint=pair(tint,(15,29,43),zipper)
    stitch=band(.007,.0085,.001,q)*band(.75,1.125,.008,z)*front
    tint=pair(tint,stitching,stitch*.67)
    toggle=band(.003,.014,.002,y)*band(1.07,1.095,.002,z)*front
    tint=pair(tint,gold,toggle)
    belt=band(.695,.72,.009,z)*(1-smooth(.11,.155,q))
    tint=pair(tint,midnight,belt)
    tint=pair(tint,stitching,.72*band(.708,.713,.002,z)*(1-smooth(.11,.155,q)))
    arm=smooth(.135,.22,q)*band(.74,1.15,.04,z)
    tint=pair(tint,teal,.8*arm)
    tint=pair(tint,bright,.75*band(.24,.30,.012,q)*arm*smooth(.90,1.04,z))
    tint=pair(tint,gold,.86*band(.252,.266,.003,q)*arm)
    cuff=band(.427,.475,.011,q)*arm
    tint=pair(tint,midnight,cuff)
    tint=pair(tint,stitching,.73*band(.438,.447,.003,q)*arm)
    tint=pair(tint,midnight,smooth(.48,.512,q)*smooth(.72,.84,z))
    # Asymmetric identification tabs, no lettering or marks.
    badge=band(.031,.067,.003,y)*band(1.015,1.043,.003,z)*front
    tint=pair(tint,(23,54,75),badge)
    tint=pair(tint,gold,band(.033,.064,.003,y)*band(1.032,1.036,.002,z)*front)
    pants=smooth(.028,.082,q)*band(.145,.64,.035,z)
    tint=pair(tint,teal,.80*pants*smooth(.083,.123,q))
    tint=pair(tint,bright,.83*band(.097,.107,.003,q)*band(.20,.63,.013,z)*pants)
    knee=band(.333,.429,.012,z)*smooth(.027,.056,q)*front
    tint=pair(tint,(23,54,75),.82*knee)
    tint=pair(tint,stitching,band(.347,.355,.003,z)*knee)
    tint=pair(tint,midnight,1-smooth(.103,.155,z))
    tint=pair(tint,teal,.80*band(.065,.082,.005,z))
    tint=pair(tint,(13,24,38),1-smooth(.023,.040,z))
    helm=smooth(1.14,1.245,z)
    tint=pair(tint,frame,helm)
    visorBorder=smooth(.032,.052,x)*band(1.272,1.418,.014,z)
    tint=pair(tint,midnight,visorBorder)
    glass=smooth(.047,.065,x)*band(1.286,1.405,.012,z)
    reflected=math.exp(-((z-1.376+.18*y)/.015)**2)*.40
    tint=pair(tint,pair(visor,(71,159,164),reflected),glass)
    tint=pair(tint,teal,.85*band(1.225,1.24,.004,z)*helm)
    return tuple(round(max(0,min(255,v+g))) for v in tint)

SIZE=512
tile=Image.new('RGB',(SIZE,SIZE),(39,59,76))
pixels=tile.load()
written=bytearray(SIZE*SIZE)
for k in range(0,len(faces),3):
    ia,ib,ic=faces[k:k+3]
    (ax,ay),(bx,by),(cx,cy)=[tuple(i*SIZE-.5 for i in uvs[j]) for j in [ia,ib,ic]]
    determinant=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if abs(determinant)<1e-7:continue
    for y in range(max(0,math.floor(min(ay,by,cy))),min(SIZE,math.ceil(max(ay,by,cy))+1)):
        for x in range(max(0,math.floor(min(ax,bx,cx))),min(SIZE,math.ceil(max(ax,bx,cx))+1)):
            a=((by-cy)*(x-cx)+(cx-bx)*(y-cy))/determinant
            b=((cy-ay)*(x-cx)+(ax-cx)*(y-cy))/determinant
            c=1-a-b
            if min(a,b,c)<-1e-5: continue
            p=[a*points[ia][j]+b*points[ib][j]+c*points[ic][j] for j in range(3)]
            pixels[x,y]=fabric(*p)
            written[y*SIZE+x]=1
# Pad each island for bilinear and mip filtering without painting a neighbor.
for _ in range(4):
    before=bytes(written)
    for y in range(1,SIZE-1):
        for x in range(1,SIZE-1):
            key=y*SIZE+x
            if before[key]:continue
            for dx,dy in [(-1,0),(1,0),(0,-1),(0,1)]:
                if before[key+dy*SIZE+dx]:
                    pixels[x,y]=pixels[x+dx,y+dy]
                    written[key]=1
                    break
atlas=BytesIO()
tile.save(atlas,'PNG',optimize=True)
texture_view=geometry_view(atlas.getvalue())
deltas=[[],[],[],[],[]]
for x,y,z in points:
    q=abs(y)
    shoulder=band(1.00,1.14,.13,z)*smooth(.052,.24,q)
    arm=band(.77,1.17,.07,z)*smooth(.13,.30,q)*(1-.67*smooth(.46,.55,q))
    leg=band(.145,.56,.09,z)*(1-smooth(.08,.25,q))
    waist=band(.725,.88,.085,z)*(1-smooth(.11,.20,q))
    head=smooth(1.185,1.28,z)
    # Bounded region-aware translations. Neutral endpoints remain anatomically
    # neutral; positive weights define outward larger variants.
    vals=[(0,.054*math.copysign(1,y)*shoulder,0),
          (.145*x*arm,.005*math.copysign(1,y)*arm,.13*(z-1.02)*arm),
          (.16*x*leg,.018*math.copysign(1,y)*leg,0),
          (.05*x*waist,.015*math.copysign(1,y)*waist,0),
          (.16*(x-.012)*head,.16*y*head,.14*(z-1.27)*head)]
    for arr,v in zip(deltas,vals):arr.append(v)

primitive={'attributes':attrs,'indices':index,'mode':4,'material':0,
           'targets':[{'POSITION':build_acc(v,'3f',5126,'VEC3',34962)} for v in deltas]}
doc['meshes']=[{'name':'Clothed field suit','primitives':[primitive],'weights':[0]*len(names),'extras':{'targetNames':names}}]
doc['materials']=[{'name':'Logo-free field suit','pbrMetallicRoughness':{
    'baseColorFactor':[1,1,1,1],'baseColorTexture':{'index':0},'metallicFactor':.11,'roughnessFactor':.62}}]
doc['asset'].update({'generator':'Nozomi-photo character conversion',
    'copyright':'© 2017 Cesium; derived from Cesium Man, CC BY 4.0',
    'extras':{'sourceSha256':sha256(source).hexdigest(),'source':'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMan'}})
doc['nodes'][2]['name']='Clothed field suit'
doc.pop('animations',None)
doc['images']=[{'name':'Original logo-free uniform atlas','bufferView':texture_view,'mimeType':'image/png'}]
doc['textures']=[{'source':0,'sampler':0}]
doc['samplers']=[{'magFilter':9729,'minFilter':9987,'wrapS':33071,'wrapT':33071}]
doc.update(accessors=accs,bufferViews=views,buffers=[{'byteLength':len(buf)}])
encoded=json.dumps(doc,separators=(',',':')).encode()
encoded+=b' '*(-len(encoded)%4)
while len(buf)%4:buf.append(0)
target.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(encoded)+len(buf))+
    struct.pack('<I4s',len(encoded),b'JSON')+encoded+struct.pack('<I4s',len(buf),b'BIN\0')+buf)
print(f'{target}: {target.stat().st_size:,} bytes, {len(faces)//3:,} triangles, 19 joints, {len(names)} morphs')
print(f'Original SHA-256: {sha256(source).hexdigest()}')
print(f'Output SHA-256:   {sha256(target.read_bytes()).hexdigest()}')
