import {bindFigureMotion} from './figure-motion.mjs';
import {buildOverlap} from './overlap.mjs';
// Continuous front shell. The colour at a grazing angle is a separate
// prefiltered, foreground-only estimate; no back-plane or grey fill.
const vertex = `#version 300 es
layout(location=0) in vec3 rest;
layout(location=1) in vec3 displacement;
layout(location=2) in vec3 normal;
layout(location=3) in float layerHeight;
layout(location=4) in vec2 sourceUV;
layout(location=5) in float match;
uniform vec2 size, scale, center, pan;
uniform float thickness;
uniform bool raised, wirePass;
uniform bool templateOn;
uniform vec2 rot;
out vec2 uv;
out vec3 N;
out float push;
out float coverage;
void main() {
  vec3 p = rest + displacement;
  float height = raised ? layerHeight : 0.;
  p.z += height;
  float index = float(gl_VertexID);
  uv = ((templateOn?sourceUV:vec2(mod(index,size.x),floor(index/size.x)))+.5)/size;
  coverage = templateOn ? match : 1.;
  push = dot(vec2((displacement.z+height)*thickness,-displacement.x),rot);
  p.xy -= (size-1.)*.5;
  p.z *= thickness;
  float rx = dot(p.xz,rot);
  float rz = dot(p.zx,rot*vec2(1.,-1.));
  gl_Position = vec4((vec2(rx,p.y)-center)*scale+pan, -rz/1024.-(wirePass?.00002:0.), 1.);
  N = normalize(normal * vec3(thickness,thickness,1.));
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
in vec3 N;
in float push;
in float coverage;
uniform float density;
uniform sampler2D original, estimate, materialMap, anatomyMap, maskMap;
uniform vec2 rot;
uniform bool clay, wirePass, templateOn;
uniform int tint;
out vec4 result;
void main() {
  if(wirePass){result=vec4(.60,.70,.86,.65);return;}
  vec3 n = normalize(N);
  vec3 viewN = vec3(dot(n.xz,rot), n.y, dot(n.zx,rot*vec2(1.,-1.)));
  // Deformation gradient: an inward press is visible even head-on.
  vec2 slope=clamp(vec2(-dFdx(push),dFdy(push))*density,vec2(-.55),vec2(.55));
  float facing=abs(viewN.z);
  vec3 baseN=viewN;
  viewN=normalize(viewN+vec3(slope*facing,0.));
  vec3 light = normalize(vec3(-.54,-.65,.76));
  float wrap = dot(light,viewN);
  float rim = pow(1.-abs(viewN.z), 3.);
  float side = abs(rot.y);
  float oblique = smoothstep(.2,.95,side);
  vec4 texel=texture(original,uv);
  vec3 local = texture(estimate,uv).rgb;
  vec3 colour = mix(local,texel.rgb,smoothstep(.18,.95,texel.a));
  float filterWeight = oblique * (1.-smoothstep(.05,.72,n.z));
  colour = mix(colour,local,.9*filterWeight);
  float shade = .79+.25*wrap+.08*max(0.,viewN.z);
  vec3 lit = colour * mix(1.+.5*dot(viewN-baseN,light),shade,oblique) + vec3(.06,.08,.11)*rim*oblique;
  if(!clay&&templateOn){
    float visible=smoothstep(.27,.72,texture(maskMap,uv).r);
    lit=mix(vec3(.60,.58,.72)*(.68+.30*wrap),lit,coverage*visible);
  }
  if(clay){
    lit = vec3(.66,.65,.88)*(.76+.39*wrap)+vec3(.15,.14,.19)*rim;
  }
  vec4 mat=tint==2 ? texture(anatomyMap,uv) : texture(materialMap,uv);
  if(tint!=0)lit=mix(lit, (0.92+0.12*wrap)*mat.rgb, mat.a*.86);
  result=vec4(lit,1.);
}`;

