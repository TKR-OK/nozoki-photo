import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspectGLB} from '../studio/character-glb.mjs';
const gltf=()=>({asset:{version:'2.0'},buffers:[{byteLength:44}],bufferViews:[
 {buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:6}],
 accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'},
 {bufferView:1,componentType:5123,count:3,type:'SCALAR'}],
 meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
 nodes:[{mesh:0}],scenes:[{nodes:[0]}],scene:0});
function pack(json,makeBin=b=>{b.setUint16(38,1,true);b.setUint16(40,2,true);}){
 const txt=new TextEncoder().encode(JSON.stringify(json)),j=(txt.length+3)&~3,n=json.buffers[0].byteLength;
 const a=new ArrayBuffer(28+j+n),d=new DataView(a);
 [0x46546c67,2,a.byteLength,j,0x4e4f534a].forEach((v,i)=>d.setUint32(i*4,v,true));
 new Uint8Array(a,20,j).fill(32);new Uint8Array(a,20,txt.length).set(txt);
 d.setUint32(20+j,n,true);d.setUint32(24+j,0x004e4942,true);
 makeBin(new DataView(a,28+j));return a;
}
test('local triangle counts and validates GLB structural range',()=>{
 const a=inspectGLB(pack(gltf()));
 assert.equal(a.vertices,3);assert.equal(a.triangles,1);assert.equal(a.skins,0);
 const g=gltf();g.meshes[0].primitives[0].targets=[{POSITION:0}];
 assert.equal(inspectGLB(pack(g)).morphVertices,3);
 const broken=pack(gltf());new DataView(broken).setUint32(8,100,true);
 assert.throws(()=>inspectGLB(broken),/2.0/);
});
test('rejects any external URL, data URI and unsupported compressed extensions',()=>{
 for(const uri of ['./t.png','https://example.invalid/i.png','data:image/png;base64,fake']){
  const g=gltf();g.images=[{uri}];assert.throws(()=>inspectGLB(pack(g)),/参照/);
 }
 const g=gltf();g.meshes[0].primitives[0].extensions={KHR_draco_mesh_compression:{}};
 assert.throws(()=>inspectGLB(pack(g)),/圧縮/);
 g.meshes[0].primitives[0].extensions={};g.extensionsRequired=['EXT_meshopt_compression'];
 assert.throws(()=>inspectGLB(pack(g)),/必須/);
});
test('rejects out-of-range actual indices and oversized accessor windows',()=>{
 assert.throws(()=>inspectGLB(pack(gltf(),b=>b.setUint16(40,3,true))),/範囲外/);
 const g=gltf();g.accessors[0].count=999;
 assert.throws(()=>inspectGLB(pack(g)),/アクセサ範囲/);
});
test('guards malformed bone graphs and size bombs declared by embedded textures',()=>{
 const g=gltf();
 g.nodes.push({children:[0]});g.nodes[0].children=[1];
 assert.throws(()=>inspectGLB(pack(g)),/循環/);
 const j=gltf();j.buffers[0].byteLength=80;j.bufferViews.push({buffer:0,byteOffset:44,byteLength:36});
 j.images=[{bufferView:2,mimeType:'image/png'}];
 assert.throws(()=>inspectGLB(pack(j,d=>{
   d.setUint32(44,0x89504e47);d.setUint32(48,0x0d0a1a0a);
   d.setUint32(52,13);d.setUint32(56,0x49484452);d.setUint32(60,1000000);d.setUint32(64,1000000);
 })),/解像度/);
});
