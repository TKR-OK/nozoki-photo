#!/usr/bin/env python3
"""Actual page mesh generator and GLSL, GLES pixel checks at 0°, ±45°, ±90°.
   Optional second argument: a PNG of the five GPU sample renders."""
import ctypes as c
import json
import math
from pathlib import Path
import subprocess
import sys
from gpu_harness import context, extract, gl, link, uniform, texture, I, U, F, P

path=Path(sys.argv[1] if len(sys.argv)>1 else 'index.html')
text=path.read_text()
code=text[text.index('const volumeThickness'):text.index('function createVolumeRenderer')]
normal=text[text.index(' function normals('):text.index(' function setMesh(')]
source=code+normal+'''
function gen(aspect){
  const width=144,height=144,depth=new Float32Array(width*height),mask=new Float32Array(depth.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=(2*(x+.5)/width-1)/.81,v=(1-2*(y+.5)/height)/(.81*aspect);
    const r=u*u+v*v,i=y*width+x;
    mask[i]=r<=1?1:0;depth[i]=Math.sqrt(Math.max(0,1-r));
  }
  const m=buildVolumeMesh({width,height,depth,mask});
  return [m.positions,m.uvs,m.confidence,normals(m.positions,m.indices),m.indices].map(a=>[...a]);
}
console.log(JSON.stringify([gen(1),gen(.70)]));
'''
meshes=json.loads(subprocess.check_output(['node','-e',source]))
size=256
context(size,size)
program=link(extract(text,'volumeVS'),extract(text,'volumeFS'))
gl('UseProgram',None,U)(program)
gl('Viewport',None,I,I,I,I)(0,0,size,size)
gl('Enable',None,U)(0x0B71)
gl('DepthFunc',None,U)(0x0203)
gl('Disable',None,U)(0x0BD0)
gl('ClearColor',None,F,F,F,F)(0,0,0,0)
vao=U()
gl('GenVertexArrays',None,I,P)(1,c.byref(vao))
gl('BindVertexArray',None,U)(vao)
buffers=(U*5)()
gl('GenBuffers',None,I,P)(len(buffers),buffers)
tex=texture(0,(255,16,8,255))
texture(1,(220,82,25,255))
uniform(program,'uImage',[0],'i')
uniform(program,'uMaterial',[1],'i')
uniform(program,'uMaterialOn',[1],'i')
geterr=gl('GetError',U)
def bind(m):
    for i,(vals,dim) in enumerate(zip(m[:4],[3,2,1,3])):
        arr=(F*len(vals))(*vals)
        gl('BindBuffer',None,U,U)(0x8892,buffers[i])
        gl('BufferData',None,U,c.c_ssize_t,P,U)(0x8892,c.sizeof(arr),arr,0x88E4)
        gl('EnableVertexAttribArray',None,U)(i)
        gl('VertexAttribPointer',None,U,I,U,U,I,P)(i,dim,0x1406,0,0,None)
    ix=(c.c_ushort*len(m[4]))(*m[4])
    gl('BindBuffer',None,U,U)(0x8893,buffers[4])
    gl('BufferData',None,U,c.c_ssize_t,P,U)(0x8893,c.sizeof(ix),ix,0x88E4)
    axes=(m[0][i::3] for i in range(3))
    center=[(min(a)+max(a))/2 for a in axes]
    rad=max(math.dist(m[0][i:i+3],center) for i in range(0,len(m[0]),3))
    uniform(program,'uCenter',center);uniform(program,'uScale',[.88/rad,.88/rad]);uniform(program,'uDepthScale',[.88/rad])
    return len(ix)
def turn(count,angle,photo=True,soft=(0,0,0),hard=(0,0,0),response=0,face=(0,0)):
    a=math.radians(angle)
    uniform(program,'uVolumeEyeA',[.5,.50,.11,.09]);uniform(program,'uVolumeEyeB',[0,0,0,0]);uniform(program,'uVolumeLip',[.5,.65,.09,.065]);uniform(program,'uVolumeFaceAnim',face)
    uniform(program,'uFlexMotion',soft);uniform(program,'uFlexQuick',hard)
    gl('VertexAttrib1f',None,U,F)(4,response)
    uniform(program,'uTurn',[math.cos(a),math.sin(a)])
    uniform(program,'uPhoto',[1 if photo else 0],'i')
    gl('Clear',None,U)(0x4000|0x0100)
    gl('DrawElements',None,U,I,U,P)(4,count,0x1403,None)
    buf=(c.c_ubyte*(size*size*4))()
    gl('ReadPixels',None,I,I,I,I,U,U,P)(0,0,size,size,0x1908,0x1401,buf)
    assert geterr()==0
    return bytes(buf)
