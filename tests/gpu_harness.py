#!/usr/bin/env python3
"""Linux Mesa software GL smoke: python gpu_test.py path/to/index.html."""
import ctypes as c
import os
import re
import sys
from pathlib import Path
os.environ.setdefault('EGL_PLATFORM','surfaceless')
os.environ.setdefault('LIBGL_ALWAYS_SOFTWARE','1')
os.environ.setdefault('MESA_SHADER_CACHE_DISABLE','true')
I,U,F,P,S=c.c_int,c.c_uint,c.c_float,c.c_void_p,c.c_char_p
E=c.CDLL('libEGL.so.1')
G=c.CDLL('libGLESv2.so.2')
def sym(lib,name,out,*args):
    f=getattr(lib,name);f.restype=out;f.argtypes=args;return f
def gl(name,out,*args): return sym(G,'gl'+name,out,*args)
def egl(name,out,*args): return sym(E,'egl'+name,out,*args)
def context(w=32,h=32):
    d=egl('GetDisplay',P,P)(None)
    a,b=I(),I()
    assert egl('Initialize',U,P,P,P)(d,c.byref(a),c.byref(b)), 'eglInitialize'
    at=(I*15)(0x3033,1,0x3040,0x40,0x3024,8,0x3023,8,0x3022,8,0x3021,8,0x3025,24,0x3038)
    n,cfg=I(),P()
    assert egl('ChooseConfig',U,P,P,P,I,P)(d,at,c.byref(cfg),1,c.byref(n)) and n.value, 'EGL config'
    assert egl('BindAPI',U,U)(0x30A0), 'EGL GLES bind'
    p=egl('CreatePbufferSurface',P,P,P,P)(d,cfg,(I*5)(0x3057,w,0x3056,h,0x3038))
    ctx=egl('CreateContext',P,P,P,P,P)(d,cfg,None,(I*3)(0x3098,3,0x3038))
    assert p and ctx and egl('MakeCurrent',U,P,P,P,P)(d,p,p,ctx), 'GLES 3 context'
    print(gl('GetString',S,U)(0x1F02).decode(),gl('GetString',S,U)(0x1F01).decode())
    return d,p,ctx
def compile_shader(src,kind):
    shader=gl('CreateShader',U,U)(kind)
    gl('ShaderSource',None,U,I,P,P)(shader,1,(S*1)(src.encode()),None)
    gl('CompileShader',None,U)(shader)
    ok=I();gl('GetShaderiv',None,U,U,P)(shader,0x8B81,c.byref(ok))
    if not ok.value:
        buf=c.create_string_buffer(16384);gl('GetShaderInfoLog',None,U,I,P,P)(shader,len(buf),None,buf)
        raise AssertionError(buf.value.decode())
    return shader
def link(vs,fs):
    p=gl('CreateProgram',U)()
    for src,t in ((vs,0x8B31),(fs,0x8B30)):
        shader=compile_shader(src,t)
        gl('AttachShader',None,U,U)(p,shader)
        gl('DeleteShader',None,U)(shader)
    gl('LinkProgram',None,U)(p)
    ok=I();gl('GetProgramiv',None,U,U,P)(p,0x8B82,c.byref(ok))
    if not ok.value:
        buf=c.create_string_buffer(16384);gl('GetProgramInfoLog',None,U,I,P,P)(p,len(buf),None,buf)
        raise AssertionError(buf.value.decode())
    return p
def extract(html,name):
    m=re.search(r'\b(?:const|let|var)\s+'+re.escape(name)+r'\s*=\s*`([^\x60]+)`',html,re.S)
    if not m: raise ValueError('Missing shader literal '+name)
    src=m.group(1)
    if '${' in src: raise ValueError('Template interpolations require the actual runtime GLSL: '+name)
    return src
def uniform(program,name,values,kind='f'):
    loc=gl('GetUniformLocation',I,U,S)(program,name.encode())
    if loc<0: raise AssertionError('Missing uniform '+name)
    gl('Uniform'+str(len(values))+kind,None,I,*([F if kind=='f' else I]*len(values)))(loc,*values)
def pixel(x,y):
    rgba=(c.c_ubyte*4)()
    gl('ReadPixels',None,I,I,I,I,U,U,P)(x,y,1,1,0x1908,0x1401,rgba)
    error=gl('GetError',U)()
    assert error==0, hex(error)
    return tuple(rgba)
def smoke():
    p=link('#version 300 es\nvoid main(){gl_Position=vec4(0.0);}','#version 300 es\nprecision highp float; out vec4 o; void main(){o=vec4(1.0);}')
    gl('UseProgram',None,U)(p)
    gl('ClearColor',None,F,F,F,F)(1,0,0,1)
    gl('Clear',None,U)(0x4000)
    assert pixel(8,8)==(255,0,0,255)
def texture(unit, rgba):
    t=U()
    gl('GenTextures',None,I,P)(1,c.byref(t))
    gl('ActiveTexture',None,U)(0x84C0+unit)
    gl('BindTexture',None,U,U)(0x0DE1,t)
    for k,v in ((0x2800,0x2600),(0x2801,0x2600),(0x2802,0x812F),(0x2803,0x812F)):
        gl('TexParameteri',None,U,U,I)(0x0DE1,k,v)
    gl('TexImage2D',None,U,I,I,I,I,I,U,U,P)(0x0DE1,0,0x8058,1,1,0,0x1908,0x1401,(c.c_ubyte*4)(*rgba))
    return t
