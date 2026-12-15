import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
const take=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b));
const {mogeCrop,decodeMogeOutputs,deriveMogeDepth,mogeWorker}=new Function(take('const MOGE_SIZE=', 'let volumeAiJob=null')+'return {mogeCrop,decodeMogeOutputs,deriveMogeDepth,mogeWorker}')();
function sample(size=32) {
 const n=size**2,points=new Float32Array(n*3),normal=new Float32Array(n*3),valid=new Float32Array(n).fill(.93),scale=new Float32Array([1.27]),mask=new Float32Array(n),depth=new Float32Array(n).fill(.5);
 for(let i=0;i<n;i++){
  const x=(i%size-size/2)/size,y=(Math.floor(i/size)-size/2)/size,j=i*3;
  mask[i]=+(x*x+y*y<.18);
  points.set([x*.5,y*.45,1+Math.min(.25,x*x+y*y)],j);
  normal.set([0,0,-1],j);
 }
 return {points,normal,valid,scale,mask,depth,width:size,height:size};
}
test('MoGe points and normals identify even if both max abs < 2, and outputs reordered',()=>{
 const x=sample(), n=x.width*x.height;
 for(const order of [[x.normal,x.scale,x.points,x.valid],[x.points,x.valid,x.normal,x.scale]]){
  const a=decodeMogeOutputs(order,n);assert.equal(a.points,x.points);assert.equal(a.normal,x.normal);
 }
 assert.throws(()=>decodeMogeOutputs([x.normal,x.valid,x.normal,x.scale],n),/区別/);
});
test('AI changes the local geometry depth and uses converted normals without changing the mask or source depth',()=>{
 const x=sample(), copy=Float32Array.from(x.depth),maskCopy=Float32Array.from(x.mask);
 const crop={x:0,y:0,W:32,H:32,side:32},base=deriveMogeDepth(x,x,crop,32);
 assert.ok(base.depth[16*32+16]>base.depth[16*32+7]);
 assert.equal(base.depth[0],copy[0]);assert.equal(base.coverage,1);
 for(let i=0;i<x.normal.length;i+=3)x.normal.set([.6,0,-.8],i);
 const sloped=deriveMogeDepth(x,x,crop,32);
 assert.notDeepEqual(base.depth,sloped.depth);
 assert.deepEqual(x.depth,copy);assert.deepEqual(x.mask,maskCopy);
 x.valid.fill(.1);assert.throws(()=>deriveMogeDepth(x,x,crop,32),/判断できません/);
});
test('subject crop is isotropic, pads without stretching and covers a portrait',()=>{
 const {x,y,side}=mogeCrop(100,100,new Float32Array(10000).fill(1),600,1200);
 assert.equal(side,1512);assert.equal(x,-456);assert.equal(y,-156);
});
test('actual worker script uses dedicated WebGPU only and transfer buffers, no upload or silent fallback',()=>{
 assert.match(mogeWorker,/loadAndCompile\(new Uint8Array\(bytes\),\{accelerator:'webgpu'\}\)/);
 assert.match(mogeWorker,/Tensor.fromTypedArray\(data.image,\[1,3,size,size\]\)/);
 assert.equal((mogeWorker.match(/\bfetch\(/g)||[]).length,1);
 assert.match(mogeWorker,/fetch\(url,\{cache:'force-cache',credentials:'omit'\}\)/);
 assert.doesNotMatch(mogeWorker,/fetch\([^)]*data.image|method:\s*'POST'/);
 assert.match(html,/worker.postMessage\(\{image\},\[image.buffer\]\)/);
 assert.match(html,/data!==volumeData/);
 assert.match(html,/job.worker.terminate\(\)/);
 assert.match(html,/clearTimeout\(job.timer\)/);
 assert.match(html,/const mesh=buildVolumeMesh\(\{...volumeData,depth:volumeData.aiOn\?volumeData.aiDepth:volumeData.depth/);
 const noStorage=take('function runVolumeAi()','$(\'#volumeClose\').onclick');
 assert.doesNotMatch(noStorage,/localStorage|indexedDB|rememberDepth|setDepth\(/);
});
test('material atlas keeps separated local foreground colors and ignores green background',()=>{
 const f=new Function(take('function volumeLocalColors','function makeVolumeMaterialAtlas')+'return volumeLocalColors')();
 const w=40,h=60,rgba=new Uint8Array(w*h*4),mask=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,m=x>10&&x<30;mask[i]=+m;
  rgba.set(m ? (y<30?[230,80,25,255]:[24,66,223,255]):[0,255,0,255],i*4);
 }
 const out=f(rgba,w,h,mask);
 assert.deepEqual([...out.slice((15*w+11)*4,(15*w+11)*4+4)],[230,80,25,255]);
 assert.deepEqual([...out.slice((45*w+11)*4,(45*w+11)*4+4)],[24,66,223,255]);
 assert.equal(f(rgba,w,h,new Float32Array(w*h)),null);
});