def measure(im):
    pts=[(i//4%size,i//4//size) for i in range(0,len(im),4) if im[i+3]]
    w=max(x for x,y in pts)-min(x for x,y in pts)+1
    h=max(y for x,y in pts)-min(y for x,y in pts)+1
    xs=[x for x in range(size) if im[(size//2*size+x)*4+3]]
    assert len(xs)>10 and max(xs)-min(xs)+1==len(xs), 'front surface leaks through midsection'
    return w,h,len(pts)
angles=(0,-45,45,-90,90)
images=[]
for label,m in zip(('sphere','ellipse'),meshes):
    n=bind(m)
    pics=[turn(n,a) for a in angles]
    stats=[measure(im) for im in pics]
    print(label, '0/-45/+45/-90/+90 (width,height,pixels)',stats)
    front=stats[0][0]
    assert all(.69*front < w < .98*front for w,h,p in stats[1:3]),stats
    assert all(.42*min(front,stats[0][1]) < w < .58*min(front,stats[0][1]) for w,h,p in stats[3:5]),stats
    for k in (1,2,3,4):assert abs(stats[k][1]-stats[0][1])<=3,stats
    center=(size//2*size+size//2)*4
    assert pics[0][center:center+4]==bytes([255,16,8,255]),pics[0][center:center+4]
    edge_x=size//2+int(front*.44)
    edge=(size//2*size+edge_x)*4
    assert pics[0][edge:edge+4]==bytes([255,16,8,255]),pics[0][edge:edge+4]
    shape=turn(n,90,False)
    assert measure(shape)==stats[4] and shape!=pics[4], '90° material preview must retain plausible color'
    assert turn(n,45,False)!=pics[2], '45° should preserve some usable source color'
    side=[tuple(pics[4][i:i+4]) for i in range(0,len(pics[4]),4) if pics[4][i+3]]
    assert all(r>b*3 and 15<=b<=26 and r<220 for r,g,b,a in side), 'no huge photo streaks or all-gray surface at 90°'
    if label=='sphere':
        assert turn(n,0,soft=(.12,0,0),hard=(.06,0,0),response=0)==pics[0]
        flex=turn(n,0,soft=(.12,0,0),hard=(.06,0,0),response=1)
        assert flex!=pics[0]
        assert turn(n,0,soft=(.12,0,0),hard=(.06,0,0),response=.25) not in (pics[0],flex)
        assert turn(n,0,response=1)==pics[0]
    images+=pics
# A source texture with measurable bands, applied through production GLSL.
gl('ActiveTexture',None,U)(0x84C0)
gl('BindTexture',None,U,U)(0x0DE1,tex)
stripe=bytes(v for y in range(96) for v in (32+(y*71)%200,20+(y*19)%210,35+(y*83)%200,255))
gl('TexImage2D',None,U,I,I,I,I,I,U,U,P)(0x0DE1,0,0x8058,1,96,0,0x1908,0x1401,(c.c_ubyte*len(stripe)).from_buffer_copy(stripe))
n=bind(meshes[0])
def changed(a,b):
    return [(i//4%size,i//4//size) for i in range(0,len(a),4) if a[i:i+4]!=b[i:i+4]]
plain=turn(n,0)
eyes=changed(plain,turn(n,0,face=(.95,0)))
mouth=changed(plain,turn(n,0,face=(0,1)))
print('changed shaded eye/mouth pixels',len(eyes),len(mouth))
assert len(eyes)>30 and len(mouth)>12
assert max(x for x,y in eyes)-min(x for x,y in eyes)<68
assert max(y for x,y in mouth)<126
assert turn(n,90)==turn(n,90,face=(1,1))
assert turn(n,0,False)==turn(n,0,False,face=(1,1))
if len(sys.argv)>2:
    from PIL import Image,ImageDraw
    sheet=Image.new('RGB',(5*size,2*(size+25)),(17,23,32))
    draw=ImageDraw.Draw(sheet)
    for j,im in enumerate(images):
        x=j%5*size;y=j//5*(size+25)
        cropped=Image.frombytes('RGBA',(size,size),im).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        sheet.paste(cropped,(x,y+24),cropped)
        draw.text((x+10,y+4),f"{'Sphere' if j<5 else 'Ellipse'} / {angles[j%5]:+d} deg",fill=(224,235,249))
    sheet.save(sys.argv[2])
print('Exact runtime mesh and GLSL, thickness, local foreground colour at 90°, no holes across centre, rigid / soft / spring restitution pixels, GL errors 0')
