#!/usr/bin/env python3
"""Render seams with the real index.html shader. Needs Linux EGL/GLES libraries."""
import ctypes as c
import math
import sys
from pathlib import Path
from gpu_harness import context, link, extract, gl, uniform, pixel, texture, U, I, F, P
context()
p=link(*(extract(Path(sys.argv[1]).read_text(),name) for name in ('pieceVS','pieceFS')))
gl('UseProgram',None,U)(p)
gl('Viewport',None,I,I,I,I)(0,0,32,32)
gl('Enable',None,U)(0x0B71)
gl('DepthFunc',None,U)(0x0203)
gl('Disable',None,U)(0x0BD0)
vao,b=U(),U()
gl('GenVertexArrays',None,I,P)(1,c.byref(vao));gl('BindVertexArray',None,U)(vao)
gl('GenBuffers',None,I,P)(1,c.byref(b));gl('BindBuffer',None,U,U)(0x8892,b)
for loc,size,offset in ((0,2,0),(1,4,2),(2,4,6),(3,4,10)):
 gl('EnableVertexAttribArray',None,U)(loc);gl('VertexAttribPointer',None,U,I,U,U,I,P)(loc,size,0x1406,0,56,offset*4)
tex=[texture(0,(0,0,0,0)),texture(1,(0,255,0,255)),texture(2,(0,0,0,0)),texture(3,(0,0,0,255))]
def f(name,*v):uniform(p,name,v)
def i(name,v):uniform(p,name,[v],'i')
for name,v in [('uBaseWarp',0),('uMask',1),('uTorsoPatchMask',2),('uSurfaceOwner',3),('uUnderlayBone',-1),('uArmMesh',0),('uCloth',0),('uSeparate',1),('uPinCount',0)]:i(name,v)
f('uInvSize',1/32,1/32);f('uMapEncoding',.5,1);f('uMeshAspect',1);f('uWristPivot',.5,.5)
def trans(n,a):
 cs,sn=math.cos(a),math.sin(a)
 f('uX[%s]'%n,cs,-sn,.5-.5*cs+.5*sn)
 f('uY[%s]'%n,sn,cs,.5-.5*sn-.5*cs)
 f('uMeshDepth[%s]'%n,.25,.25,1,0)
 f('uMeshAxis[%s]'%n,.5,.5,1,0)
def draw(part,bone,strips,joined,turn,A,B):
 i('uSurfacePart',part);f('uWristTurn',turn);f('uSurfaceBias',0)
 for l,r in zip(strips[:-1],strips[1:]):
  v=[]
  for x,y in ((l,.25),(r,.25),(l,.75),(r,.75)):
   # Only the seam column has a common affine so the rest can articulate freely.
   a=[A+1,B+1,.5,1] if joined and x==.5 else [0,0,0,0]
   v.extend([x,y,bone,0,0,0,1,0,0,0,*a])
  gl('BufferData',None,U,c.c_ssize_t,P,U)(0x8892,len(v)*4,(F*len(v))(*v),0x88E4)
  gl('DrawArrays',None,U,I,I)(5,0,4)
def test(label,A,B,wrist=False):
 gl('ActiveTexture',None,U)(0x84C0+3);gl('BindTexture',None,U,U)(0x0DE1,tex[3])
 rgba=(c.c_ubyte*8)(A+1,0,0,255,B+1,0,0,255)
 gl('TexImage2D',None,U,I,I,I,I,I,U,U,P)(0x0DE1,0,0x8058,2,1,0,0x1908,0x1401,rgba)
 a=A;b=A if wrist else B
 for moving in [False,True]:
  trans(a,.62 if moving and not wrist else 0)
  if b!=a:trans(b,-.62 if moving else 0)
  for joined in [False,True]:
   gl('ClearColor',None,F,F,F,F)(0,0,0,0);gl('Clear',None,U)(0x4000|0x0100)
   draw(A,a,[.2,.4,.5],joined,0,A,B)
   draw(B,b,[.5,.6,.8],joined,-.69 if wrist and moving else 0,A,B)
   values=[pixel(xx,19)[3] for xx in (15,16)]
   print(label,'motion',moving,'collar',joined,'=>',values)
   if moving and not joined:assert values[1]==0,(label,values)
   else:assert values==[255,255],(label,values)
   assert pixel(1,19)[3]==0,'generated outside subject silhouette'
test('elbow',2,3);test('wrist',3,10,True);test('knee',6,7)
# The optional GPU path deliberately keeps its predecessor when the mode is off.
from gpu_harness import overlap_piece_old
overlap_piece_old(p,True)

i('uSeparate',0);i('uSurfacePart',-1);f('uWristTurn',0)
overlap_piece_old(p,False)