function field({w,h,z,mask,rgba}) {
  let positions = new Float32Array(w*h*3), normal = new Float32Array(w*h*3);
  const indices = [], estimate = new Uint8Array(w*h*4);
  const on = i=>mask[i]>=128;
  let zMax = 0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!on(i))continue;
    positions.set([x,y,z[i]],i*3);
    zMax=Math.max(zMax,z[i]);
    let r=0,g=0,b=0,m=0;
    for(let j=Math.max(0,y-4);j<=Math.min(h-1,y+4);j++)
      for(let k=Math.max(0,x-4);k<=Math.min(w-1,x+4);k++){
        const t=j*w+k;
        if(!on(t))continue;
        const a=rgba[t*4+3]/(2+(j-y)**2+(k-x)**2);
        r+=rgba[t*4]*a;g+=rgba[t*4+1]*a;b+=rgba[t*4+2]*a;m+=a;
      }
    estimate.set([r/m,g/m,b/m,255],4*i);
    // Least-squares tangents over a small, one-sided stencil at the rim.
    let sx=0,sy=0,sxx=0,syy=0,sxy=0;
    for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++){
      if(x+u<0||x+u>=w||y+v<0||y+v>=h||!(u||v))continue;
      const j=i+v*w+u;
      if(!on(j))continue;
      const weight=1/(u*u+v*v);
      sx+=u*(z[j]-z[i])*weight;sy+=v*(z[j]-z[i])*weight;
      sxx+=u*u*weight;syy+=v*v*weight;sxy+=u*v*weight;
    }
    const det=sxx*syy-sxy*sxy;
    normal.set(det>.001?[(sy*sxy-sx*syy)/det,(sx*sxy-sy*sxx)/det,1]:[0,0,1],i*3);
  }
  // Adaptive diagonals for the last half cell; only actual foreground
  // vertices are ever used. All incident faces share their vertices.
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const a=y*w+x,b=a+1,c=a+w,d=c+1;
    if(on(a)&&on(d)&&(!on(b)||!on(c)||Math.abs(z[a]-z[d])<=Math.abs(z[b]-z[c]))){
      if(on(b))indices.push(a,b,d); if(on(c))indices.push(a,d,c);
    }else if(on(b)&&on(c)){
      if(on(a))indices.push(a,b,c); if(on(d))indices.push(c,b,d);
    }
  }
  // Boundary-only fairing follows actual connected triangle edges. UVs
  // remain attached to their source pixels, never to a neighbouring part.
  const boundary=new Map();
  function edge(a,b){
    const key=Math.min(a,b)*w*h+Math.max(a,b);
    if(boundary.has(key))boundary.delete(key);else boundary.set(key,[a,b]);
  }
  for(let j=0;j<indices.length;j+=3){
    const a=indices[j],b=indices[j+1],c=indices[j+2];
    edge(a,b);edge(b,c);edge(c,a);
  }
  const rim=new Map();
  for(const [a,b] of boundary.values()){
    for(const [i,j] of [[a,b],[b,a]]){
      if(!rim.has(i))rim.set(i,[]);
      rim.get(i).push(j);
    }
  }
  for(let pass=0;pass<3;pass++){
    const old=positions.slice();
    for(const [i,links] of rim)if(links.length===2){
      const [a,b]=links;
      for(let k=0;k<2;k++)positions[i*3+k]=.5*old[i*3+k]+.25*(old[a*3+k]+old[b*3+k]);
    }
  }
  return {positions,normal,estimate,indices:new Uint32Array(indices),zMax};
}

function templateField(figure,estimate){
  const {positions,indices,uv}=figure, norm=new Float32Array(positions.length),edges=new Map();
  const count=positions.length/3;
  let zMax=0;
  for(let i=2;i<positions.length;i+=3)zMax=Math.max(zMax,positions[i]);
  for(let j=0;j<indices.length;j+=3){
    const [a,b,c]=[indices[j],indices[j+1],indices[j+2]],A=a*3,B=b*3,C=c*3;
    const ux=positions[B]-positions[A],uy=positions[B+1]-positions[A+1],uz=positions[B+2]-positions[A+2];
    const vx=positions[C]-positions[A],vy=positions[C+1]-positions[A+1],vz=positions[C+2]-positions[A+2];
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx,sign=z<0?-1:1;
    for(const p of [A,B,C]){norm[p]+=sign*x;norm[p+1]+=sign*y;norm[p+2]+=sign*z;}
    for(const [p,q] of [[a,b],[a,c],[b,c]])edges.set(Math.min(p,q)*count+Math.max(p,q),[p,q]);
  }
  for(let i=0;i<norm.length;i+=3){
    const size=Math.hypot(norm[i],norm[i+1],norm[i+2]);
    if(size>1e-7){norm[i]/=size;norm[i+1]/=size;norm[i+2]/=size;}
    else norm[i+2]=1;
  }
  return {positions,indices,uv,normal:norm,zMax,estimate,lines:figure.wireIndices??Uint32Array.from([...edges.values()].flat()),coverage:figure.quality??new Float32Array(count).fill(1)};
}