def overlap_piece_old(p, layered=False):
    gl('UseProgram',None,U)(p)
    gl('Viewport',None,I,I,I,I)(0,0,32,32)
    gl('Disable',None,U)(0x0BD0)  # dither
    gl('Enable',None,U)(0x0B71)
    gl('DepthFunc',None,U)(0x0201)
    vao,buf=U(),U()
    gl('GenVertexArrays',None,I,P)(1,c.byref(vao))
    gl('BindVertexArray',None,U)(vao)
    gl('GenBuffers',None,I,P)(1,c.byref(buf))
    gl('BindBuffer',None,U,U)(0x8892,buf)
    for loc,size,offset in ((0,2,0),(1,4,2),(2,4,6)):
        gl('EnableVertexAttribArray',None,U)(loc)
        gl('VertexAttribPointer',None,U,I,U,U,I,P)(loc,size,0x1406,0,40,offset*4)
    textures=[texture(0,(0,0,0,255)),texture(1,(0,255,0,255)),texture(2,(0,0,0,255))]
    for sampler,unit in (('uBaseWarp',0),('uMask',1),('uTorsoPatchMask',2)):
        uniform(p,sampler,[unit],'i')
    for key,vals,kind in (
       ('uUnderlayBone',[-1],'i'),('uArmMesh',[1],'i'),('uPinCount',[0],'i'),
       ('uMeshAspect',[1],'f'),('uMapEncoding',[.5,1],'f'),('uInvSize',[1/32,1/32],'f'),
       ('uMeshDepth[0]',[.6,.6,1,0],'f'),('uMeshDepth[1]',[-.6,-.6,1,0],'f'),
       ('uX[0]',[1,0,.15],'f'),('uX[1]',[1,0,-.15],'f'),
       ('uY[0]',[0,1,0],'f'),('uY[1]',[0,1,0],'f')):
        uniform(p,key,vals,kind)
    def draw(b):
        shift=.15 if b==0 else -.15
        verts=[]
        for x,y in ((.2,.2),(.8,.2),(.2,.8),(.8,.8)):
            verts += [x-shift,y,b,0,0,0,1,0,0,0]
        gl('BufferData',None,U,c.c_ssize_t,P,U)(0x8892,len(verts)*4,(F*len(verts))(*verts),0x88E4)
        gl('DrawArrays',None,U,I,I)(5,0,4)
    if layered:
        owner=texture(3,(1,0,0,255))
        gl('TexImage2D',None,U,I,I,I,I,I,U,U,P)(0x0DE1,0,0x8058,2,1,0,0x1908,0x1401,(c.c_ubyte*8)(1,0,0,255,4,0,0,255))
        for name,vals,kind in [('uSeparate',[1],'i'),('uSurfaceOwner',[3],'i'),('uCloth',[0],'i')]:
            uniform(p,name,vals,kind)
        # uWristTurn has GL default zero.
        for i,tx in [(0,.0),(3,-.5)]:
            for name,vs in [('uX',[1,0,tx]),('uY',[0,1,0]),('uMeshDepth',[.18,.18,1,0])]:
                uniform(p,f'{name}[{i}]',vs)
        def layer(i,bias):
            uniform(p,'uSurfacePart',[i],'i')
            uniform(p,'uSurfaceBias',[bias])
            offset=.5 if i==3 else 0.
            verts=[]
            for x,y in ((.12,.2),(.44,.2),(.12,.8),(.44,.8)):
                verts += [x+offset,y,i,0,0,0,1,0,0,0]
            gl('BufferData',None,U,c.c_ssize_t,P,U)(0x8892,len(verts)*4,(F*len(verts))(*verts),0x88E4)
            gl('DrawArrays',None,U,I,I)(5,0,4)
        for bias,want in ((.30,255),(-.30,128)):
            for order in ((0,3),(3,0)):
                gl('ClearColor',None,F,F,F,F)(0,0,0,0)
                gl('Clear',None,U)(0x4000|0x0100)
                for i in order: layer(i,bias if i==3 else 0.)
                rgba=pixel(10,16)
                assert abs(rgba[0]-want)<=2 and rgba[1:] in ((127,0,255),(128,0,255)), (order,bias,want,rgba)
                assert pixel(18,16)[3]==0, 'Outside silhouette must not draw'
                print('Separated surfaces bias',bias,'order',order,'=>',rgba)
        return
    for order in ((0,1),(1,0)):
        gl('Clear',None,U)(0x4000|0x0100)
        for b in order: draw(b)
        rgba=pixel(16,16)
        assert 87<=rgba[0]<=91 and rgba[3]==255, (order,rgba)
        print('Overlap nearest surface, draw order',order,'=>',rgba)
if __name__=='__main__':
    context()
    smoke()
    if len(sys.argv)>1:
        args=sys.argv[1:]
        overlap='--overlap-old' in args
        layered='--overlap-layered' in args
        args=[arg for arg in args if arg not in ('--overlap-old','--overlap-layered')]
        html=Path(args[0]).read_text()
        names=args[1:] or ['pieceVS','pieceFS']
        assert len(names)==2
        p=link(*(extract(html,n) for n in names))
        if overlap or layered: overlap_piece_old(p,layered)
        print('Actual source shader compile/link passed:',*names)
    else:
        print('GLES context, compiler and pixel readback passed')