export function renderer(canvas){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:true,premultipliedAlpha:true});
  if(!gl)throw Error('WebGL 2 非対応です。Safari の標準設定でお試しください。');
  const program=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
  const loc=s=>gl.getUniformLocation(program,s);
  const density=loc("density"), tint=loc("tint"), raised=loc("raised"), wirePass=loc("wirePass"), templateOn=loc("templateOn");
  const [size,scale,center,pan,rot,thick,clay]=['size','scale','center','pan','rot','thickness','clay'].map(loc);
  const buffers=[0,1,2].map(i=>{
    const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,3,gl.FLOAT,false,0,0);return b;
  });
  const index=gl.createBuffer(),patchIndex=gl.createBuffer(),patchLift=gl.createBuffer(),wireIndex=gl.createBuffer();
  const attrs=[2,1].map((n,i)=>{
    const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.vertexAttribPointer(4+i,n,gl.FLOAT,false,0,0);return b;
  });
  gl.bindBuffer(gl.ARRAY_BUFFER,patchLift);gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,1,gl.FLOAT,false,0,0);
  const maps=['original','estimate','materialMap','anatomyMap','maskMap'].map((name,i)=>{
    const texture=gl.createTexture();gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,i?gl.LINEAR:gl.LINEAR_MIPMAP_LINEAR);
    gl.uniform1i(loc(name),i);
    return texture;
  });
  let shape, source, camera, patch, applyMotion, displacement;
  function upload(data){
    const next=field(data);
    if(!next.indices.length)throw Error('輪郭が小さすぎます。被写体を広く塗ってください。');
    const fitted=data.figure;
    shape=fitted?templateField(fitted,next.estimate):next;source=data;camera=null;
    patch=fitted?{indices:new Uint32Array(0),lift:new Float32Array(shape.positions.length/3),count:0}
      :buildOverlap({...data,depth:data.strength>0?data.depth:undefined,enabled:data.overlap,indices:shape.indices});
    gl.uniform1i(templateOn,fitted?1:0);
    if(fitted){
      displacement=new Float32Array(shape.positions.length);
      applyMotion=bindFigureMotion({w:data.w,h:data.h,mask:data.mask,positions:shape.positions,uv:shape.uv});
      for(const [i,b] of attrs.entries()){
        gl.enableVertexAttribArray(4+i);gl.bindBuffer(gl.ARRAY_BUFFER,b);
        gl.bufferData(gl.ARRAY_BUFFER,[shape.uv,shape.coverage][i],gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,wireIndex);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,shape.lines,gl.STATIC_DRAW);
    }else{
      applyMotion=null;displacement=data.elastic.offset;gl.disableVertexAttribArray(4);gl.disableVertexAttribArray(5);
    }
    data.overlapFaces=patch.indices.length/3;
    if(patch.indices.length){
      // A raised patch occupies exactly these original faces. Do not
      // double-project the same texels on an invented layer behind it.
      const keep=[];let t=0;
      for(let j=0;j<shape.indices.length;j+=3){
        const a=shape.indices[j],b=shape.indices[j+1],c=shape.indices[j+2];
        if(t<patch.indices.length&&a===patch.indices[t]&&b===patch.indices[t+1]&&c===patch.indices[t+2])t+=3;
        else keep.push(a,b,c);
      }
      shape.indices=Uint32Array.from(keep);
    }
    if(patch.count){
      for(let i=0;i<data.z.length;i++)shape.zMax=Math.max(shape.zMax,data.z[i]+patch.lift[i]);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,patchLift);
    gl.bufferData(gl.ARRAY_BUFFER,patch.lift,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,patchIndex);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,patch.indices,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
    gl.uniform2f(size,data.w,data.h);
    for(const [i,buffer] of buffers.entries()){
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,[shape.positions,displacement,shape.normal][i],i===1?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,shape.indices,gl.STATIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,data.source);gl.generateMipmap(gl.TEXTURE_2D);
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,data.w,data.h,0,gl.RGBA,gl.UNSIGNED_BYTE,shape.estimate);
    gl.activeTexture(gl.TEXTURE2);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,data.w,data.h,0,gl.RGBA,gl.UNSIGNED_BYTE,data.material.diagnostic);
    gl.activeTexture(gl.TEXTURE3);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,data.w,data.h,0,gl.RGBA,gl.UNSIGNED_BYTE,data.anatomyOverlay);
    gl.activeTexture(gl.TEXTURE4);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,data.w,data.h,0,gl.RED,gl.UNSIGNED_BYTE,data.mask);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
  }
  function draw(view){
    if(!shape)return;
    const {clientWidth:W,clientHeight:H}=canvas;
    if(!W||!H)return;
    const ratio=Math.min(devicePixelRatio,2,2000/Math.max(W,H));
    if(canvas.width!==Math.round(W*ratio)||canvas.height!==Math.round(H*ratio)){
      canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio);
      gl.viewport(0,0,canvas.width,canvas.height);
    }
    const radians=view.angle*Math.PI/180,C=Math.cos(radians),S=Math.sin(radians);
    const fit=Math.min(W/source.w,H/source.h)*.95*view.zoom;
    const cx=shape.zMax*.5*S*view.thickness;
    camera={C,S,fit,cx,ox:W/2+view.x,oy:H/2+view.y,thickness:view.thickness};
    gl.uniform1f(density,fit*ratio);gl.uniform2f(scale,2*fit/W,-2*fit/H);gl.uniform2f(center,cx,0);
    gl.uniform2f(pan,2*view.x/W,-2*view.y/H);
    gl.uniform2f(rot,C,S);gl.uniform1f(thick,view.thickness);gl.uniform1i(clay,view.clay?1:0);gl.uniform1i(tint,view.tint||0);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    if(applyMotion)applyMotion(source.elastic.offset,displacement);
    else displacement=source.elastic.offset;
    gl.bindBuffer(gl.ARRAY_BUFFER,buffers[1]);gl.bufferSubData(gl.ARRAY_BUFFER,0,displacement);
    gl.uniform1i(wirePass,0);
    gl.uniform1i(raised,0);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
    gl.drawElements(gl.TRIANGLES,shape.indices.length,gl.UNSIGNED_INT,0);
    // Only positively supported foreground patches are drawn, with
    // zero-height welds. Each uses the same dynamic displacement field.
    if(patch.indices.length){
      gl.uniform1i(raised,1);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,patchIndex);
      gl.drawElements(gl.TRIANGLES,patch.indices.length,gl.UNSIGNED_INT,0);
    }
    if(shape.lines&&view.wire){
      gl.uniform1i(wirePass,1);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,wireIndex);
      gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);
      gl.drawElements(gl.LINES,shape.lines.length,gl.UNSIGNED_INT,0);gl.disable(gl.BLEND);
    }
  }
  // Ray/triangle hit testing matches the exact deformed orthographic surface.
  function hit(x,y){
    if(!camera)return null;
    const {w,h}=source,offset=displacement, {C,S,fit,cx,ox,oy,thickness}=camera;
    const tx=(x-ox)/fit+cx,ty=(y-oy)/fit;
    const {positions:P}=shape;
    let front=-Infinity,result=null;
    const project=(i,add)=>{
      const j=3*i,a=P[j]+offset[j]-(w-1)/2,b=(P[j+2]+offset[j+2]+(add?patch.lift[i]:0))*thickness;
      return [C*a+S*b,P[j+1]+offset[j+1]-(h-1)/2,C*b-S*a];
    };
    for(let layer=0;layer<2;layer++){
    const I=layer?patch.indices:shape.indices;
    for(let i=0;i<I.length;i+=3){
      const a=I[i],b=I[i+1],c=I[i+2];
      if(Math.abs(P[a*3+1]-ty-(h-1)/2)>Math.max(w,h)*.22+2)continue;
      const A=project(a,layer),B=project(b,layer),D=project(c,layer);
      const ux=B[0]-A[0],uy=B[1]-A[1],vx=D[0]-A[0],vy=D[1]-A[1];
      const den=ux*vy-uy*vx,dx=tx-A[0],dy=ty-A[1];
      if(Math.abs(den)<1e-7)continue;
      const u=(dx*vy-dy*vx)/den,v=(ux*dy-uy*dx)/den;
      if(u<0||v<0||u+v>1)continue;
      const f=A[2]*(1-u-v)+B[2]*u+D[2]*v;
      if(f>front){
        const at=k=>{const get=i=>shape.uv?shape.uv[2*i+k]:(k?Math.floor(i/w):i%w);return get(a)*(1-u-v)+get(b)*u+get(c)*v;};
        front=f;result={x:at(0),y:at(1),fit,C,S};
      }
    }
    }
    return result;
  }
  return {upload,draw,hit};
}
